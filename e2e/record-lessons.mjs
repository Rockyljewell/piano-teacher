// Run against a served app with URL and optionally CHROMIUM_PATH.
// node e2e/record-lessons.mjs [path-to-save-test.zip]
// The synthesized microphone actually plays both pieces through the listener.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzip } from '../tests/read-lesson-zip.js';
import { renderPiano, toWav } from '../tests/synth-piano.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

function checkBundle(zip, pieces) {
  const files = unzip(zip);
  assert.equal(files.size, 5);
  const manifest = JSON.parse(files.get('manifest.json'));
  assert.equal(manifest.lessons.length, 2);
  assert.notEqual(manifest.lessons[0].id, manifest.lessons[1].id);
  manifest.lessons.forEach(({ id, audioFile, logFile }, i) => {
    assert.equal(audioFile, `lesson-0${i + 1}.wav`);
    assert.equal(logFile, `lesson-0${i + 1}.json`);
    const log = JSON.parse(files.get(logFile));
    assert.equal(log.id, id);
    assert.equal(log.audioFile, audioFile);
    assert.equal(log.seed, i + 2);
    const wav = files.get(audioFile);
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.readUInt32LE(4), wav.length - 8);
    assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
    assert.equal(wav.readUInt16LE(20), 1); // PCM
    assert.equal(wav.readUInt16LE(22), 1); // mono
    assert.equal(wav.readUInt16LE(34), 16);
    assert.equal(wav.toString('ascii', 36, 40), 'data');
    assert.equal(wav.readUInt32LE(40), wav.length - 44);
    const rate = wav.readUInt32LE(24);
    assert.equal(rate, log.recording.sampleRate);
    const seconds = (wav.length - 44) / (rate * 2);
    assert.ok(seconds > 1 && Math.abs(seconds - log.recording.seconds) < 0.01);
    let frames = 0;
    let previousEnd = null;
    let largestGap = 0;
    for (const segment of log.recording.segments) {
      assert.equal(segment.fileFrame, frames);
      frames += segment.frames;
      if (previousEnd != null) largestGap = Math.max(largestGap, segment.startFrame - previousEnd);
      previousEnd = segment.startFrame + segment.frames;
    }
    assert.equal(frames * 2, wav.length - 44, 'segments cover exactly the recorded audio');
    if (!i) assert.ok(largestGap > rate, 'the pause is omitted from the WAV');
    assert.deepEqual(log.expected.map((n) => n.midi), pieces[i]);
    assert.equal(log.result.hits, pieces[i].length);
    assert.ok(Number.isFinite(log.result.score));
    for (const note of [...log.expected, ...log.heard]) {
      assert.ok(Number.isFinite(note.t) && note.t >= 0 && note.t < seconds, `${logFile}: ${JSON.stringify(note)} outside ${seconds}s WAV`);
    }
    for (const note of log.expected) {
      assert.ok(log.heard.some((n) => n.midi === note.midi && Math.abs(n.t - note.t) < 0.06), 'matching microphone note');
      // The recording should contain a piano attack near the reported hit,
      // well above the room noise in our simulated microphone.
      let peak = 0;
      const start = Math.max(0, Math.floor((note.t - 0.07) * rate));
      const end = Math.min((wav.length - 44) / 2, Math.ceil((note.t + 0.15) * rate));
      for (let frame = start; frame < end; frame++) peak = Math.max(peak, Math.abs(wav.readInt16LE(44 + frame * 2)));
      assert.ok(peak > 1000, 'audible piano near logged note');
    }
  });
}

