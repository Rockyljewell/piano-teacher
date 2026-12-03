// Navigation rail, Home (learning path + today), level intro, lesson map, practice, progress and
// settings.
import { $, $$, S, app, audio, coach, esc, screen, show, say, showLine, sfx, toast, unlockVoice, getVoice, voiceReady, rise, popIn, countUp, fillRange } from './core.js';
import { icon, wordmark, reducedMotion } from './brand.js';
import { Stage } from '../render/stage.js';
import { prepInfo } from './prep.js';
import { levelInfo, LEVELS, STAGES } from '../music/curriculum.js';
import { generate } from '../music/generator.js';
import { isBlack, Key } from '../music/theory.js';
import { allKeys, signature } from '../music/keylesson.js';
import { XP_MAX, PROGRESSION } from '../coach.js';
import { planSegs } from './results.js';

// (Stages used to have their own colours; everything is ink now. Kept so callers still work.)
export const STAGE_VARS = STAGES.map(() => '');
export const stageOf = (n) => Math.max(0, STAGES.findIndex((s) => n >= s.from && n <= s.to));
// A level title inside a sentence: lowercase the first word, but keep note names ("G position",
// "F major and B flat"), "C" in "Middle C" and proper names (Alberti) as they are.
function inSentence(t) {
  const first = t.split(/[\s:,]/)[0];
  if (/^[A-G][♯♭]?$/.test(first) || /^(Alberti)$/.test(first)) return t;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

const MAX_XP = XP_MAX; // per exercise (coach.xpFor)
const XP_PER_EXERCISE = 10; // about, over a lesson plan (for "about N exercises")

// Wake the audio context and speech on the first touch so UI sounds and the coach voice work.
document.addEventListener(
  'pointerdown',
  () => {
    unlockVoice();
    audio.ensureContext().catch(() => {});
  },
  { once: true, capture: true },
);

// ---- navigation rail ------------------------------------------------------------------------
const NAV = [
  ['home', 'Learn', 'home'],
  ['songs', 'Songs', 'note'],
  ['practice', 'Practice', 'target'],
  ['free', 'Free play', 'pianokeys'],
  ['progress', 'Progress', 'chart'],
];
function railHtml(active) {
  const item = ([id, label, ic]) =>
    `<button class="nav${id === active ? ' on' : ''}" data-go="${id}"${id === active ? ' aria-current="page"' : ''}>${icon(ic, 22)}<span>${label}</span></button>`;
  return `<div class="logo">${wordmark(30)}</div>${NAV.map(item).join('')}<div class="spacer"></div>${item(['settings', 'Settings', 'gear'])}
    <div class="me"><span class="label">You</span><b class="rail-level"></b></div>`;
}
for (const r of $$('[data-rail]')) r.innerHTML = railHtml(r.dataset.rail);
function updateRails() {
  const txt = coach.s.placed ? `Level ${coach.level}` : 'Not placed yet';
  for (const el of $$('.rail-level')) el.textContent = txt;
}

// ---- home ---------------------------------------------------------------------------------
// Left: today's lesson, with a piece at its level drawn by the play screen's own renderer (staff
// and keyboard, the hand position on the keys). Right: today's goal and the 40 levels as a ruled
// index. Tapping a level opens its details in place.
const pad2 = (n) => String(n).padStart(2, '0');

function levelStars(n) {
  const m = coach.s.mastery[n] || 0;
  if (!m) return 0;
  return m >= 100 ? 3 : m >= 60 ? 2 : 1;
}
const starMarks = (k, size = 14) => `<span class="marks" aria-hidden="true">${[0, 1, 2].map((j) => icon(j < k ? 'star' : 'starOff', size)).join('')}</span>`;

function homeLine(placed, lv) {
  if (!placed) return "Tap Start and I'll find your level with a few short pieces.";
  const h = new Date().getHours();
  const hello = h < 12 ? 'Good morning.' : h < 18 ? 'Welcome back.' : 'Good evening.';
  const sm = coach.summary();
  if (sm.todayXp >= sm.dailyGoal) return `${hello} Daily goal done. Want a song for fun?`;
  if (sm.streak >= 2) return `${hello} ${sm.streak} days in a row. Let's keep it going.`;
  return `${hello} Ready for ${inSentence(lv.title)}?`;
}

function renderPath() {
  const placed = coach.s.placed;
  const cur = placed ? coach.level : 0;
  let html = placed ? '' : `<button class="lv-start" data-np="place"><span class="label">First step</span><b>Find my level</b>${icon('fwd', 22)}</button>`;
  STAGES.forEach((st, si) => {
    const levels = LEVELS.filter((l) => l.n >= st.from && l.n <= st.to);
    const total = levels.length;
    const done = placed ? Math.max(0, Math.min(total, cur - st.from)) : 0;
    const rows = levels
      .map((l, i) => {
        const n = l.n;
        const state = !placed ? 'locked' : n < cur ? 'done' : n === cur ? 'current' : 'locked';
        const label = `Level ${n}: ${esc(l.title)}${state === 'done' ? ', done' : state === 'current' ? ', your level' : ', locked'}`;
        let mark = '';
        if (state === 'done') mark = levelStars(n) ? starMarks(levelStars(n)) : `<span class="marks">${icon('check', 16)}</span>`;
        else if (state === 'current') {
          const ps = coach.planStatus();
          mark = `<span class="now">Now · ${ps.lesson}/${ps.total}</span>`;
        } else mark = `<span class="marks dim">${icon('lock', 14)}</span>`;
        return `<li><button class="node lvrow ${state}" data-level="${n}" style="--i:${i}" aria-label="${label}" aria-haspopup="dialog"><span class="n">${pad2(n)}</span><span class="t">${esc(l.title)}</span>${mark}</button></li>`;
      })
      .join('');
    html += `<section class="stage-sec${placed && cur >= st.from && cur <= st.to ? ' here' : ''}">
      <header class="lv-head"><span class="label">Stage ${si + 1} · ${st.from}–${st.to}</span><h3>${esc(st.name)}</h3><span class="lv-count">${done}/${total}</span></header>
      <ol class="lv-list">${rows}</ol></section>`;
  });
  popFor = 0;
  $('#path-nodes').innerHTML = html;
  // Scroll so the current level sits comfortably in view.
  const col = $('#path-col');
  const node = placed ? col.querySelector('.node.current') : null;
  col.style.scrollBehavior = 'auto';
  if (!node) col.scrollTop = 0;
  else {
    const sec = node.closest('.stage-sec');
    const top = sec.getBoundingClientRect().top - col.getBoundingClientRect().top + col.scrollTop;
    col.scrollTop = Math.max(0, top - 8);
  }
  col.style.scrollBehavior = '';
}

// ---- home: a tapped level opens its card in place, under its row -----------------------------
let popFor = 0;
function closeNodePop(instant = false) {
  for (const el of $$('#path-nodes .node-pop')) {
    if (instant || reducedMotion()) el.remove();
    else {
      el.classList.add('out');
      setTimeout(() => el.remove(), 130);
    }
  }
  for (const b of $$('#path-nodes .node.sel')) b.classList.remove('sel');
  popFor = 0;
}

function nodePopHtml(n) {
  const placed = coach.s.placed;
  const cur = placed ? coach.level : 0;
  const lv = levelInfo(n);
  const first = (lv.concept || '').split(/(?<=[.!?])\s/)[0];
  if (!placed) {
    return ['locked', `<p>${esc(first)}</p><p class="fine">Find your level first. I'll unlock everything you already know.</p>
      <div class="np-actions"><button class="btn btn-primary" data-np="place">${icon('play', 16)} Find my level</button></div>`];
  }
  if (n === cur) {
    const ps = coach.planStatus();
    const next = ps.next;
    const label = next && next.kind === 'intro' ? `Start Level ${n}` : 'Continue';
    const up = next && next.kind !== 'intro' && next.label ? `Up next: ${next.label}` : first;
    return ['cur', `<p>${esc(up)}</p>
      <div class="np-prog"><span class="label">Lesson ${ps.lesson} of ${ps.total}</span>${planSegs(ps, 'np')}</div>
      <div class="np-actions"><button class="btn btn-primary" data-np="start">${icon('play', 16)} ${label}</button><span class="np-xp label" title="Up to ${MAX_XP} XP per exercise">Up to ${MAX_XP} XP</span></div>`];
  }
  if (n < cur) {
    const k = levelStars(n);
    return ['done', `<p>${esc(first)}</p><div class="np-stars">${starMarks(k, 18)}<span class="label">${k ? `${k} of 3 stars` : 'Passed'}</span></div>
      <div class="np-actions"><button class="btn" data-np="practice">${icon('retry', 16)} Practise again</button></div>`];
  }
  return ['locked', `<p>${esc(first)}</p><p class="fine">Finish Level ${cur} to unlock it. You can still try it for practice.</p>
    <div class="np-actions"><button class="btn" data-np="practice">Try it anyway</button><button class="btn btn-ghost" data-go="map">All levels</button></div>`];
}

function openNodePop(btn) {
  closeNodePop(true);
  const n = +btn.dataset.level;
  const li = btn.closest('li');
  if (!li) return;
  const [kind, inner] = nodePopHtml(n);
  const el = document.createElement('li');
  el.className = `node-pop ${kind}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `Level ${n}`);
  el.innerHTML = `<div class="np-card">${inner}</div>`;
  li.after(el);
  btn.classList.add('sel');
  popFor = n;
  requestAnimationFrame(() => {
    const col = $('#path-col');
    const r = el.getBoundingClientRect(),
      cr = col.getBoundingClientRect();
    const over = r.bottom + 12 - cr.bottom;
    if (over > 0) col.scrollBy({ top: over, behavior: reducedMotion() ? 'auto' : 'smooth' });
  });
}

function weekHtml(sm) {
  const days = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const today = new Date();
  const practicedToday = sm.todayXp > 0;
  // The streak counts consecutive days up to the last practice (today or yesterday).
  const lit = new Set();
  const run = sm.streak;
  for (let i = 0; i < Math.min(7, run); i++) lit.add(practicedToday ? i : i + 1);
  let html = '';
  for (let back = 6; back >= 0; back--) {
    const d = new Date(today);
    d.setDate(today.getDate() - back);
    const isToday = back === 0;
    html += `<span class="d${isToday ? ' today' : ''}${lit.has(back) ? ' lit' : ''}"><i></i>${days[d.getDay()]}</span>`;
  }
  return html;
}

// What the numbers showed last time, so they count up from there (first visit: from 0).
const SEEN = { xp: 0, today: 0 };

// ---- home: the piece drawn as music --------------------------------------------------------
// The same Stage that runs the lessons, in preview mode: the staff, the keyboard and the hand
// position. On arrival the playhead reads the first bars once and the keys answer in accent
// ("this is what you'll play"), then it rests at the start with the hands in place.
let homeStage = null;
let homeRaf = 0;
let homePiece = null;
function homePreview(level) {
  const canvas = $('#home-stage');
  if (!canvas) return;
  cancelAnimationFrame(homeRaf);
  if (!homeStage) homeStage = new Stage(canvas);
  const piece = introPiece(level);
  homePiece = piece;
  const cap = $('#home-stage-cap');
  if (!piece) {
    cap.textContent = '';
    return;
  }
  let prep = null;
  try {
    const info = prepInfo(piece, { level });
    prep = { keys: info.keys, anyKey: info.anyKey, middleC: false, guide: true };
    cap.textContent = `A piece at this level · ${piece.key.name} · ${piece.tsName} · ${info.text}`;
  } catch {
    cap.textContent = `A piece at this level · ${piece.key.name} · ${piece.tsName}`;
  }
  homeStage.setOptions({ showStaff: true, showFalling: false, showNames: coach.showNames(level), showFingers: true, showHints: true, noteColors: false, preview: true });
  homeStage.setPiece(piece);
  const start = -0.35;
  const draw = (beat, hints) => {
    if (!homeStage.w) return;
    homeStage.draw({ nowBeat: beat, status: new Map(), hints: hints || new Map(), heard: new Map(), prep: beat <= start ? prep : null, guide: beat > start ? prep : null });
  };
  const size = () => {
    homeStage.resize();
    draw(start);
  };
  size();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => homePiece === piece && size());
  if (reducedMotion() || S.screen !== 'home') return;
  // one read-through of the first two bars, at a calm pace
  const span = Math.min(piece.totalBeats, piece.beatsPer * 2);
  const spb = 60 / Math.max(60, Math.min(96, piece.bpm || 80));
  const t0 = performance.now() + 900;
  const lit = new Set();
  const step = () => {
    if (S.screen !== 'home' || homePiece !== piece) return;
    const t = (performance.now() - t0) / 1000;
    if (t < 0) {
      homeRaf = requestAnimationFrame(step);
      return;
    }
    const beat = start + t / spb;
    if (beat > span + 0.6) {
      // back to the start, hands in place
      homeStage.clearFx();
      draw(start);
      return;
    }
    const hints = new Map();
    for (const n of piece.notes) {
      if (n.beat <= beat && n.beat > beat - 0.25) hints.set(n.midi, n.hand);
      if (n.beat <= beat && !lit.has(n.id)) {
        lit.add(n.id);
        homeStage.land(n);
      }
    }
    draw(beat, hints);
    homeRaf = requestAnimationFrame(step);
  };
  homeRaf = requestAnimationFrame(step);
}
window.addEventListener('resize', () => {
  if (S.screen === 'home' && homeStage && homePiece) homePreview(coach.s.placed ? coach.level : 1);
});

function renderHome() {
  const sm = coach.summary();
  const placed = coach.s.placed;
  const lv = levelInfo(coach.level);
  updateRails();
  renderPath();
  $('#pill-streak').innerHTML = `<span class="label">Streak</span><b>${sm.streak}</b><span class="label">day${sm.streak === 1 ? '' : 's'}</span>`;
  $('#pill-xp').innerHTML = `<span class="label">Total</span><b class="xp-n">${SEEN.xp.toLocaleString()}</b><span class="label">XP</span>`;
  countUp($('#pill-xp .xp-n'), SEEN.xp, sm.xp, { ms: 800, delay: 260, fmt: (v) => v.toLocaleString() });
  const micOk = audio.micOn || coach.s.micChecked;
  const pm = $('#pill-mic');
  pm.classList.toggle('on', !!micOk);
  pm.innerHTML = `<i class="dot"></i><span class="label">${audio.micOn ? 'Listening' : micOk ? 'Mic ready' : 'Set up mic'}</span>`;
  const next = placed ? coach.nextActivity() : null;
  if (placed) {
    const ps = sm.plan;
    const concept = (lv.concept || '').split(/(?<=[.!?])\s/)[0];
    const upNext = next && next.kind !== 'intro' && next.label ? `Up next: ${next.label}.` : concept;
    $('#today-level').innerHTML = `<p class="label">Level ${pad2(lv.n)} · ${esc(lv.stage)} · Lesson ${ps.lesson} of ${ps.total}</p><h1 class="display">${esc(lv.title)}</h1>
      <p class="lede">${esc(upNext)} <span class="coach-inline" data-coach>${esc(homeLine(true, lv))}</span></p>
      <div class="prog plan">${planSegs(ps, 'hero-segs')}<span class="label">${ps.atCheck && !ps.extra ? `Level check next · ${PROGRESSION.checkPass}% unlocks Level ${Math.min(40, lv.n + 1)}` : `${sm.mastery}% mastery · level check at lesson ${ps.total}`}</span></div>`;
  } else {
    $('#today-level').innerHTML = `<p class="label">First step</p><h1 class="display">Find your level</h1><p class="lede">A few short pieces for both hands. They get harder or easier to match you. <span class="coach-inline" data-coach>${esc(homeLine(false))}</span></p>`;
  }
  $('#btn-start').innerHTML = `${icon('play', 18)} ${placed ? (next && next.kind === 'intro' ? `Start Level ${lv.n}` : 'Continue') : 'Start'}`;
  $('#btn-hear').classList.toggle('hidden', !placed || !next || next.kind === 'intro' || next.kind === 'keylesson');
  $('#btn-hear').innerHTML = `${icon('speaker', 18)} Hear it first`;
  // today: the goal as a ruled bar (accent once reached), the week as seven marks
  const left = Math.max(0, sm.dailyGoal - sm.todayXp);
  const prevToday = Math.min(SEEN.today, sm.todayXp);
  const pct = Math.min(100, (100 * sm.todayXp) / Math.max(1, sm.dailyGoal));
  $('#today-goal').innerHTML = `<header class="lv-head"><span class="label">Today</span><h3><b class="goal-n">${prevToday}</b><small> / ${sm.dailyGoal} XP</small></h3></header>
    <div class="goal-bar${left ? '' : ' done'}"><i style="transform:scaleX(${(Math.min(100, (100 * prevToday) / Math.max(1, sm.dailyGoal)) / 100).toFixed(3)})" data-to="${(pct / 100).toFixed(3)}"></i></div>
    <div class="goal-foot"><div class="week" aria-label="Last seven days">${weekHtml(sm)}</div><p class="fine">${left ? `${left} XP to go · about ${Math.max(1, Math.ceil(left / XP_PER_EXERCISE))} exercise${left > XP_PER_EXERCISE ? 's' : ''}` : 'Goal reached today.'}</p></div>`;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const b of $$('#today-goal .goal-bar > i')) b.style.transform = `scaleX(${b.dataset.to})`;
    }),
  );
  countUp($('#today-goal .goal-n'), prevToday, sm.todayXp, { ms: 900, delay: 320 });
  SEEN.xp = sm.xp;
  SEEN.today = sm.todayXp;
  homePreview(placed ? coach.level : 1);
  rise([$('#screen-home .pills'), $('#today-level'), $('#screen-home .hero-score'), $('#screen-home .hero-actions'), $('#today-goal')], { delay: 60, step: 60 });
  rise($$('#path-nodes .stage-sec'), { delay: 200, step: 50, max: 5, y: 8 });
}

screen('home', { enter: renderHome, leave: () => (closeNodePop(true), cancelAnimationFrame(homeRaf)) });

$('#btn-start').addEventListener('click', () => {
  sfx('tap');
  if (!coach.s.placed) app.startPlacementFlow();
  else app.withListening(() => app.runActivity(coach.nextActivity()));
});
$('#btn-hear').addEventListener('click', () => {
  sfx('tap');
  const next = coach.nextActivity();
  if (!next || next.kind === 'intro' || next.kind === 'keylesson') return app.withListening(() => app.runActivity(next));
  app.withListening(() => app.runActivity({ ...next, demoFirst: true }));
});
$('#pill-mic').addEventListener('click', () => {
  sfx('tap');
  S.pendingAfterSetup = () => show('home');
  app.openSetup();
});
$('#path-nodes').addEventListener('click', (e) => {
  const act = e.target.closest('[data-np]');
  if (act) {
    const n = popFor;
    sfx('tap');
    closeNodePop(true);
    if (act.dataset.np === 'place') return app.startPlacementFlow();
    if (act.dataset.np === 'start') return app.withListening(() => app.runActivity(coach.nextActivity()));
    if (act.dataset.np === 'practice' && n) return practiceLevel(n);
    return;
  }
  const b = e.target.closest('.node[data-level]');
  if (b) {
    sfx('tap');
    if (popFor === +b.dataset.level) closeNodePop();
    else openNodePop(b);
    return;
  }
  if (!e.target.closest('.node-pop')) closeNodePop();
});
// A tap anywhere else on Home closes the node card.
document.addEventListener('pointerdown', (e) => {
  if (popFor && S.screen === 'home' && !e.target.closest('.node-pop, .node')) closeNodePop();
});
document.addEventListener('keydown', (e) => {
  if (popFor && e.key === 'Escape') closeNodePop();
});

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (!go) return;
  const where = go.dataset.go;
  sfx('tap');
  if (where === 'free') app.startFreePlay();
  else if (where === 'placement') app.startPlacementFlow();
  else {
    app.stopPlay();
    show(where);
  }
});

function practiceLevel(n) {
  app.withListening(() => {
    if (n === coach.level && coach.s.placed) app.runActivity(coach.nextActivity());
    else {
      if (n > coach.level) toast(`Level ${n} is ahead of you. Practising it won't change your lesson level.`, 3500);
      app.runActivity({ kind: 'sight', level: n, mode: 'tempo', tempoFactor: coach.tempoFactor(n), free: true, label: `Practice: Level ${n}` });
    }
  });
}

