// Against a running Maestro server: URL=http://localhost:8080/ node e2e/library.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const go = (screen) => page.click(`.screen.active .rail [data-go="${screen}"]`);
  const titles = () => page.locator('#song-grid .song-title').allTextContents();
  const pressed = (selector) => page.getAttribute(selector, 'aria-pressed');
  const save = '[data-save="fur-elise"]';
  const preview = '[data-preview="fur-elise"]';

  // The engine holds the microphone for a demo even without microphone permission.
  async function startPreview(selector) {
    await page.click(selector);
    await page.waitForFunction(() => window.__maestro.audio.holdReasons.includes('demo'));
    assert.equal(await pressed(selector), 'true');
  }
  async function checkStopped(selector) {
    assert.equal(await pressed(selector), 'false');
    assert.equal(await page.evaluate(() => window.__maestro.audio.holdReasons.includes('demo')), false);
  }

  await page.goto(process.env.URL || 'http://localhost:8080/');
  await go('songs');
  const all = await titles();
  assert.ok(all.length > 1);
  await page.selectOption('#song-sort', 'name');
  assert.deepEqual(await titles(), [...all].sort((a, b) => a.localeCompare(b)));
  await page.selectOption('#song-sort', 'level');
  await page.click('[data-cat="Classical"]');
  assert.ok((await titles()).length < all.length);
  await page.click('#song-clear');
  assert.deepEqual(await titles(), all);
  await page.fill('#song-search', 'Beethoven fur elise');
  assert.deepEqual(await titles(), ['Für Elise']);
  await page.click(save);
  await page.reload();
  await go('songs');
  await page.click('[data-saved]');
  assert.deepEqual(await titles(), ['Für Elise']);
  assert.equal(await pressed(save), 'true');
  await page.click('[data-playable]');
  assert.deepEqual(await titles(), []); // even the easiest arrangement is above level 1
  await page.click('[data-playable]');

  await startPreview(preview);
  await page.click(preview);
  await checkStopped(preview);
  await startPreview(preview);
  await go('home');
  await checkStopped(preview);
  await go('songs');

  await page.click('#song-grid [data-song="fur-elise"]');
  await page.click('#sheet-arrs [data-arr="both"]');
  assert.equal(await pressed('#sheet-arrs [data-arr="both"]'), 'true');
  const roll = page.locator('#sheet-preview > svg rect');
  const bothHands = await roll.count();
  await startPreview('#sheet-preview');
  await page.click('#sheet-hands [data-hands="L"]');
  assert.equal(await pressed('#sheet-hands [data-hands="L"]'), 'true');
  await checkStopped('#sheet-preview');
  const leftHand = await roll.count();
  assert.ok(leftHand > 0 && leftHand < bothHands, 'Left-hand preview should show fewer notes');
  await startPreview('#sheet-preview');
  await page.locator('#sheet-tempo').press('Home');
  await checkStopped('#sheet-preview');
  assert.match(await page.textContent('#sheet-tempo-val'), /40%/);
  await startPreview('#sheet-preview');
  await page.keyboard.press('Escape');
  await page.locator('#song-sheet').waitFor({ state: 'hidden' });
  await checkStopped('#sheet-preview');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.song), 'fur-elise');

  await page.click(save);
  assert.deepEqual(await titles(), []);
  await page.click('.song-empty button');
  assert.deepEqual(await titles(), all);
  assert.equal(await pressed(save), 'false');
  assert.deepEqual(errors, []);
  console.log('Song search, saved songs, filters, arrangement, hands and piano previews passed.');
} finally {
  await browser.close();
}