// Middle C and a chord for setup, followed by the two notes of the short
// sight-reading lessons. Wait mode listens for the next one it needs.
const notes = [{ midi: 60, t: 4, dur: 0.55 }];
for (const t of [5.6, 7.2]) for (const midi of [60, 64, 67]) notes.push({ midi, t, dur: 0.6 });
for (let i = 0; i < 65; i++) notes.push({ midi: i % 2 ? 62 : 60, t: 8.8 + i * 0.65, dur: 0.42 });
const dir = mkdtempSync(join(tmpdir(), 'maestro-record-'));
const file = join(dir, 'piano.wav');
writeFileSync(file, toWav(renderPiano(notes, { sr: 48000, length: 52 }), 48000));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${file}`],
  });
  const page = await browser.newPage({ ...devices['iPad Pro 11 landscape'], reducedMotion: 'reduce' });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const go = (tab) => page.tap(`.screen.active .rail [data-go="${tab}"]`);
  const toggle = page.locator('#record-lessons');
  const hud = page.locator('#lesson-recording');
  const download = page.locator('#download-lessons');
  const clear = page.locator('#delete-lessons');
  await page.addInitScript(() => {
    window.micRequests = 0;
    const media = navigator.mediaDevices;
    const open = media.getUserMedia.bind(media);
    media.getUserMedia = (options) => {
      window.micRequests++;
      return open(options);
    };
  });
  await page.goto(process.env.URL || 'http://localhost:8080/');
  await page.waitForFunction(() => !!window.__maestro);
  await page.evaluate(() => {
    const { coach } = window.__maestro;
    coach.setLevel(1);
    coach.markIntroSeen(1);
    coach.keyLessonDone(coach.pendingKey(), { practice: false });
    for (const key of ['voice', 'sounds', 'autoAdvance', 'repeatBars']) coach.setSetting(key, false);
  });
  await go('settings');
  assert.equal(await toggle.isChecked(), false);
  assert.equal(await download.isVisible(), false);
  await toggle.tap();
  assert.equal(await toggle.isChecked(), true);
  assert.equal(await page.evaluate(() => window.micRequests), 0);
  await page.tap('#recording-setup');
  await page.tap('#btn-setup-go');
  await page.waitForSelector('#screen-settings.active');
  assert.ok(await page.evaluate(() => window.micRequests > 0));
  assert.equal(await page.evaluate(() => window.__maestro.coach.s.micChord), true);
  assert.equal(await toggle.isChecked(), true);
  await go('home');

  const pieces = [];
  for (const seed of [2, 3]) {
    pieces.push(await page.evaluate((seed) => {
      const { coach, run, piece } = window.__maestro;
      run({ ...coach.nextActivity(), kind: 'sight', mode: 'wait', seed, measures: 1, bpm: 96 });
      return piece().notes.map((n) => n.midi);
    }, seed));
    await page.waitForSelector('#prep:not(.hidden)');
    assert.equal(await hud.isVisible(), false);
    if (seed === 2) {
      await page.tap('#btn-listen');
      await page.waitForFunction(() => window.__maestro.session()?.beat > 0);
      assert.equal(await hud.isVisible(), false);
      await page.tap('#btn-listen');
      await page.waitForSelector('#prep:not(.hidden)');
    }
    await page.tap('#btn-prep-go');
    await hud.waitFor({ state: 'visible' });
    if (seed === 2) {
      await page.waitForTimeout(600);
      await page.tap('#btn-pause');
      await hud.waitFor({ state: 'hidden' });
      await page.waitForTimeout(1600);
      await page.tap('#btn-resume');
      await hud.waitFor({ state: 'visible' });
    }
    await page.waitForSelector('#results:not(.hidden)');
    assert.equal(await hud.isVisible(), false);
    await page.tap('#btn-res-home');
  }
  await go('settings');
  await page.waitForSelector('#record-lessons:disabled:not(:checked)');
  await download.waitFor({ state: 'visible' });
  await page.reload();
  await go('settings');
  await download.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.micRequests), 0);
  assert.equal(await toggle.isChecked(), false);
  assert.equal(await toggle.isDisabled(), true);
  const clips = page.locator('#lesson-clips audio');
  assert.equal(await clips.count(), 2);
  for (const clip of await clips.all()) {
    await clip.evaluate((el) => el.play());
    assert.ok(await clip.evaluate((el) => el.duration > 1 && !el.paused));
  }
  assert.equal(await clips.first().evaluate((el) => el.paused), true);
  await clips.last().evaluate((el) => el.pause());
  const [archive] = await Promise.all([page.waitForEvent('download'), download.tap()]);
  assert.match(archive.suggestedFilename(), /\.zip$/);
  if (process.argv[2]) await archive.saveAs(process.argv[2]);
  checkBundle(readFileSync(await archive.path()), pieces);

  for (const action of ['dismiss', 'accept']) {
    page.once('dialog', (dialog) => dialog[action]());
    const [dialog] = await Promise.all([page.waitForEvent('dialog'), clear.tap()]);
    assert.equal(dialog.type(), 'confirm');
    if (action === 'dismiss') assert.equal(await download.isVisible(), true);
  }
  await download.waitFor({ state: 'hidden' });
  assert.equal(await clear.isVisible(), false);
  await page.reload();
  await go('settings');
  await page.waitForSelector('#record-lessons:enabled:not(:checked)');
  assert.equal(await download.isVisible(), false);
  assert.equal(await clear.isVisible(), false);
  assert.equal(await clips.count(), 0);
  assert.equal(await page.evaluate(() => window.__maestro.coach.s.history.length), 2);
  assert.deepEqual(errors, []);
  console.log('Passed opt-in, microphone setup, demo, pause, two lessons, reload, playback, ZIP contents and deletion.');
} finally {
  await browser?.close();
  unlinkSync(file);
  rmdirSync(dir);
}
