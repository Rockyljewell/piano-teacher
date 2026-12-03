// The on-screen keyboard on phones, portrait and landscape: white keys wide enough to play with a
// finger, a window of the range that follows the music, the minimap over the keys (tap or drag
// to move the window), and real touches on the keys reaching the lesson as notes.
//   npx http-server -p 8080 .   (in another terminal)
//   node e2e/phone-keys.mjs [outDir]
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = require('/opt/node22/lib/node_modules/playwright'));
}
const out = process.argv[2] || 'e2e-out/phone-keys';
fs.mkdirSync(out, { recursive: true });
const URL = process.env.URL || 'http://localhost:8080/';
// iPhone-sized viewports with Safari's bars: portrait, and on its side
const SIZES = { portrait: { width: 390, height: 664 }, landscape: { width: 750, height: 340 } };
const MIN_KEY = 38;

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
let failed = 0;
const ok = (cond, msg) => {
  console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) failed++;
};
for (const [name, vp] of Object.entries(SIZES)) {
  console.log(name);
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForTimeout(500);
  const shot = (n) => page.screenshot({ path: path.join(out, `${name}-${n}.png`) });

  // A both-hands lesson at level 7 (range C2-C5), in wait mode so touches are graded as they come.
  await page.evaluate(() => {
    const { coach } = window.__maestro;
    coach.setSetting('voice', false);
    coach.s.micChecked = true; // (the fake microphone: free play below goes through the listening check)
    window.__maestro.run({ kind: 'sight', level: 7, mode: 'wait', tempoFactor: 0, seed: 3, free: true, label: 'Phone keys' });
  });
  await page.waitForTimeout(700);
  await shot('1-get-ready');
  const prep = await page.evaluate(() => {
    const st = window.__maestro.stage;
    const firsts = window.__maestro.app.prepStarts();
    const vis = (m) => {
      const k = st.keys.get(m);
      return k && k.x >= st.L.kb.x - 1 && k.x + k.w <= st.L.kb.x + st.L.kb.w + 1;
    };
    return { windowed: st.windowed, keyW: st.whiteW, kbH: st.L.kb.h, h: st.h, firstsVisible: firsts.filter(vis).length, firsts: firsts.length };
  });
  ok(prep.keyW >= MIN_KEY, `white keys ${prep.keyW.toFixed(1)} px wide (at least ${MIN_KEY})`);
  ok(prep.kbH >= 150 || prep.kbH >= prep.h * 0.4, `keyboard ${Math.round(prep.kbH)} px tall of a ${Math.round(prep.h)} px stage`);
  ok(prep.firstsVisible >= 1, `the key to start on is in view (${prep.firstsVisible} of ${prep.firsts} first keys)`);

  // Start, then play the piece with real touches on the on-screen keys.
  if (await page.isVisible('#btn-prep-go')) await page.tap('#btn-prep-go');
  await page.waitForFunction(() => !!window.__maestro.session(), null, { timeout: 8000 });
  await page.waitForFunction(() => window.__maestro.session().beat >= 0, null, { timeout: 15000 }); // (after the count-in)
  let tapped = 0,
    offscreen = 0;
  for (let i = 0; i < 8; i++) {
    // the notes the lesson waits for now; tap each where it is on screen (the window follows)
    await page.waitForTimeout(450);
    const where = () =>
      page.evaluate(() => {
        const s = window.__maestro.session();
        const st = window.__maestro.stage;
        const r = document.querySelector('#stage').getBoundingClientRect();
        return (s.waitGroup ? s.waitGroup.notes : []).filter((n) => !s.status.has(n.id)).map((n) => {
          const k = st.keys.get(n.midi);
          const inView = !!k && k.x + k.w / 2 > st.L.kb.x && k.x + k.w / 2 < st.L.kb.x + st.L.kb.w;
          return { midi: n.midi, inView, x: k ? r.left + k.x + k.w / 2 : 0, y: r.top + st.L.kb.y + st.L.kb.h * (k && k.black ? 0.4 : 0.85) };
        });
      });
    let due = await where();
    if (!due.length) break;
    for (let guard = 0; due.length && guard < 6; guard++) {
      const d = due.find((x) => x.inView);
      if (!d) {
        offscreen++;
        break;
      }
      // (wait mode takes a note once the playhead has reached it, as a player would play it)
      await page.waitForFunction((m) => {
        const s = window.__maestro.session();
        const n = s.waitGroup && s.waitGroup.notes.find((x) => x.midi === m);
        return !n || s.beat >= n.beat - 0.01;
      }, d.midi, { timeout: 10000 });
      due = await where();
      const d2 = due.find((x) => x.midi === d.midi && x.inView);
      if (!d2) continue;
      await page.touchscreen.tap(d2.x, d2.y);
      tapped++;
      await page.waitForTimeout(120);
      due = await where();
    }
    if (i === 2) await shot('2-playing');
  }
  const graded = await page.evaluate(() => [...window.__maestro.session().status.values()].filter((v) => v.s === 'hit').length);
  ok(tapped >= 6 && graded >= tapped - 1, `touches on the keys are played and graded: ${tapped} tapped, ${graded} hits${offscreen ? ` (${offscreen} due notes were off-screen)` : ''}`);

  // The minimap: a tap at its left end moves the window to the low keys.
  const before = await page.evaluate(() => window.__maestro.stage.viewStart);
  const mm = await page.evaluate(() => {
    const st = window.__maestro.stage;
    const r = document.querySelector('#stage').getBoundingClientRect();
    return st.windowed ? { x: r.left + st.L.mini.x + 6, y: r.top + st.L.mini.y + st.L.mini.h / 2 } : null;
  });
  if (mm) {
    await page.touchscreen.tap(mm.x, mm.y);
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => window.__maestro.stage.viewStart);
    ok(after < before || before === 0, `tapping the minimap moves the window (${before.toFixed(1)} -> ${after.toFixed(1)})`);
    await shot('3-minimap-moved');
  } else ok(true, 'the whole range fits: no minimap needed');

  // Free play: the full 88 keys, a window you move yourself, and touches sound.
  await page.evaluate(() => window.__maestro.app.stopPlay());
  await page.evaluate(() => window.__maestro.app.startFreePlay());
  // (after the short listening check of the room)
  await page.waitForFunction(() => document.querySelector('#screen-play').classList.contains('free') && !!window.__maestro.stage.keys.get(60), null, { timeout: 10000 });
  await page.waitForTimeout(400);
  const fp = await page.evaluate(() => {
    const st = window.__maestro.stage;
    const r = document.querySelector('#stage').getBoundingClientRect();
    const c4 = st.keys.get(60);
    return { keyW: st.whiteW, windowed: st.windowed, x: r.left + c4.x + c4.w / 2, y: r.top + st.L.kb.y + st.L.kb.h * 0.85 };
  });
  ok(fp.windowed && fp.keyW >= MIN_KEY, `free play: a window of the 88 keys, ${fp.keyW.toFixed(1)} px each, middle C in view`);
  // (held, not tapped: the note shows while the key is down)
  await page.mouse.move(fp.x, fp.y);
  await page.mouse.down();
  await page.waitForTimeout(250);
  ok(await page.evaluate(() => document.querySelector('#free-display').textContent.includes('C4')), 'holding middle C sounds it and shows "C4"');
  await shot('4-free-play');
  await page.mouse.up();
  ok(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