// ---- level intro --------------------------------------------------------------------------
// The new level at a glance: a stage-coloured coin, the title and concept, a mini keyboard with
// the hand position and finger numbers (from a generated sample piece), and the coach's short line.
// Both hands are drawn in ink (labels tell them apart); the key each hand starts on is accent.
const HAND = { R: { name: 'Right hand', tag: 'RH', c: '#101110', soft: '#E9E8E2', ink: '#101110' }, L: { name: 'Left hand', tag: 'LH', c: '#101110', soft: '#E9E8E2', ink: '#101110' } };
const ACCENT = '#147A45';
const WHITE_PC = [0, 2, 4, 5, 7, 9, 11];
const wIndex = (m) => Math.floor(m / 12) * 7 + WHITE_PC.indexOf((isBlack(m) ? m - 1 : m) % 12) + (isBlack(m) ? 0.5 : 0);
const wMidi = (w) => Math.floor(w / 7) * 12 + WHITE_PC[((w % 7) + 7) % 7];

export function miniKeysSvg(piece) {
  const prep = piece && piece.prep;
  if (!prep || !prep.hands || !prep.hands.length || prep.anyKey) return '';
  const key = piece.key;
  const hands = prep.hands.map((h, hi) => {
    const inPos = [];
    for (let m = h.position.lo; m <= h.position.hi; m++) if (!key || key.inKey(m)) inPos.push(m);
    const five = inPos.slice(0, 5);
    const fingers = new Map(five.map((m, i) => [m, h.hand === 'L' ? 5 - i : i + 1]));
    // reaches outside the five-finger position (e.g. level 8: left pinky down to F sharp)
    const ext = (prep.extensions || []).filter((e) => e.hand === h.hand && !five.includes(e.midi));
    const all = [...five, ...(h.anchor ? [h.anchor.midi] : []), ...ext.map((e) => e.midi)];
    return { hand: h.hand === 'L' ? 'L' : 'R', five, fingers, ext, anchor: h.anchor ? h.anchor.midi : null, lo: Math.min(...all), hi: Math.max(...all), order: hi };
  });
  // One keyboard strip per hand, merged when they are close; a "…" gap when they are far apart.
  const single = hands.length === 1;
  const pad = single ? 3 : 2;
  const mc = wIndex(60);
  const segs = hands
    .map((h) => {
      const s = { a: Math.floor(wIndex(h.lo)) - pad, b: Math.ceil(wIndex(h.hi)) + pad };
      // Show middle C for orientation when it is just outside the strip.
      if (mc < s.a && s.a - mc <= 4) s.a = mc - 1;
      if (mc > s.b && mc - s.b <= 4) s.b = mc + 1;
      return s;
    })
    .sort((x, y) => x.a - y.a)
    .reduce((out, s) => {
      const last = out[out.length - 1];
      if (last && s.a - last.b <= 4) last.b = Math.max(last.b, s.b);
      else out.push({ ...s });
      return out;
    }, []);
  const WK = 36,
    KH = 124,
    BK = 22,
    BH = 78,
    GAP_W = 40,
    TOPY = 40;
  const xs = new Map(); // white index -> x
  let x = 0;
  segs.forEach((s, i) => {
    if (i) x += GAP_W;
    for (let w = s.a; w <= s.b; w++, x += WK) xs.set(w, x);
  });
  const width = x;
  const owner = new Map();
  for (const h of hands) for (const m of [...h.five, ...h.ext.map((e) => e.midi)]) owner.set(m, h);
  let whites = '',
    blacks = '',
    labels = '',
    discs = '',
    brackets = '',
    gaps = '';
  let k = 0;
  segs.forEach((s, i) => {
    // the key bed (its lower edge is the 3D depth of the keyboard)
    gaps += `<rect x="${xs.get(s.a)}" y="${TOPY}" width="${(s.b - s.a + 1) * WK}" height="${KH}" fill="#FCFBF8" stroke="#101110" stroke-width="1.5"/>`;
    if (i) {
      const gx = xs.get(s.a) - GAP_W / 2;
      gaps += `<g fill="#101110">${[-10, 0, 10].map((d) => `<circle cx="${gx + d}" cy="${TOPY + KH / 2}" r="2"/>`).join('')}</g>`;
    }
    for (let w = s.a; w <= s.b; w++) {
      const m = wMidi(w);
      const wx = xs.get(w);
      const h = owner.get(m);
      whites += `<rect x="${wx}" y="${TOPY}" width="${WK}" height="${KH}" fill="${h ? HAND[h.hand].soft : '#FCFBF8'}" stroke="#101110" stroke-width="1"/>`;
      const letter = 'CDEFGAB'[WHITE_PC.indexOf(m % 12)];
      labels += `<text x="${wx + WK / 2}" y="${TOPY + KH + 22}" text-anchor="middle" font-size="15" font-weight="${h ? 800 : 500}" fill="${h ? '#101110' : '#6A6B65'}">${letter}</text>`;
      if (m === 60) labels += `<text x="${wx + WK / 2}" y="${TOPY + KH + 40}" text-anchor="middle" font-size="11" font-family="IBM Plex Mono, monospace" fill="#4A4B46" letter-spacing=".06em">MIDDLE C</text>`;
      // the black key to the right of this white key
      const bm = m + 1;
      if (isBlack(bm) && w < s.b) {
        const bh = owner.get(bm);
        blacks += `<rect x="${wx + WK - BK / 2}" y="${TOPY}" width="${BK}" height="${BH}" fill="#101110"${bh ? ' stroke="#FCFBF8" stroke-width="2" stroke-dasharray="0"' : ''}/>`;
      }
    }
  });
  const kx = (m) => (isBlack(m) ? xs.get(wIndex(m) - 0.5) + WK : xs.get(wIndex(m)) + WK / 2);
  for (const h of [...hands].sort((a, b) => a.order - b.order)) {
    const H = HAND[h.hand];
    const lo = Math.min(...h.five),
      hi = Math.max(...h.five);
    if (xs.get(Math.floor(wIndex(lo))) == null || xs.get(Math.floor(wIndex(hi))) == null) continue;
    const x0 = kx(lo) - 14,
      x1 = kx(hi) + 14;
    const mid = (x0 + x1) / 2;
    const tw = H.name.length * 8.4 + 16;
    brackets += `<g class="mk-hand" style="--k:${k}"><path d="M${x0} ${TOPY - 6} v-8 h${x1 - x0} v8" fill="none" stroke="#101110" stroke-width="1.5"/>
      <rect x="${mid - tw / 2}" y="${TOPY - 32}" width="${tw}" height="20" fill="#F6F5F1"/><text x="${mid}" y="${TOPY - 17.5}" text-anchor="middle" font-size="12" font-family="IBM Plex Mono, monospace" letter-spacing=".06em" fill="#101110">${H.name.toUpperCase()}</text></g>`;
    for (const m of h.five.slice().sort((a, b) => (h.hand === 'L' ? b - a : a - b))) {
      const f = h.fingers.get(m);
      const blk = isBlack(m);
      const cx = kx(m),
        cy = blk ? TOPY + BH - 18 : TOPY + KH - 24;
      const r = blk ? 10 : 13;
      const anchor = m === h.anchor;
      const fill = anchor ? ACCENT : blk ? '#FCFBF8' : '#FCFBF8';
      const ink = anchor ? '#F6F5F1' : '#101110';
      discs += `<g class="mk-f" style="--k:${k++}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${anchor ? ACCENT : '#101110'}" stroke-width="1.5"/><text x="${cx}" y="${cy + (blk ? 4.5 : 5.5)}" text-anchor="middle" font-size="${blk ? 13 : 16}" font-weight="800" fill="${ink}">${f}</text></g>`;
    }
    // a reach: outlined disc with the finger that stretches to it, and a small "reach" tag
    for (const e of h.ext) {
      if (xs.get(Math.floor(wIndex(e.midi))) == null) continue;
      const blk = isBlack(e.midi);
      const cx = kx(e.midi),
        cy = blk ? TOPY + BH - 18 : TOPY + KH - 24;
      const r = blk ? 10 : 13;
      discs += `<g class="mk-f" style="--k:${k++}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="#FCFBF8" stroke="#101110" stroke-width="1.5" stroke-dasharray="3 2"/><text x="${cx}" y="${cy + (blk ? 4.5 : 5.5)}" text-anchor="middle" font-size="${blk ? 13 : 16}" font-weight="800" fill="#101110">${e.finger || ''}</text>
        <text x="${cx}" y="${cy - r - 8}" text-anchor="middle" font-size="10" font-family="IBM Plex Mono, monospace" letter-spacing=".06em" fill="#101110">REACH</text></g>`;
    }
  }
  const height = TOPY + KH + 46;
  const text = prep.text || '';
  return `<svg viewBox="-4 0 ${width + 8} ${height}" role="img" aria-label="${esc(text)}" font-family="Archivo, system-ui, sans-serif">
    ${gaps}${whites}${blacks}${brackets}${discs}${labels}</svg>`;
}

