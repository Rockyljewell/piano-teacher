// Touch Chromium, with a synthesized piano sent through the actual microphone
// pipeline. Run against a served app using URL and optionally CHROMIUM_PATH.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderPiano, toWav } from '../tests/synth-piano.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const dir = mkdtempSync(join(tmpdir(), 'maestro-setup-'));
const file = join(dir, 'piano.wav');
const notes = [{ midi: 60, t: 4, dur: 0.6, vel: 0.6 }];
for (const t of [7, 9, 11, 13]) for (const midi of [60, 64, 67]) notes.push({ midi, t, dur: 0.8, vel: 0.6 });
writeFileSync(file, toWav(renderPiano(notes, { sr: 48000, length: 15 }), 48000));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${file}`],
  });
  const page = await browser.newPage({ ...devices['iPad Pro 11 landscape'], reducedMotion: 'reduce' });
  page.setDefaultTimeout(16000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(process.env.URL || 'http://localhost:8080/');
  await page.waitForFunction(() => !!window.__maestro);
  await page.evaluate(() => window.__maestro.coach.setSetting('voice', false));

  // Cancel during calibration, then immediately try again. Only an existing
  // listening session should survive Back.
  const back = async () => {
    await page.evaluate(() => { window.setupTrack = window.__maestro.audio.track; });
    await page.tap('#screen-setup [data-go="home"]');
    await page.waitForSelector('#screen-home.active');
    return page.evaluate(() => [window.setupTrack.readyState, window.__maestro.audio.micWanted]);
  };
  await page.tap('#pill-mic');
  await page.tap('#btn-setup-go');
  await page.waitForSelector('#step-quiet.doing');
  assert.deepEqual(await back(), ['ended', false]);
  await page.tap('#pill-mic');
  await page.tap('#btn-setup-go');
  await page.waitForSelector('#step-c.doing');

  // Inject other inputs directly into the event bus so their normal speaker
  // echo suppression cannot gate the actual mic recording.
  const otherKeys = () => page.evaluate(() => {
    const { audio, coach } = window.__maestro;
    for (const source of ['midi', 'touch']) for (const midi of [60, 60, 64, 67]) {
      audio._emit('noteon', { source, midi, time: audio.now(), vel: 0.7 });
    }
    return [!!coach.s.micChecked, !!coach.s.micChord];
  });
  assert.deepEqual(await otherKeys(), [false, false]);
  await page.waitForSelector('#step-chord.doing');
  assert.deepEqual(await otherKeys(), [true, false]);

  // A revoked permission after middle C must expose recovery controls here
  // too. Restore permission and complete both steps from a fresh mic stream.
  await page.evaluate(() => {
    const { audio } = window.__maestro;
    audio.env.getUserMedia = () => Promise.reject(new DOMException('Revoked', 'NotAllowedError'));
    audio.track.stop();
  });
  await page.waitForSelector('#btn-setup-restart');
  assert.equal(await page.isVisible('#btn-setup-diag'), true);
  assert.equal(await page.isVisible('#step-chord.doing'), true);
  await page.evaluate(() => { delete window.__maestro.audio.env.getUserMedia; });
  await page.tap('#btn-setup-restart');
  await page.waitForSelector('#step-c.doing');
  assert.equal(await page.isVisible('#step-chord.doing'), false);
  await page.waitForSelector('#step-chord.doing');

  // With a temporary interruption the engine can reconnect on its own.
  // Hold that reconnect until the warning appears, then check the prompt
  // returns to the chord rather than asking for middle C again.
  await page.evaluate(() => {
    const { audio } = window.__maestro;
    audio.env.getUserMedia = (options) => new Promise((resolve) => {
      window.restoreMic = () => resolve(navigator.mediaDevices.getUserMedia(options));
    });
    audio.track.stop();
  });
  await page.waitForSelector('#btn-setup-restart');
  await page.evaluate(() => {
    delete window.__maestro.audio.env.getUserMedia;
    window.restoreMic();
  });
  await page.waitForSelector('#btn-setup-restart', { state: 'hidden' });
  assert.match(await page.textContent('#setup-msg'), /C, E and G together/);
  await page.waitForSelector('#screen-home.active');
  assert.equal(await page.evaluate(() => window.__maestro.coach.s.micChord), true);
  await page.tap('#pill-mic');
  await page.waitForSelector('#step-quiet.doing');
  assert.deepEqual(await back(), ['live', true]);
  assert.deepEqual(errors, []);
  console.log('Passed mic cancellation, source checks, chord interruption, recovery and existing stream retention.');
} finally {
  await browser?.close();
  unlinkSync(file);
  rmdirSync(dir);
}
