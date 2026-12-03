// The listening loop, end to end, at iPad landscape, iPad portrait and phone size: a synthesized
// piano is fed in as the microphone and played on the lesson's own beat grid, through the real
// capture worklet -> listener worker -> transcriber -> grading engine. One note is played late,
// one is a wrong key and one is left out; the test checks each is graded as such, that the rest
// are hits, and saves screenshots of the graded staff.
//   npx http-server -p 8080 .   (in another terminal)
//   node e2e/listen-grade.mjs [outDir] [sizes]
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { renderPiano } from '../tests/synth-piano.js';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = require('/opt/node22/lib/node_modules/playwright'));
}
const out = process.argv[2] || 'e2e-out/listen-grade';
const only = (process.argv[3] || 'ipad-l,ipad-p,phone').split(',');
fs.mkdirSync(out, { recursive: true });
const URL = process.env.URL || 'http://localhost:8080/';
const SIZES = { 'ipad-l': { width: 1180, height: 820 }, 'ipad-p': { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };
const SR = 48000;
const b64 = (f32) => Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength).toString('base64');

// The lesson: level 7 sight-reading (both hands, eighth notes), fixed seed, at its own tempo.
const ACT = { kind: 'sight', level: 7, mode: 'tempo', tempoFactor: 0, seed: 3, free: true, label: 'Listening test' };
const LATE = 2; // note index played 160 ms late
const LATE_S = 0.16;
const WRONG = 5; // note index played a minor third too high (a semitone off can be heard as the
// due note under lesson hints: listener behaviour that predates this test, see the PR notes)
const SKIP = 8; // note index left out

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
let failed = 0;
for (const size of only) {
  const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 1, hasTouch: true });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && logs.push(`[console] ${m.text()}`));
  // The microphone is a second AudioContext: room noise, plus piano notes scheduled on demand.
  await page.addInitScript(() => {
    const fake = new AudioContext({ sampleRate: 48000 });
    const dest = fake.createMediaStreamDestination();
    window.__fake = { ctx: fake, dest, buffers: new Map() };
    navigator.mediaDevices.getUserMedia = async () => {
      await fake.resume();
      return dest.stream;
    };
  });
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForTimeout(600);

  // The piece the app will build (same generator, same seed), and the notes it needs.
  const piece = await page.evaluate(async (act) => {
    const m = await import('/js/ui/play.js');
    const p = m.buildPiece(act);
    return { notes: p.notes.map((n) => ({ id: n.id, midi: n.midi, beat: n.beat, dur: n.dur })), bpm: p.bpm };
  }, ACT);
  const sorted = [...piece.notes].sort((a, b) => a.beat - b.beat || a.midi - b.midi);
  const plan = sorted.map((n, i) => ({ ...n, i, play: i === SKIP ? null : i === WRONG ? n.midi + 3 : n.midi, late: i === LATE ? LATE_S : 0 }));
  const midis = [...new Set(plan.filter((p) => p.play != null).map((p) => p.play))];
  const bufs = {};
  for (const m of midis) bufs[m] = b64(renderPiano([{ midi: m, t: 0.01, dur: 0.45, vel: 0.6 }], { sr: SR, length: 0.8, noise: 0 }));
  const noise = b64(renderPiano([], { sr: SR, length: 2, noise: 0.0015 }));
  await page.evaluate(
    ({ bufs, noise }) => {
      const F = window.__fake;
      const dec = (s) => {
        const bin = atob(s);
        const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const f = new Float32Array(u.buffer);
        const b = F.ctx.createBuffer(1, f.length, 48000);
        b.copyToChannel(f, 0);
        return b;
      };
      for (const [m, s] of Object.entries(bufs)) F.buffers.set(+m, dec(s));
      const n = F.ctx.createBufferSource();
      n.buffer = dec(noise);
      n.loop = true;
      n.connect(F.dest);
      n.start();
    },
    { bufs, noise },
  );

  // Start the lesson through the normal path: microphone + room check, then the get-ready card.
  await page.evaluate((act) => {
    const { coach, app } = window.__maestro;
    coach.s.micChecked = true;
    coach.setSetting('voice', false);
    coach.setSetting('autoLatency', false);
    coach.setSetting('repeatBars', false); // (a missed bar would be played again: keep one take)
    app.withListening(() => app.runActivity(act));
  }, ACT);
  await page.waitForSelector('#btn-prep-go', { timeout: 15000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, `${size}-1-get-ready.png`) });
  await page.click('#btn-prep-go');
  await page.waitForFunction(() => !!window.__maestro.session(), null, { timeout: 10000 });

  // Schedule every note on the fake mic's clock, from the session's own beat -> time map.
  const scheduled = await page.evaluate((plan) => {
    const F = window.__fake;
    const s = window.__maestro.session();
    const { audio } = window.__maestro;
    const offset = F.ctx.currentTime - audio.now();
    let n = 0;
    for (const p of plan) {
      if (p.play == null) continue;
      const t = s.timeOfBeat(p.beat) + p.late + offset;
      if (t < F.ctx.currentTime + 0.05) continue;
      const src = F.ctx.createBufferSource();
      src.buffer = F.buffers.get(p.play);
      src.connect(F.dest);
      src.start(t);
      n++;
    }
    return { n, spb: s.spb, mic: audio.micOn };
  }, plan);
  console.log(`${size}: ${plan.length} notes in the piece, ${scheduled.n} scheduled, mic ${scheduled.mic ? 'on' : 'OFF'}, ${Math.round(60 / scheduled.spb)} bpm`);

  // Just after the late note: a hairline from the note to where it was played.
  await page.waitForFunction((b) => (window.__maestro.session() || {}).beat > b, plan[LATE].beat + 0.5, { timeout: 60000 });
  await page.screenshot({ path: path.join(out, `${size}-2a-late-note.png`) });
  // Just after the wrong key: the late note's hairline and the wrong note's cross on the staff.
  await page.waitForFunction((b) => (window.__maestro.session() || {}).beat > b, plan[WRONG].beat + 0.45, { timeout: 60000 });
  await page.screenshot({ path: path.join(out, `${size}-2b-wrong-note.png`) });
  // Mid-piece: the graded staff (after the late, wrong and skipped notes have gone by).
  const shotBeat = plan[SKIP].beat + 1.2;
  await page.waitForFunction((b) => (window.__maestro.session() || {}).beat > b, shotBeat, { timeout: 60000 });
  await page.screenshot({ path: path.join(out, `${size}-2-graded-staff.png`) });
  await page.waitForSelector('#results:not(.hidden)', { timeout: 90000 });
  await page.waitForTimeout(2600);
  await page.screenshot({ path: path.join(out, `${size}-3-results.png`) });
  const status = await page.evaluate(() => {
    const s = window.__maestro.session();
    // (keyed by beat and pitch: note ids are made per build of the piece)
    const key = new Map(s.piece.notes.map((n) => [n.id, `${n.beat}:${n.midi}`]));
    return { status: [...s.status].map(([id, st]) => [key.get(id), st.s, st.err ?? null, st.grade ?? null]), wrong: s.wrong.map((w) => w.midi) };
  });
  const res = await page.evaluate(() => ({ score: document.querySelector('#res-score').textContent, notes: document.querySelector('#res-notes').textContent, extra: document.querySelector('#res-extra').textContent }));

  // Checks.
  const st = new Map(status.status.map(([k, s, err, grade]) => [k, { s, err, grade }]));
  for (const p of plan) p.id = `${p.beat}:${p.midi}`;
  const errs = plan.filter((p) => p.i !== LATE && p.play === p.midi && st.get(p.id)?.s === 'hit').map((p) => st.get(p.id).err);
  const median = errs.sort((a, b) => a - b)[Math.floor(errs.length / 2)] || 0;
  const hitsExpected = plan.filter((p) => p.i !== WRONG && p.i !== SKIP);
  const hit = hitsExpected.filter((p) => st.get(p.id)?.s === 'hit').length;
  const late = st.get(plan[LATE].id);
  const checks = [
    [hit >= hitsExpected.length - 1, `notes played right are graded as hits: ${hit}/${hitsExpected.length} (median timing ${Math.round(median * 1000)} ms)`],
    [late && late.s === 'hit' && Math.abs(late.err - median - LATE_S) < 0.06, `the note played ${LATE_S * 1000} ms late is graded late: ${late ? `${Math.round((late.err - median) * 1000)} ms after the others, "${late.grade}"` : 'not graded'}`],
    [st.get(plan[WRONG].id)?.s !== 'hit' && status.wrong.includes(plan[WRONG].play), `the wrong key (${plan[WRONG].play} for ${plan[WRONG].midi}) is a wrong note, its note not a hit`],
    [st.get(plan[SKIP].id)?.s === 'miss', 'the note left out is a miss'],
    [!logs.length, `no page errors${logs.length ? `: ${logs.join(' | ')}` : ''}`],
  ];
  for (const [ok, msg] of checks) {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`);
    if (!ok) failed++;
  }
  console.log(`  results screen: ${res.score}% · notes ${res.notes} · ${res.extra}`);
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