function introPiece(level) {
  try {
    return generate(level, { kind: 'sight', seed: level * 7 + 1 });
  } catch (err) {
    console.warn(err);
    return null;
  }
}

export function showIntro(level) {
  const lv = levelInfo(level);
  const si = stageOf(lv.n);
  const scr = $('#screen-intro');
  scr.setAttribute('style', STAGE_VARS[si]);
  $('#intro-stage').textContent = `Stage ${si + 1} · ${lv.stage}`;
  $('#intro-coin').innerHTML = `<span>${pad2(lv.n)}</span>`;
  $('#intro-eyebrow').textContent = `New level · ${lv.n} of ${LEVELS.length}`;
  $('#intro-title').textContent = lv.title;
  $('#intro-concept').textContent = lv.concept || '';
  $('#intro-tips').innerHTML = (lv.tips || []).slice(0, 2).map((t) => `<li>${esc(t)}</li>`).join('');
  // A sample piece at this level shows where the hands go.
  const piece = introPiece(lv.n);
  const keys = miniKeysSvg(piece);
  $('#intro-skill').classList.toggle('hidden', !keys);
  $('#intro-keys').innerHTML = keys;
  const fixed = piece && piece.prep && piece.prep.hands.some((h) => h.fixed);
  $('#intro-skill-title').textContent = fixed ? 'Where your hands go' : 'Hands for a piece like this';
  $('#intro-skill-sub').textContent = lv.hands === 'R' ? 'Right hand only' : lv.hands === 'L' ? 'Left hand only' : 'Both hands';
  $('#intro-hands').innerHTML = keys ? `Numbers are fingers: <b>1</b> is the thumb, <b>5</b> the little finger.${piece.prep.hands.length > 1 ? ' Each hand starts on the green key.' : ' Start on the green key.'}` : '';
  const facts = [];
  if (piece) facts.push([icon('note', 18), piece.key.name], [icon('levels', 18), `${piece.tsName} time`]);
  if (lv.bpm) facts.push([icon('metronome', 18), `${lv.bpm[0]}–${lv.bpm[1]} bpm`]);
  const ps = coach.s.placed && level === coach.level ? coach.planStatus(level) : null;
  if (ps) facts.push([icon('levels', 18), `${ps.total} lessons · level check last`]);
  $('#intro-facts').innerHTML = facts.map(([, t]) => `<span class="fact-chip label">${esc(t)}</span>`).join('');
  const start = (demoFirst) => {
    // (no tap sound: entering the lesson plays the whoosh)
    coach.markIntroSeen(level);
    const act = coach.nextActivity();
    app.runActivity(demoFirst && act && act.kind !== 'intro' && act.kind !== 'keylesson' ? { ...act, demoFirst: true } : act);
  };
  $('#btn-intro-go').onclick = () => start(false);
  $('#btn-intro-hear').onclick = () => start(true);
  $('#btn-intro-go').innerHTML = `${icon('play', 18)} Let's play`;
  $('#btn-intro-hear').innerHTML = `${icon('speaker', 18)} Hear it first`;
  show('intro');
  // Entrance: the coin stamps in (CSS), then the words and the keyboard rise in reading order.
  rise([$('#intro-stage'), ...$$('#intro-facts .fact-chip')], { delay: 60, step: 40, y: 8 });
  rise([$('.intro-titles'), $('#intro-concept'), ...$$('#intro-tips li')], { delay: 160, step: 60 });
  rise([$('#intro-skill'), $('.intro-actions')], { delay: 260, step: 70 });
  // The coach says the short line; the bubble shows exactly what is spoken.
  const line = lv.say || lv.concept;
  showLine(line, { pop: false });
  popIn($('#intro-line'), { delay: 520, dur: 320, from: 0.85 });
  say(line, { silent: true });
}
app.showIntro = showIntro;

