// Against a running Maestro server: URL=http://localhost:8080/ node e2e/stage.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const held = () => page.evaluate(() => [...window.__maestro.audio.heard.keys()].sort((a, b) => a - b));
  const range = () => page.evaluate(() => window.__maestro.stage.range);
  const point = (midi, id) => page.evaluate(({ midi, id }) => {
    const { stage } = window.__maestro;
    const canvas = stage.canvas.getBoundingClientRect();
    const k = stage.keys.get(midi);
    const x = canvas.x + stage.keyCenter(midi);
    const y = canvas.y + stage.L.kb.y + stage.L.kb.h * (k.black ? 0.4 : 0.8);
    return { x, y, id };
  }, { midi, id });
  await page.goto(process.env.URL || 'http://localhost:8080/');
  await page.click('.screen.active [data-go="free"]');
  await page.click('#btn-setup-skip');
  await page.waitForSelector('#screen-play.free.active');
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect.target.id === 'screen-play').map((a) => a.finished)));
  assert.deepEqual(await range(), [48, 72]);
  // Two fingers, glissando onto a black key, and a computer key holding
  // the same pitch after the fingers lift.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const c = await point(60, 1), cs = await point(61, 1), g = await point(67, 2);
  await touch('touchStart', c, g);
  assert.deepEqual(await held(), [60, 67]);
  await touch('touchMove', cs, g);
  assert.deepEqual(await held(), [61, 67]);
  await page.keyboard.down('g');
  await touch('touchEnd');
  assert.deepEqual(await held(), [67]);
  await page.keyboard.up('g');
  assert.deepEqual(await held(), []);
  await touch('touchStart', c);
  await touch('touchCancel');
  assert.deepEqual(await held(), []);

  await page.keyboard.down('Shift');
  await page.keyboard.down('a');
  await page.keyboard.up('Shift');
  assert.deepEqual(await held(), [48]);
  await page.keyboard.up('a');
  assert.deepEqual(await held(), []);
  await page.keyboard.down('s');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.deepEqual(await held(), []);
  await page.keyboard.up('s');

  await page.click('#free-zoom');
  assert.deepEqual(await range(), [21, 108]);
  assert.equal(await page.evaluate(() => {
    const { stage } = window.__maestro;
    const { y, h } = stage.L.kb;
    return stage.keys.size === 88 && [...stage.keys].every(([m, k]) => {
      const x = stage.keyCenter(m);
      const center = y + (k.black ? stage.blackH / 2 : h * 0.8);
      return stage.keyAt(x, center) === m && (!k.black || stage.keyAt(x, y + stage.blackH + 1) !== m);
    });
  }), true);
  await page.click('#free-zoom');
  await page.click('#free-lower');
  assert.deepEqual(await range(), [36, 60]);
  await page.click('#free-higher');
  assert.deepEqual(await range(), [48, 72]);

  // A wait-only drill still advances during a demo. Stopping the demo
  // must return to the ready step and must not grade the preview.
  await page.click('#btn-exit');
  await page.keyboard.down('d');
  assert.deepEqual(await held(), []);
  await page.keyboard.up('d');
  await page.evaluate(() => {
    const { coach, run } = window.__maestro;
    coach.setSetting('voice', false);
    run({ kind: 'notes', level: 1, seed: 7, free: true, mode: 'wait' });
  });
  await page.click('#btn-listen');
  await page.waitForFunction(() => window.__maestro.session()?.beat > 0.2);
  assert.equal(await page.isDisabled('#btn-tempo-down'), true);
  assert.equal(await page.textContent('#hud-score'), '–');
  await page.click('#btn-listen');
  await page.waitForSelector('#prep:not(.hidden)');
  assert.equal(await page.evaluate(() => window.__maestro.session()), null);
  assert.equal(await page.isDisabled('#btn-tempo-down'), false);
  await page.click('#btn-tempo-down');
  assert.equal(await page.evaluate(() => window.__maestro.session()), null);
  await page.click('#btn-prep-go');
  await page.waitForFunction(() => window.__maestro.session()?.mode === 'wait');
  await page.click('#btn-pause');
  await page.waitForSelector('#pause-menu:not(.hidden)');
  // A mic interruption while manually paused must leave a way to resume.
  const interrupt = () => page.evaluate(() => window.__maestro.app.listenLost({ reason: 'mic-ended' }));
  await interrupt();
  await page.click('#btn-lost-keys');
  await page.waitForSelector('#pause-menu:not(.hidden)');
  assert.equal(await page.evaluate(() => window.__maestro.session().paused), true);
  await page.click('#btn-resume');
  // Only an automatic pause resumes immediately after the player chooses keys.
  await interrupt();
  await page.click('#btn-lost-keys');
  assert.equal(await page.evaluate(() => window.__maestro.session().paused), false);
  await page.click('#btn-pause');
  await page.click('#btn-quit');
  // Leave a count-in waiting for iOS audio, then switch to a new
  // exercise. Resolving the old request must leave the second prep intact.
  await page.evaluate(() => {
    const { audio, run } = window.__maestro;
    audio.ready = () => new Promise((resolve) => { window.finishReady = resolve; });
    run({ kind: 'sight', level: 3, seed: 9, free: true });
  });
  await page.click('#btn-prep-go');
  await page.waitForFunction(() => !!window.finishReady);
  await page.click('#btn-exit');
  await page.evaluate(() => {
    window.__maestro.run({ kind: 'sight', level: 4, seed: 10, free: true });
    window.finishReady({ ok: true });
  });
  await page.waitForSelector('#prep:not(.hidden):not(.leave)');
  assert.equal(await page.evaluate(() => window.__maestro.session()), null);
  assert.deepEqual(errors, []);
  console.log('Passed touch, glide, key release, zoom, demo, prep and pause checks.');
} finally {
  await browser.close();
}
