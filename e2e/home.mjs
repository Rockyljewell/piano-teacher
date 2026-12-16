// First visit and returning player journeys, including keyboard and narrow layouts.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const go = (tab) => page.click(`.screen.active .rail [data-go="${tab}"]`);
  const active = (name) => page.waitForSelector(`#screen-${name}.active`);
  await page.goto(process.env.URL || 'http://localhost:8080/');
  await page.click('.node.current');
  await page.waitForSelector('.node-pop [data-np="first"]');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.level), '1');
  await page.click('#btn-first');
  await page.click('#btn-setup-go');
  await page.waitForSelector('#step-quiet.doing');
  await page.evaluate(() => { window.setupTrack = window.__maestro.audio.stream.getAudioTracks()[0]; });
  await page.click('#btn-setup-skip');
  await active('intro');
  assert.equal(await page.evaluate(() => window.setupTrack.readyState), 'ended');
  assert.equal(await page.evaluate(() => window.__maestro.audio.micWanted), false);
  assert.match(await page.textContent('#intro-title'), /Middle C/);
  await page.click('#screen-intro [data-go="home"]');
  await page.waitForSelector('#btn-first', { state: 'hidden' });

  await go('settings');
  await page.selectOption('[data-set="pianoTone"]', 'felt');
  await page.click('#tone-preview');
  await go('home');
  await page.reload();
  await page.waitForFunction(() => window.__maestro?.audio.pianoTone === 'felt');
  assert.equal(await page.evaluate(() => window.__maestro.coach.level), 1);

  await page.evaluate(() => {
    const { app, coach } = window.__maestro;
    coach.setLevel(12);
    const day = new Date();
    day.setDate(day.getDate() - 3);
    coach.s.history = [day.getTime(), Date.now()].map((t, i) => ({
      t, level: 12, kind: 'sight', score: i * 90, bpm: 76, mode: 'tempo',
    }));
    app.show('home');
  });
  assert.equal(await page.locator('.week .lit').count(), 2);
  assert.equal(await page.getAttribute('.node.current', 'data-level'), '12');
  await page.click('.earlier');
  await page.click('.node[data-level="9"]');
  await page.waitForSelector('.node-pop.done');
  await page.click('.jrow[data-stage="4"]');
  assert.equal(await page.textContent('.banner h2'), 'Master');
  await page.click('.guide');
  await active('map');
  assert.equal(await page.locator('#map-list .lvl').count(), 40);
  await go('progress');
  assert.match(await page.textContent('#history-detail'), /90%/);
  await page.focus('#history-bars [aria-pressed=true]');
  await page.keyboard.press('ArrowLeft');
  assert.match(await page.textContent('#history-detail'), / · 0%$/);

  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1024, 768], [1366, 1024]]) {
    await page.setViewportSize({ width, height });
    for (const tab of ['home', 'practice', 'progress', 'settings']) {
      await go(tab);
      const fits = await page.locator('.screen.active .scroller').evaluate(el => el.scrollWidth <= el.clientWidth + 1);
      assert.ok(fits, `${tab} overflows at ${width}×${height}`);
    }
  }
  assert.deepEqual(errors, []);
  console.log('Passed microphone release, first lesson, saved tone, stages, score history and layout checks.');
} finally {
  await browser.close();
}