// ---- level map ----------------------------------------------------------------------------
screen('map', {
  enter() {
    updateRails();
    $('#map-list').innerHTML = STAGES.map((st, si) => {
      const items = LEVELS.filter((l) => l.n >= st.from && l.n <= st.to)
        .map((l) => {
          const placed = coach.s.placed;
          const cls = placed && l.n === coach.level ? 'current' : !placed || l.n > coach.level ? 'locked' : 'done';
          const ps = cls === 'current' ? coach.planStatus() : null;
          const m = cls === 'done' ? 100 : ps ? Math.round((100 * (ps.lesson - 1)) / Math.max(1, ps.total - 1)) : 0;
          const tag = cls === 'done' ? ' · done' : ps ? ` · lesson ${ps.lesson} of ${ps.total}` : '';
          const k = cls === 'done' ? levelStars(l.n) : 0;
          const ic = cls === 'done' ? (k ? starMarks(k) : icon('check', 16)) : cls === 'current' ? '<span class="now">Now</span>' : icon('lock', 14);
          return `<button class="lvl ${cls}" data-level="${l.n}"><span class="lvl-ic">${ic}</span><span class="n label">Level ${pad2(l.n)}${esc(tag)}</span><b>${esc(l.title)}</b><div class="bar"><i style="width:${m}%"></i></div></button>`;
        })
        .join('');
      return `<div class="map-stage"><header class="lv-head"><span class="label">Stage ${si + 1} · Levels ${st.from}–${st.to}</span><h3>${esc(st.name)}</h3></header><div class="map-grid">${items}</div></div>`;
    }).join('');
    // Open at the stage you're in, then let the cards rise in from there.
    const scroller = $('#screen-map .scroller');
    const curEl = $('#map-list .lvl.current');
    scroller.scrollTop = 0;
    if (curEl) {
      const stageEl = curEl.closest('.map-stage');
      if (stageEl && stageEl.offsetTop > 200) scroller.scrollTop = stageEl.offsetTop - 110;
    }
    rise($$('#map-list .map-stage'), { delay: 60, step: 60, max: 4 });
  },
});
$('#map-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-level]');
  if (!b) return;
  sfx('tap');
  practiceLevel(+b.dataset.level);
});

