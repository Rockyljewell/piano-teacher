// Screenshots of every screen at iPad landscape, iPad portrait and phone size.
//   npx http-server -p 8080 .   (in another terminal)
//   node e2e/screens.mjs [outDir] [sizes: ipad-l,ipad-p,phone]
// The fake microphone plays a synthesized piano so the real listening path runs; a lesson piece
// is played through the same input path as the on-screen keys to reach its results.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { renderPiano, toWav } from '../tests/synth-piano.js';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = require('/opt/node22/lib/node_modules/playwright'));
}

const out = process.argv[2] || 'e2e-out/screens';
const only = (process.argv[3] || 'ipad-l,ipad-p,phone').split(',');
fs.mkdirSync(out, { recursive: true });
const URL = process.env.URL || 'http://localhost:8080/';
const SIZES = {
  'ipad-l': { width: 1180, height: 820 },
  'ipad-p': { width: 820, height: 1180 },
  phone: { width: 390, height: 844 },
};

const sr = 48000;
const notes = [{ midi: 60, t: 3, dur: 0.6, vel: 0.6 }];
for (let i = 0; i < 6; i++) for (const m of [60, 64, 67]) notes.push({ midi: m, t: 4.5 + i * 1.5, dur: 0.8, vel: 0.6 });
const wav = path.resolve(out, 'fake-mic.wav');
fs.writeFileSync(wav, toWav(renderPiano(notes, { sr, length: 14 }), sr));

const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'],
});

// A student part-way through: placed at level 7 with a few levels done and some history.
function seed() {
  const now = Date.now();
  const day = 864e5;
  const hist = [];
  for (let i = 0; i < 14; i++) hist.push({ t: now - (14 - i) * day * 0.6, level: 4 + Math.floor(i / 3), kind: ['sight', 'rhythm', 'scale'][i % 3], score: 62 + ((i * 17) % 35), stars: 1 + (i % 3), mode: 'tempo', xp: 14 });
  const s = {
    placed: true,
    level: 7,
    mastery: { 1: 100, 2: 100, 3: 80, 4: 70, 5: 60, 6: 40, 7: 12 },
    seenIntro: { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true },
    history: hist,
    stats: { seconds: 5400, pieces: 38, notes: 1900 },
    streak: { last: new Date().toDateString(), days: 4 },
    version: 2,
    keysTaught: { 'C major': true },
  };
  return s;
}

