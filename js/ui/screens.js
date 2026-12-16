// Level intro, lesson map, practice, progress and settings.
import { $, $$, S, app, audio, coach, esc, screen, show, say, showLine, sfx, toast, unlockVoice, getVoice, voiceReady, rise, popIn, countUp, fillRange } from './core.js';
import { icon, pip } from './brand.js';
import { levelInfo, LEVELS, STAGES } from '../music/curriculum.js';
import { generate } from '../music/generator.js';
import { isBlack, Key } from '../music/theory.js';
import { allKeys, signature } from '../music/keylesson.js';
import { STAGE_VARS, stageOf, levelStars, updateRails, practiceLevel } from './home.js';
export { STAGE_VARS, stageOf };
// Touch pointerdown can precede user activation in Safari. Wake on a completed
// tap, and allow a later gesture to recover from Siri or another interruption.
function wakeAudio() {
  if (audio.ctx?.state === 'running') return;
  unlockVoice();
  audio.ensureContext().catch(() => {});
}
for (const type of ['touchend', 'click', 'keydown']) document.addEventListener(type, wakeAudio, { capture: true, passive: true });

// ---- level intro --------------------------------------------------------------------------
// The new level at a glance: a stage-coloured coin, the title and concept, a mini keyboard with
// the hand position and finger numbers (from a generated sample piece), and Pip's short line.
const HAND = { R: { name: 'Right hand', tag: 'RH', c: '#6F4BF2', soft: '#E9E2FF', ink: '#4A2FC2' }, L: { name: 'Left hand', tag: 'LH', c: '#14B8A6', soft: '#D3F4EF', ink: '#0B7568' } };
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
    gaps += `<rect x="${xs.get(s.a) - 2}" y="${TOPY + 4}" width="${(s.b - s.a + 1) * WK + 4}" height="${KH}" rx="8" fill="#D6D2EC"/>`;
    if (i) {
      const gx = xs.get(s.a) - GAP_W / 2;
      gaps += `<g fill="#C9BBA3">${[-10, 0, 10].map((d) => `<circle cx="${gx + d}" cy="${TOPY + KH / 2}" r="3.2"/>`).join('')}</g>`;
    }
    for (let w = s.a; w <= s.b; w++) {
      const m = wMidi(w);
      const wx = xs.get(w);
      const h = owner.get(m);
      whites += `<rect x="${wx + 1}" y="${TOPY}" width="${WK - 2}" height="${KH}" rx="6" fill="${h ? HAND[h.hand].soft : '#fff'}" stroke="#D6D2EC" stroke-width="1.5"/>`;
      const letter = 'CDEFGAB'[WHITE_PC.indexOf(m % 12)];
      labels += `<text x="${wx + WK / 2}" y="${TOPY + KH + 22}" text-anchor="middle" font-size="15" font-weight="${h ? 900 : 700}" fill="${h ? HAND[h.hand].ink : '#A79D8A'}">${letter}</text>`;
      if (m === 60) labels += `<text x="${wx + WK / 2}" y="${TOPY + KH + 40}" text-anchor="middle" font-size="12" font-weight="800" fill="#736A8A">middle C</text>`;
      // the black key to the right of this white key
      const bm = m + 1;
      if (isBlack(bm) && w < s.b) {
        const bh = owner.get(bm);
        blacks += `<rect x="${wx + WK - BK / 2}" y="${TOPY - 1}" width="${BK}" height="${BH}" rx="4" fill="${bh ? HAND[bh.hand].c : '#2E2B5F'}"/>`;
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
    const tw = H.name.length * 8.4 + 22;
    brackets += `<g class="mk-hand" style="--k:${k}"><path d="M${x0} ${TOPY - 6} v-8 h${x1 - x0} v8" fill="none" stroke="${H.c}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="${mid - tw / 2}" y="${TOPY - 34}" width="${tw}" height="24" rx="12" fill="${H.c}"/><text x="${mid}" y="${TOPY - 17}" text-anchor="middle" font-size="14" font-weight="900" fill="#fff">${H.name}</text></g>`;
    for (const m of h.five.slice().sort((a, b) => (h.hand === 'L' ? b - a : a - b))) {
      const f = h.fingers.get(m);
      const blk = isBlack(m);
      const cx = kx(m),
        cy = blk ? TOPY + BH - 18 : TOPY + KH - 24;
      const r = blk ? 10 : 13;
      const anchor = m === h.anchor;
      discs += `<g class="mk-f" style="--k:${k++}">${anchor ? `<circle cx="${cx}" cy="${cy}" r="${r + 5}" fill="none" stroke="${H.c}" stroke-width="2.5" stroke-dasharray="4 3"/>` : ''}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${blk ? '#fff' : H.c}"/><text x="${cx}" y="${cy + (blk ? 4.5 : 5.5)}" text-anchor="middle" font-size="${blk ? 13 : 16}" font-weight="900" fill="${blk ? H.c : '#fff'}">${f}</text></g>`;
    }
    // a reach: outlined disc with the finger that stretches to it, and a small "reach" tag
    for (const e of h.ext) {
      if (xs.get(Math.floor(wIndex(e.midi))) == null) continue;
      const blk = isBlack(e.midi);
      const cx = kx(e.midi),
        cy = blk ? TOPY + BH - 18 : TOPY + KH - 24;
      const r = blk ? 10 : 13;
      discs += `<g class="mk-f" style="--k:${k++}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="#fff" stroke="${H.c}" stroke-width="3"/><text x="${cx}" y="${cy + (blk ? 4.5 : 5.5)}" text-anchor="middle" font-size="${blk ? 13 : 16}" font-weight="900" fill="${H.c}">${e.finger || ''}</text>
        <rect x="${cx - 22}" y="${cy - r - 26}" width="44" height="18" rx="9" fill="${H.c}"/><text x="${cx}" y="${cy - r - 13}" text-anchor="middle" font-size="11" font-weight="900" fill="#fff">reach</text></g>`;
    }
  }
  const height = TOPY + KH + 46;
  const text = prep.text || '';
  return `<svg viewBox="-4 0 ${width + 8} ${height}" role="img" aria-label="${esc(text)}" font-family="Nunito, system-ui, sans-serif">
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
  $('#intro-coin').innerHTML = `<span>${lv.n}</span>`;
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
  $('#intro-hands').innerHTML = keys ? `Numbers are fingers: <b>1</b> is the thumb, <b>5</b> the little finger.${piece.prep.hands.length > 1 ? ' The dashed ring is where each hand starts.' : ' Start on the dashed ring.'}` : '';
  const facts = [];
  if (piece) facts.push([icon('note', 18), piece.key.name], [icon('levels', 18), `${piece.tsName} time`]);
  if (lv.bpm) facts.push([icon('metronome', 18), `${lv.bpm[0]}–${lv.bpm[1]} bpm`]);
  const ps = coach.s.placed && level === coach.level ? coach.planStatus(level) : null;
  if (ps) facts.push([icon('levels', 18), `${ps.total} lessons · level check last`]);
  $('#intro-facts').innerHTML = facts.map(([ic, t]) => `<span class="fact-chip">${ic}${esc(t)}</span>`).join('');
  const start = (demoFirst) => {
    // (no tap sound: entering the lesson plays the whoosh)
    coach.markIntroSeen(level);
    const act = coach.nextActivity();
    app.runActivity(demoFirst && act && act.kind !== 'intro' && act.kind !== 'keylesson' ? { ...act, demoFirst: true } : act);
  };
  $('#btn-intro-go').onclick = () => start(false);
  // Key lessons offer their own step-by-step demo.
  $('#btn-intro-hear').classList.toggle('hidden', !!coach.pendingKey(level));
  $('#btn-intro-hear').onclick = () => start(true);
  $('#btn-intro-go').innerHTML = `${icon('play', 24)} Let's play`;
  $('#btn-intro-hear').innerHTML = `${icon('speaker', 22)} Hear it first`;
  show('intro');
  // Entrance: the coin stamps in (CSS), then the words and the keyboard rise in reading order.
  rise([$('#intro-stage'), ...$$('#intro-facts .fact-chip')], { delay: 60, step: 40, y: 8 });
  rise([$('.intro-titles'), $('#intro-concept'), ...$$('#intro-tips li')], { delay: 160, step: 60 });
  rise([$('#intro-skill'), $('.intro-coach .pip-slot'), $('.intro-actions')], { delay: 260, step: 70 });
  // Pip says the short line; the bubble shows exactly what is spoken.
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
          const ic = cls === 'done' ? (k ? [0, 1, 2].map((j) => icon(j < k ? 'star' : 'starOff', 16)).join('') : icon('check', 18)) : cls === 'current' ? icon('play', 18) : icon('lock', 16);
          return `<button class="lvl ${cls}" data-level="${l.n}"><span class="lvl-ic">${ic}</span><span class="n">LEVEL ${l.n}${tag.toUpperCase()}</span><b>${esc(l.title)}</b><div class="bar"><i style="width:${m}%"></i></div></button>`;
        })
        .join('');
      return `<div class="map-stage" style="${STAGE_VARS[si]}"><h3><span class="dot">${si === 4 ? icon('crown', 20) : `<b style="font-size:17px">${si + 1}</b>`}</span>${esc(st.name)} <small>Levels ${st.from}–${st.to}</small></h3><div class="map-grid">${items}</div></div>`;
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
const KIND_IC = {
  sight: '<path d="M3 9h26M3 14h26M3 19h26M3 24h26" stroke="currentColor" stroke-width="1.6" opacity=".5"/><g fill="currentColor"><ellipse cx="9" cy="21.5" rx="3.6" ry="2.7" transform="rotate(-22 9 21.5)"/><ellipse cx="16.5" cy="16.5" rx="3.6" ry="2.7" transform="rotate(-22 16.5 16.5)"/><ellipse cx="24" cy="11.5" rx="3.6" ry="2.7" transform="rotate(-22 24 11.5)"/><rect x="11.6" y="7" width="2.2" height="14" rx="1.1"/><rect x="19.1" y="3" width="2.2" height="13" rx="1.1"/><rect x="26.6" y="-1" width="2.2" height="12" rx="1.1" opacity="0"/></g>',
  rhythm: '<g fill="currentColor"><ellipse cx="8" cy="24" rx="4" ry="3" transform="rotate(-22 8 24)"/><ellipse cx="20" cy="24" rx="4" ry="3" transform="rotate(-22 20 24)"/><rect x="10.6" y="7" width="2.4" height="17" rx="1.2"/><rect x="22.6" y="7" width="2.4" height="17" rx="1.2"/><path d="M10.6 6.5h14.4v4.6H10.6z"/><circle cx="28.5" cy="9" r="2"/><circle cx="28.5" cy="17" r="2"/></g>',
  scale: '<g fill="currentColor"><rect x="3" y="21" width="5" height="7" rx="2.5"/><rect x="9.5" y="17" width="5" height="11" rx="2.5"/><rect x="16" y="12" width="5" height="16" rx="2.5"/><rect x="22.5" y="6" width="5" height="22" rx="2.5"/></g>',
  arpeggio: '<path d="M6 23 L13 11 L20 19 L27 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" opacity=".6"/><g fill="currentColor"><circle cx="6" cy="23" r="3.6"/><circle cx="13" cy="11" r="3.6"/><circle cx="20" cy="19" r="3.6"/><circle cx="27" cy="7" r="3.6"/></g>',
  chords: '<g fill="currentColor"><ellipse cx="12" cy="25" rx="4.4" ry="3.2" transform="rotate(-20 12 25)"/><ellipse cx="12" cy="18" rx="4.4" ry="3.2" transform="rotate(-20 12 18)"/><ellipse cx="12" cy="11" rx="4.4" ry="3.2" transform="rotate(-20 12 11)"/><rect x="15.3" y="3" width="2.4" height="21.5" rx="1.2"/><path d="M17.5 3c5 1.5 9 4.5 7.5 10-1.3-3.4-4-5-7.5-5.5z"/></g>',
  notes: '<g fill="currentColor"><ellipse cx="9" cy="24" rx="4.6" ry="3.4" transform="rotate(-22 9 24)"/><rect x="12.4" y="6" width="2.4" height="18" rx="1.2"/><path d="M14.6 6c4 1 7 3.5 6 8-1-2.6-3.2-3.8-6-4z"/></g><text x="25" y="29" text-anchor="middle" font-family="Fredoka, Nunito, sans-serif" font-weight="700" font-size="15" fill="currentColor">A</text>',
};
const KINDS = [
  ['sight', 'Sight-reading', 'Fresh music at your level', 'var(--brand)', 'var(--brand-edge)'],
  ['rhythm', 'Rhythm', 'Timing drills on any key', 'var(--flame)', 'var(--flame-edge)'],
  ['scale', 'Scales', 'Smooth fingers, up and down', 'var(--mint)', 'var(--mint-edge)'],
  ['arpeggio', 'Arpeggios', 'Broken chords across the keys', 'var(--early)', 'var(--early-edge)'],
  ['chords', 'Chords', 'Several notes together', '#E0436F', '#B32651'],
  ['notes', 'Note reading', 'Name each note, no rush', 'var(--sun)', 'var(--sun-edge)', 'var(--ink)'],
];
$('#pr-kind').innerHTML = KINDS.map(
  ([v, name, desc, c, ce, ink]) =>
    `<button class="kind${v === PR.kind ? ' on' : ''}" data-v="${v}" role="radio" aria-checked="${v === PR.kind}" style="--k:${c};--ke:${ce}"><span class="k-ic"${ink ? ` style="color:${ink}"` : ''}><svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">${KIND_IC[v]}</svg></span><b>${name}</b><small>${desc}</small><span class="k-check">${icon('check', 16)}</span></button>`,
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
  $('#pr-level-name').innerHTML = `<span class="pr-lv" style="${STAGE_VARS[stageOf(n)]}">${n}</span> ${esc(lv.title)}`;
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
  $('.practice-pip .bubble').textContent = {
    sight: 'Read one note ahead so your fingers know where to go next.',
    scale: 'Keep your wrist loose. Let your thumb move before you need it.',
    rhythm: 'Tap any key. Count out loud to keep a steady beat.',
    arpeggio: 'Let your wrist follow your fingers as they move along the keys.',
    chords: 'Play every note in the chord at once. Listen for one clean attack.',
    notes: 'Take your time. Say each note out loud before you play it.',
  }[PR.kind];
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
$('#btn-pr-go').innerHTML = `${icon('play', 24)} Start practice`;

// ---- progress -----------------------------------------------------------------------------
function fmtTime(sec) {
  const minutes = Math.round(sec / 60);
  if (sec > 0 && minutes === 0) return '< 1m';
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}
const METRICS = [
  ['levels', 'brand'], ['target', 'mint'], ['book', 'early'], ['chart', 'sun'],
  ['clock', 'mint'], ['bolt', 'sun'], ['note', 'brand'], ['flame', 'flame'],
];
screen('progress', {
  enter() {
    updateRails();
    const sm = coach.summary();
    const cents = audio.tuningCents;
    const hist = sm.history.filter((h) => !h.placement).slice(-60);
    // [label, value, detail, number to count up to (optional), formatter]
    const pct = (v) => `${v}%`;
    const cards = [
      ['Level', `${sm.level}`, sm.info.title, sm.level],
      sm.plan ? ['Lesson', `${sm.plan.lesson} of ${sm.plan.total}`, `level ${sm.level} · ${sm.mastery}% mastery`] : ['Mastery', `${sm.mastery}%`, `of level ${sm.level}`, sm.mastery, pct],
      ['Stage', sm.info.stage, `${Math.round((100 * (sm.level - 1)) / 39)}% of the way`],
      ['Avg. score', hist.length ? `${sm.avg}%` : '–', 'last 20 exercises', sm.avg || null, pct],
      ['Practice time', fmtTime(sm.stats.seconds), 'total'],
      ['Total XP', `${sm.xp.toLocaleString()}`, `${sm.todayXp} today`, sm.xp, (v) => v.toLocaleString()],
      ['Notes played', `${sm.stats.notes.toLocaleString()}`, 'correctly', sm.stats.notes, (v) => v.toLocaleString()],
      ['Streak', `${sm.streak} day${sm.streak === 1 ? '' : 's'}`, audio.micOn && cents != null ? `piano tuning ${cents >= 0 ? '+' : ''}${Math.round(cents)}¢` : 'consecutive days'],
    ];
    $('#stats-grid').innerHTML = cards
      .map(([k, v, s], i) => {
        const [symbol, color] = METRICS[i];
        return `<div class="stat-tile card" style="--i:${i};--c:var(--${color}-ink);--soft:var(--${color}-soft)">
          <div class="hd">${icon(symbol, 19)}${k}</div><b>${esc(v)}</b><small>${esc(s)}</small></div>`;
      })
      .join('');
    // Numbers count up as their tiles land.
    $$('#stats-grid .stat-tile b').forEach((b, i) => {
      const [, , , to, fmt] = cards[i];
      if (typeof to === 'number' && to > 0) countUp(b, 0, to, { ms: 700, delay: 160 + i * 45, fmt: fmt || String });
    });
    $('#history-empty').classList.toggle('hidden', hist.length > 0);
    $('#history-chart').classList.toggle('hidden', !hist.length);
    rise([$('#screen-progress .chart-card')], { delay: 300 });
    if (!hist.length) $('#history-empty').innerHTML = `${pip('think', 96)}<div class="bubble tail-left">Your scores will appear here after your first lesson.</div>`;
    else renderHistory(hist);
  },
});

// Native buttons preserve a usable hit area at every width. Start at the latest
// attempt and let players inspect past scores with touch or the arrow keys.
function renderHistory(attempts) {
  const bars = $('#history-bars');
  const detail = $('#history-detail');
  const describe = (e) => {
    const date = new Date(e.t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const kind = e.check ? 'Level check' : KINDS.find(([k]) => k === e.kind)?.[1] || (e.kind === 'song' ? 'Song' : 'Practice');
    return [date, kind, `Level ${e.level}`, e.mode === 'wait' ? 'Wait mode' : e.bpm && `${e.bpm} bpm`, `${e.score}%`].filter(Boolean).join(' · ');
  };
  bars.innerHTML = attempts.map((e, i) => {
    const label = esc(describe(e));
    const hue = e.score >= 85 ? 'mint' : e.score >= 60 ? 'brand' : 'coral';
    return `<button aria-label="${label}" title="${label}" aria-pressed="false" tabindex="-1" style="--i:${Math.min(i,12)};--score:${Number(e.score)}%;--c:var(--${hue})"><i></i></button>`;
  }).join('');
  const select = (button) => {
    if (!button) return;
    const last = bars.querySelector('[aria-pressed=true]');
    if (last) {
      last.tabIndex = -1;
      last.setAttribute('aria-pressed', 'false');
    }
    button.tabIndex = 0;
    button.setAttribute('aria-pressed', 'true');
    detail.value = button.getAttribute('aria-label');
  };
  bars.onclick = (event) => select(event.target.closest('button'));
  bars.onkeydown = (event) => {
    const btn = event.target;
    const next = { ArrowLeft: btn.previousElementSibling, ArrowRight: btn.nextElementSibling,
      Home: bars.firstElementChild, End: bars.lastElementChild }[event.key];
    if (!next) return;
    event.preventDefault();
    select(next);
    next.focus();
  };
  select(bars.lastElementChild);
  bars.parentElement.scrollLeft = bars.scrollWidth;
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
let preview;
let previewId = 0;
function stopPreview() {
  previewId++;
  preview?.stop();
  preview = null;
}
async function previewTone() {
  stopPreview();
  const id = previewId;
  try {
    await audio.ensureContext();
    if (previewId !== id || S.screen !== 'settings') return;
    const notes = [60, 64, 67, 74].map((midi, i) => ({
      midi, time: i * .13, dur: .64 - .08*i, vel: .65 + .03*i,
    }));
    preview = audio.playNotes(notes);
  } catch {
    toast('Could not play the piano. Tap Preview to try again.');
  }
}
$('#tone-preview').innerHTML = `${icon('speaker', 18)} Preview`;
$('#tone-preview').addEventListener('click', previewTone);
screen('settings', {
  leave() {
    stopPreview();
    for (const clip of $$('#lesson-clips audio')) clip.pause();
  },
  enter() {
    app.refreshRecordings?.();
    updateRails();
    for (const el of $$('#screen-settings [data-set]')) {
      const k = el.dataset.set;
      let v = coach.settings[k];
      if (k === 'voice') {
        const vo = getVoice();
        v = vo ? vo.enabled && v !== false : v;
      }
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
  if (k === 'showNames' || k === 'noteColors') v = v === 'auto' ? 'auto' : v === 'true';
  coach.setSetting(k, v);
  if (k === 'pianoTone') {
    audio.setPianoTone(v);
    previewTone();
  }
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