// ---- practice -----------------------------------------------------------------------------
const PR = { kind: 'sight', mode: 'tempo' };
// Each drill drawn as a scrap of notation, in ink.
const KIND_IC = {
  sight: '<g stroke="currentColor" stroke-width="1" fill="none"><path d="M2 8h28M2 12h28M2 16h28M2 20h28M2 24h28"/></g><g fill="currentColor"><ellipse cx="8" cy="20" rx="2.6" ry="1.9" transform="rotate(-20 8 20)"/><ellipse cx="16" cy="14" rx="2.6" ry="1.9" transform="rotate(-20 16 14)"/><ellipse cx="24" cy="18" rx="2.6" ry="1.9" transform="rotate(-20 24 18)"/><rect x="10.1" y="8" width="1.2" height="12"/><rect x="18.1" y="2" width="1.2" height="12"/><rect x="26.1" y="6" width="1.2" height="12"/></g>',
  rhythm: '<g fill="currentColor"><ellipse cx="7" cy="25" rx="3" ry="2.2" transform="rotate(-20 7 25)"/><ellipse cx="19" cy="25" rx="3" ry="2.2" transform="rotate(-20 19 25)"/><rect x="9.4" y="7" width="1.3" height="18"/><rect x="21.4" y="7" width="1.3" height="18"/><rect x="9.4" y="7" width="13.3" height="3"/></g><path d="M2 28h28" stroke="currentColor" stroke-width="1"/>',
  scale: '<path d="M2 26h28" stroke="currentColor" stroke-width="1"/><g fill="currentColor"><ellipse cx="6" cy="23" rx="2.6" ry="1.9" transform="rotate(-20 6 23)"/><ellipse cx="12.5" cy="18" rx="2.6" ry="1.9" transform="rotate(-20 12.5 18)"/><ellipse cx="19" cy="13" rx="2.6" ry="1.9" transform="rotate(-20 19 13)"/><ellipse cx="25.5" cy="8" rx="2.6" ry="1.9" transform="rotate(-20 25.5 8)"/></g>',
  arpeggio: '<path d="M6 24 L13 12 L20 19 L27 6" fill="none" stroke="currentColor" stroke-width="1"/><g fill="currentColor"><circle cx="6" cy="24" r="2.6"/><circle cx="13" cy="12" r="2.6"/><circle cx="20" cy="19" r="2.6"/><circle cx="27" cy="6" r="2.6"/></g>',
  chords: '<g fill="currentColor"><ellipse cx="13" cy="24" rx="3" ry="2.2" transform="rotate(-20 13 24)"/><ellipse cx="13" cy="18" rx="3" ry="2.2" transform="rotate(-20 13 18)"/><ellipse cx="13" cy="12" rx="3" ry="2.2" transform="rotate(-20 13 12)"/><rect x="15.4" y="3" width="1.3" height="21"/></g>',
  notes: '<g fill="currentColor"><ellipse cx="9" cy="23" rx="3" ry="2.2" transform="rotate(-20 9 23)"/><rect x="11.4" y="6" width="1.3" height="17"/></g><text x="24" y="27" text-anchor="middle" font-family="Archivo, sans-serif" font-weight="800" font-size="13" fill="currentColor">A</text>',
};
const KINDS = [
  ['sight', 'Sight-reading', 'Fresh music at your level'],
  ['rhythm', 'Rhythm', 'Timing drills on any key'],
  ['scale', 'Scales', 'Smooth fingers, up and down'],
  ['arpeggio', 'Arpeggios', 'Broken chords across the keys'],
  ['chords', 'Chords', 'Several notes together'],
  ['notes', 'Note reading', 'Name each note, no rush'],
];
$('#pr-kind').innerHTML = KINDS.map(
  ([v, name, desc]) =>
    `<button class="kind${v === PR.kind ? ' on' : ''}" data-v="${v}" role="radio" aria-checked="${v === PR.kind}"><span class="k-ic"><svg viewBox="0 0 32 32" width="40" height="40" aria-hidden="true">${KIND_IC[v]}</svg></span><b>${name}</b><small>${desc}</small><span class="k-check">${icon('check', 16)}</span></button>`,
).join('');