async function capture(sizeName) {
  const vp = SIZES[sizeName];
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: true, isMobile: sizeName === 'phone' });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => m.type() === 'error' && logs.push(`[console] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  let n = 0;
  const shot = async (name) => {
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(out, `${sizeName}-${String(++n).padStart(2, '0')}-${name}.png`) });
  };
  const ev = (fn, arg) => page.evaluate(fn, arg);

  // First run.
  await page.goto(URL);
  await ev(() => localStorage.clear());
  await page.reload();
  await page.waitForTimeout(700);
  await shot('home-first-run');

  // Setup (mic) -> wait for middle C from the fake mic.
  await ev(() => window.__maestro.app.openSetup());
  await page.waitForSelector('#screen-setup.active');
  await page.click('#btn-setup-go');
  await page.waitForTimeout(3600);
  await shot('setup');
  await ev(() => window.__maestro.app.show('placement'));
  await page.click('.exp-option[data-exp="some"]');
  await shot('placement-experience');

  // Reveal (as after a placement).
  await ev(() => window.__maestro.app.showPlacementReveal({ level: 9, tests: [{ score: 92 }, { score: 81 }, { score: 66 }, { score: 74 }, { score: 70 }], estimate: { low: 8, high: 10 } }));
  await page.waitForTimeout(1600);
  await shot('placement-reveal');

  // Seeded student.
  await ev((s) => {
    const { coach } = window.__maestro;
    const keep = coach.s.settings;
    Object.assign(coach.s, s, { settings: { ...keep, voice: false } });
    coach.save();
  }, seed());
  await page.reload();
  await page.waitForTimeout(800);
  await ev(() => (window.__maestro.coach.s.micChecked = true));
  await shot('home');
  await ev(() => window.__maestro.app.show('map'));
  await shot('map');
  for (const s of ['songs', 'practice', 'progress', 'settings']) {
    await ev((s) => window.__maestro.app.show(s), s);
    await shot(s);
  }
  await ev(() => window.__maestro.app.show('songs'));
  await page.click('#song-grid > *:first-child');
  await shot('song-sheet');
  await ev(() => document.querySelector('#song-sheet').classList.add('hidden'));

  // Level intro and key lesson.
  await ev(() => window.__maestro.app.show('home'));
  await ev(() => {
    const { coach } = window.__maestro;
    delete coach.s.seenIntro[7];
    window.__maestro.run(coach.nextActivity());
  });
  await page.waitForTimeout(800);
  await shot('level-intro');
  await ev(() => window.__maestro.app.showKeyLesson && window.__maestro.app.showKeyLesson({ key: { tonic: 7, minor: false }, level: 8 }));
  await page.waitForTimeout(600);
  if (await ev(() => document.querySelector('#screen-key').classList.contains('active'))) await shot('key-lesson');

  // A lesson piece: get ready, playing (graded by a simulated student), pause, results.
  await ev(() => {
    const { coach } = window.__maestro;
    coach.markIntroSeen(7);
    window.__maestro.run({ kind: 'sight', level: 7, mode: 'tempo', tempoFactor: 0, seed: 3, plan: { lesson: 4, total: 15 }, lesson: 4, total: 15, label: 'Play it with the beat', coachLine: 'A fresh piece at tempo.', tip: 'Read ahead and keep the beat.' });
  });
  await page.waitForTimeout(900);
  if (await page.isVisible('#prep:not(.hidden)')) await shot('play-get-ready');
  await ev(() => {
    window.__autoplay = () => {
      const { audio } = window.__maestro;
      const s0 = window.__maestro.session();
      let k = 0;
      const tick = () => {
        const s = window.__maestro.session();
        if (!s || s.finished || s !== s0) return;
        for (const n of s.expectedNotes(0.05)) {
          if (n._played) continue;
          const dt = (n.beat - s.beat) * s.spb;
          if (s.mode === 'wait' || dt <= 0.01) {
            n._played = true;
            k++;
            const midi = k % 9 === 4 ? n.midi + 1 : n.midi;
            const jitter = ((k * 37) % 11) / 11 - 0.5;
            audio.noteOn(midi, audio.now() + jitter * 0.12, 0.7, 'touch');
            setTimeout(() => audio.noteOff(midi, audio.now(), 'touch'), 220);
          }
        }
        requestAnimationFrame(tick);
      };
      tick();
    };
  });
  if (await page.isVisible('#btn-prep-go')) await page.click('#btn-prep-go');
  await page.waitForFunction(() => !!window.__maestro.session(), null, { timeout: 8000 });
  await ev(() => window.__autoplay());
  await page.waitForTimeout(7000);
  await shot('play-graded');
  await ev(() => {
    const s = window.__maestro.session();
    s.pause();
    document.querySelector('#pause-menu').classList.remove('hidden');
  });
  await shot('play-paused');
  await ev(() => {
    document.querySelector('#pause-menu').classList.add('hidden');
    window.__maestro.session().resume();
    window.__autoplay();
  });
  await page.waitForSelector('#results:not(.hidden)', { timeout: 120000 });
  await page.waitForTimeout(2600);
  await shot('results');
  await ev(() => window.__maestro.app.stopPlay());

  // Listening lost dialog and the listening check.
  await ev(() => {
    window.__maestro.app.show('home');
    window.__maestro.app.openDiagnostics();
  });
  await page.waitForTimeout(1500);
  await shot('listening-check');
  await ev(() => window.__maestro.app.closeDiagnostics());

  // Free play, with notes coming from the fake mic loop.
  await ev(() => window.__maestro.app.startFreePlay());
  await page.waitForTimeout(800);
  await ev(() => {
    const { audio } = window.__maestro;
    for (const m of [48, 60, 64, 67]) audio.noteOn(m, audio.now(), 0.7, 'touch');
  });
  await page.waitForTimeout(500);
  await shot('free-play');
  await ev(() => window.__maestro.app.stopPlay());

  await ctx.close();
  return logs;
}

const all = [];
for (const s of only) {
  const logs = await capture(s);
  console.log(`${s}: done`, logs.length ? `\n  ${logs.join('\n  ')}` : '');
  all.push(...logs);
}
await browser.close();
