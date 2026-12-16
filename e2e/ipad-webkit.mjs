// Mobile WebKit, with audio measured inside the browser. This exercises capture
// from a known signal, not the physical iPad microphone or speakers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { renderPiano, toWav } from '../tests/synth-piano.js';

const { webkit, devices } = createRequire(import.meta.url)('playwright');
const browser = await webkit.launch({ executablePath: process.env.WEBKIT_PATH });
const url = process.env.URL || 'http://localhost:8080/';
const errors = [];
async function open(profile) {
  const page = await browser.newPage({ ...devices[profile] });
  page.setDefaultTimeout(18000);
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(url);
  assert.ok(response.ok());
  await page.waitForFunction(() => !!window.__maestro);
  return page;
}

async function playback() {
  const page = await open('iPad Pro 11 landscape');
  const go = tab => page.tap('.screen.active .rail [data-go="' + tab + '"]');
  await go('free');
  await page.tap('#btn-setup-skip');
  await page.waitForSelector('#screen-play.free.active');
  await page.waitForFunction(() => window.__maestro.audio.synth?.loaded === 30);
  await page.evaluate(() => {
    const { audio } = window.__maestro;
    window.taps = [];
    audio.on('noteon', e => { if (e.source === 'touch') window.taps.push(e.midi); });
    const analyser = audio.ctx.createAnalyser();
    analyser.fftSize = 4096;
    audio.master.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    window.peak = 0;
    function measure() {
      analyser.getFloatTimeDomainData(samples);
      for (const x of samples) window.peak = Math.max(window.peak, Math.abs(x));
      requestAnimationFrame(measure);
    }
    measure();
  });
  async function sound(action, name) {
    await page.waitForTimeout(550);
    await page.evaluate(() => { window.peak = 0; });
    await action();
    await page.waitForTimeout(450);
    const peak = await page.evaluate(() => window.peak);
    assert.ok(peak > 0.005 && peak <= 1, name + ' peak ' + peak);
    console.log(name, 'peak', peak.toFixed(3));
  }

  for (const [width, height, midi] of [[1194, 834, 60], [768, 1024, 61], [1024, 768, 67]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => {
      const { stage } = window.__maestro;
      return stage.w === Math.round(stage.canvas.getBoundingClientRect().width) && stage.keys.has(60);
    });
    await sound(async () => {
      const { x, y } = await page.evaluate(note => {
        const { stage } = window.__maestro;
        const canvas = stage.canvas.getBoundingClientRect();
        const { kb } = stage.L;
        const depth = stage.keys.get(note).black ? stage.blackH * 0.4 : kb.h * 0.8;
        return { x: canvas.x + stage.keyCenter(note), y: canvas.y + kb.y + depth };
      }, midi);
      await page.touchscreen.tap(x, y);
    }, width + 'x' + height + ' MIDI ' + midi);
    assert.equal(await page.evaluate(() => window.taps.at(-1)), midi);
    assert.equal(await page.evaluate(() => window.__maestro.audio.heard.size), 0);
  }
  await page.tap('#btn-exit');
  await go('settings');
  for (const tone of ['grand', 'felt', 'bright']) {
    await page.selectOption('[data-set="pianoTone"]', tone);
    await page.waitForTimeout(1150);
    await sound(() => page.tap('#tone-preview'), tone);
    assert.equal(await page.evaluate(() => window.__maestro.audio.pianoTone), tone);
  }
  await go('songs');
  await sound(() => page.tap('[data-preview="ode-to-joy"]'), 'song preview');
  await go('home');
  await page.waitForFunction(() => !window.__maestro.audio.holdReasons.includes('demo'));
  await page.close();
}

async function microphone() {
  const page = await open('iPad Mini');
  const sr = 48000;
  const notes = [{ midi: 60, t: 4, dur: 0.6, vel: 0.6 }];
  for (const t of [6, 8, 10, 12]) for (const midi of [60, 64, 67]) notes.push({ midi, t, dur: 0.8, vel: 0.6 });
  const wav = toWav(renderPiano(notes, { sr, length: 14 }), sr);
  // Only replace the hardware stream. Keep the production worklet, worker,
  // transcription, room calibration, chord detection and setup UI intact.
  await page.evaluate(data => {
    const { audio } = window.__maestro;
    audio.env.getUserMedia = async () => {
      const out = audio.ctx.createMediaStreamDestination();
      const source = audio.ctx.createBufferSource();
      source.buffer = await audio.ctx.decodeAudioData(Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer);
      // Keep sending room noise while Pip speaks, even on slow runners.
      // An ended buffer emits digital silence and triggers dead-mic recovery.
      source.loop = true;
      source.connect(out);
      source.start();
      return out.stream;
    };
  }, Buffer.from(wav).toString('base64'));
  await page.tap('#btn-start');
  await page.tap('#btn-setup-go');
  await page.waitForSelector('#step-c.doing');
  await page.waitForSelector('#step-chord.doing');
  await page.waitForSelector('#screen-placement.active');
  assert.ok(await page.evaluate(() => {
    const { coach, audio } = window.__maestro;
    return coach.s.micChecked && coach.s.micChord && audio.micOn;
  }));
  console.log('Mobile WebKit heard middle C and C–E–G through the live capture pipeline.');
  await page.close();
}

try {
  await playback();
  await microphone();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