screen('practice', {
  enter() {
    updateRails();
    const lvl = $('#pr-level');
    if (!lvl._init) {
      lvl.value = coach.level;
      $('#pr-tempo').value = Math.round(coach.tempoFactor() * 100);
      lvl._init = true;
    }
    updatePracticeLabels();
    fillRange(lvl);
    fillRange($('#pr-tempo'));
    renderKeyGrid();
    rise([...$$('#pr-kind .kind'), $('#screen-practice .pr-card'), $('#screen-practice .pr-keys')], { delay: 60, step: 40 });
  },
});
// Keys: pick any key for its lesson (signature, scale fingering up and down, chords).
function renderKeyGrid() {
  const pick = (spec, cls) => {
    const key = new Key(spec.f, spec.m);
    const sig = signature(key);
    const tonic = key.name.split(' ')[0];
    const taught = coach.keyTaught(spec);
    return `<button class="key-pick ${cls}" data-f="${spec.f}" data-m="${spec.m}" aria-label="${esc(key.name)}${taught ? ', learned' : ''}"><span>${esc(tonic)}${cls === 'minor' ? 'm' : ''}</span><small>${sig.count ? `${sig.count}${sig.kind === 'sharp' ? '♯' : '♭'}` : 'no ♯ ♭'}</small>${taught ? '<span class="kp-check" aria-hidden="true">✓</span>' : ''}</button>`;
  };
  const ks = allKeys();
  $('#pr-keys').innerHTML = `<h3>Major</h3>${ks.map((k) => pick(k.major, 'major')).join('')}<h3>Minor</h3>${ks.map((k) => pick(k.minor, 'minor')).join('')}`;
}
$('#pr-keys').addEventListener('click', (e) => {
  const b = e.target.closest('.key-pick');
  if (!b) return;
  sfx('tap');
  app.showKeyLesson({ key: { f: +b.dataset.f, m: b.dataset.m }, level: coach.level, library: true });
});
function updatePracticeLabels() {
  const n = +$('#pr-level').value;
  const lv = levelInfo(n);
  $('#pr-level-name').innerHTML = `<span class="pr-lv">${pad2(n)}</span> ${esc(lv.title)}`;
  const tf = +$('#pr-tempo').value / 100;
  $('#pr-tempo-val').textContent = `≈ ${Math.round(lv.bpm[0] + (lv.bpm[1] - lv.bpm[0]) * tf)} bpm`;
}
function setMode(v, locked = false) {
  const seg = $('#pr-mode');
  seg.dataset.i = v === 'wait' ? '1' : '0';
  seg.classList.toggle('locked', locked);
  $('#pr-mode-hint').textContent = locked ? 'Note reading always waits for you.' : '';
  for (const x of seg.querySelectorAll('button')) {
    const on = x.dataset.v === v;
    x.classList.toggle('on', on);
    x.setAttribute('aria-checked', String(on));
  }
}
$('#pr-kind').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b || b.classList.contains('on')) return;
  sfx('select');
  for (const x of $$('#pr-kind .kind')) {
    const on = x === b;
    x.classList.toggle('on', on);
    x.classList.toggle('just-on', on);
    x.setAttribute('aria-checked', String(on));
  }
  setTimeout(() => b.classList.remove('just-on'), 300);
  PR.kind = b.dataset.v;
  // Note reading always waits for you.
  setMode(PR.kind === 'notes' ? 'wait' : PR.mode, PR.kind === 'notes');
});
$('#pr-mode').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b || PR.kind === 'notes') return;
  sfx('toggle', { on: b.dataset.v === 'wait' });
  PR.mode = b.dataset.v;
  setMode(PR.mode);
});
$('#pr-level').addEventListener('input', updatePracticeLabels);
$('#pr-tempo').addEventListener('input', updatePracticeLabels);
$('#btn-pr-go').addEventListener('click', () => {
  const level = +$('#pr-level').value;
  sfx('tap');
  app.withListening(() =>
    app.runActivity({ kind: PR.kind, level, mode: PR.kind === 'notes' ? 'wait' : PR.mode, tempoFactor: +$('#pr-tempo').value / 100, free: true, label: `Practice: ${PR.kind === 'sight' ? 'sight-reading' : PR.kind}` }),
  );
});
$('#btn-pr-go').innerHTML = `${icon('play', 18)} Start practice`;

// ---- progress -----------------------------------------------------------------------------
function fmtTime(sec) {
  const h = Math.floor(sec / 3600),
    m = Math.round((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
screen('progress', {
  enter() {
    updateRails();
    const sm = coach.summary();
    const cents = audio.tuningCents;
    // [label, value, detail, number to count up to (optional), formatter]
    const pct = (v) => `${v}%`;
    const cards = [
      ['Level', `${sm.level}`, sm.info.title, sm.level],
      sm.plan ? ['Lesson', `${sm.plan.lesson} of ${sm.plan.total}`, `level ${sm.level} · ${sm.mastery}% mastery`] : ['Mastery', `${sm.mastery}%`, `of level ${sm.level}`, sm.mastery, pct],
      ['Stage', sm.info.stage, `${Math.round((100 * (sm.level - 1)) / 39)}% of the way`],
      ['Avg. score', sm.avg ? `${sm.avg}%` : '–', 'last 20 exercises', sm.avg || null, pct],
      ['Practice time', fmtTime(sm.stats.seconds), 'total'],
      ['Total XP', `${sm.xp.toLocaleString()}`, `${sm.todayXp} today`, sm.xp, (v) => v.toLocaleString()],
      ['Notes played', `${sm.stats.notes.toLocaleString()}`, 'correctly', sm.stats.notes, (v) => v.toLocaleString()],
      ['Streak', `${sm.streak} day${sm.streak === 1 ? '' : 's'}`, audio.micOn && cents != null ? `piano tuning ${cents >= 0 ? '+' : ''}${Math.round(cents)}¢` : 'practise daily!'],
    ];
    $('#stats-grid').innerHTML = cards.map(([k, v, s], i) => `<div class="stat-tile" style="--i:${i}"><div class="hd label">${k}</div><b>${esc(v)}</b><small>${esc(s)}</small></div>`).join('');
    // Numbers count up as their tiles land.
    $$('#stats-grid .stat-tile b').forEach((b, i) => {
      const [, , , to, fmt] = cards[i];
      if (typeof to === 'number' && to > 0) countUp(b, 0, to, { ms: 700, delay: 160 + i * 45, fmt: fmt || String });
    });
    const hist = sm.history.filter((h) => !h.placement).slice(-60);
    $('#history-empty').classList.toggle('hidden', hist.length > 0);
    $('#history-chart').classList.toggle('hidden', !hist.length);
    rise([$('#screen-progress .chart-card')], { delay: 300 });
    if (!hist.length) $('#history-empty').innerHTML = `<p class="bubble">Your scores will appear here after your first lesson.</p>`;
    else requestAnimationFrame(() => growHistory(hist));
  },
});

// The bars grow from the baseline, left to right (canvas; ~0.7 s, then it stops).
let chartRaf = 0;
function growHistory(hist) {
  cancelAnimationFrame(chartRaf);
  if (reducedMotion()) return drawHistory(hist, 1);
  const t0 = performance.now() + 250;
  const step = () => {
    const k = Math.max(0, Math.min(1, (performance.now() - t0) / 700));
    drawHistory(hist, k);
    if (k < 1 && S.screen === 'progress') chartRaf = requestAnimationFrame(step);
  };
  step();
}

function drawHistory(hist, grow = 1) {
  const c = $('#history-chart');
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth,
    h = c.clientHeight;
  if (!w || !h) return;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const padL = 44,
    padB = 10,
    padT = 10;
  const ph = h - padB - padT;
  ctx.font = '500 12px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = '#6A6B65';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const v of [0, 50, 100]) {
    const y = Math.round(padT + ph * (1 - v / 100)) + 0.5;
    ctx.fillText(`${v}`, padL - 10, y);
    ctx.fillStyle = v ? 'rgba(16,17,16,0.16)' : '#101110';
    ctx.fillRect(padL, y - 0.5, w - padL, 1);
    ctx.fillStyle = '#6A6B65';
  }
  const slot = (w - padL - 4) / Math.max(hist.length, 12);
  const bw = Math.min(14, slot - 6);
  hist.forEach((e, i) => {
    // each bar starts a little after the one before it, and eases out
    const local = Math.max(0, Math.min(1, grow * 1.6 - (i / Math.max(1, hist.length)) * 0.6));
    const g = 1 - Math.pow(1 - local, 3);
    if (g <= 0) return;
    const x = Math.round(padL + 6 + i * slot);
    const bh = Math.max(3, (ph * e.score) / 100) * g;
    // the newest take is "now": accent; the rest ink
    ctx.fillStyle = i === hist.length - 1 ? '#147A45' : '#101110';
    ctx.fillRect(x, padT + ph - bh, bw, bh);
  });
}

// ---- settings -----------------------------------------------------------------------------
async function fillVoices() {
  const v = getVoice() || (await voiceReady);
  const row = $('#voice-pick-row');
  const sel = $('#set-voice');
  const list = v && v.supported && typeof v.list === 'function' ? v.list() : [];
  row.classList.toggle('hidden', !list.length);
  if (!list.length) return;
  const cur = v.current ? v.current.uri : '';
  sel.innerHTML = `<option value="">Automatic</option>${list.slice(0, 30).map((o) => `<option value="${esc(o.uri)}"${o.uri === cur ? ' selected' : ''}>${esc(o.name)} (${esc(o.lang)})</option>`).join('')}`;
}
screen('settings', {
  enter() {
    updateRails();
    for (const el of $$('#screen-settings [data-set]')) {
      const k = el.dataset.set;
      let v = coach.settings[k];
      if (k === 'voice') {
        const vo = getVoice();
        v = vo ? vo.enabled && v !== false : v;
      }
      if (k === 'showFalling' && (v === true || v == null)) v = 'auto';
      if (el.type === 'checkbox') el.checked = v !== false && !!v;
      else el.value = String(v);
      fillRange(el);
    }
    updateSettingLabels();
    fillVoices();
    $('#set-info').textContent = `Input: ${audio.micOn ? 'microphone' : 'not started'}${audio.midiOn ? ' + MIDI' : ''} · sample rate ${audio.ctx ? audio.ctx.sampleRate : '–'} Hz`;
    rise($$('#screen-settings .settings > .card'), { delay: 60, step: 70 });
  },
});
voiceReady.then((v) => v && typeof v.onVoicesChanged === 'function' && v.onVoicesChanged(() => S.screen === 'settings' && fillVoices()));
function updateSettingLabels() {
  $('#set-sens-val').textContent = `${(+coach.settings.sensitivity).toFixed(1)}×`;
  $('#set-lat-val').textContent = `${coach.settings.latencyMs} ms`;
  $('#set-look-val').textContent = `${coach.settings.lookaheadSec} s`;
}
$('#screen-settings').addEventListener('input', (e) => {
  if (e.target.id === 'set-voice') {
    const v = getVoice();
    if (v) v.setVoice(e.target.value || null);
    say('Hi! This is my voice now.');
    return;
  }
  const k = e.target.dataset.set;
  if (!k) return;
  let v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (e.target.type === 'range' || k === 'dailyGoal') v = +v;
  if (k === 'showNames') v = v === 'auto' ? 'auto' : v === 'true';
  if (k === 'showFalling') v = v === 'false' ? false : v;
  coach.setSetting(k, v);
  if (e.target.type === 'checkbox') sfx('toggle', { on: !!v });
  if (k === 'sensitivity') audio.setSensitivity(v);
  if (k === 'noisyRoom' && typeof audio.setNoisyRoom === 'function') audio.setNoisyRoom(v);
  if (k === 'voice') {
    const vo = getVoice();
    if (vo && typeof vo.setEnabled === 'function') vo.setEnabled(!!v);
    if (v) say('Voice coach on.');
  }
  updateSettingLabels();
});
$('#btn-recal').addEventListener('click', () => {
  coach.s.micChecked = false;
  coach.save();
  S.pendingAfterSetup = () => show('settings');
  app.openSetup();
});
$('#btn-reset').addEventListener('click', () => {
  if (confirm('Reset all progress and start over with a new placement test?')) {
    coach.reset();
    toast('Progress reset.');
    show('home');
  }
});
