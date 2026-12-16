// Learning path and navigation shared across Maestro's tabs.
import { $, $$, S, app, audio, coach, esc, screen, show, sfx, toast, rise, countUp } from './core.js';
import { icon, pipFace, wordmark, reducedMotion } from './brand.js';
import { levelInfo, LEVELS, STAGES } from '../music/curriculum.js';
import { concert, stageBadge } from './concert.js';
import { XP_MAX, PROGRESSION } from '../coach.js';
import { planSegs } from './results.js';

// Per-stage colour variables: full (--sc/--sce), softened (--scs/--scse) and ink (--sci).
export const STAGE_VARS = STAGES.map((_, i) => {
  const k = i + 1;
  return `--sc:var(--stage-${k});--sce:var(--stage-${k}-edge);--scs:var(--stage-${k}-soft);--scse:var(--stage-${k}-soft-edge);--sci:var(--stage-${k}-ink)`;
});
export const stageOf = (n) => Math.max(0, STAGES.findIndex((s) => n >= s.from && n <= s.to));
const MAX_XP = XP_MAX; // per exercise (coach.xpFor)
const XP_PER_EXERCISE = 10; // about, over a lesson plan (for "about N exercises")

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
    `<button class="nav${id === active ? ' on' : ''}" data-go="${id}"${id === active ? ' aria-current="page"' : ''}><span class="tile t-${id}">${icon(ic, 24)}</span><span>${label}</span></button>`;
  return `<div class="logo">${wordmark(40)}${pipFace(52, '#6F4BF2')}</div>${NAV.map(item).join('')}<div class="spacer"></div>${item(['settings', 'Settings', 'gear'])}
    <div class="me">${pipFace(44, '#EEE8FF')}<div><b>My piano</b><small class="rail-level"></small></div></div>`;
}
for (const r of $$('[data-rail]')) r.innerHTML = railHtml(r.dataset.rail);
export function updateRails() {
  const txt = coach.s.placed ? `Level ${coach.level}` : 'New pianist';
  for (const el of $$('.rail-level')) el.textContent = txt;
}

export function levelStars(n) {
  const m = coach.s.mastery[n] || 0;
  if (!m) return 0;
  return m >= 100 ? 3 : m >= 60 ? 2 : 1;
}

$('#concert').innerHTML = concert();

function renderPath(index, expanded = false) {
  closeNodePop(true);
  const st = STAGES[index];
  const cur = coach.s.placed ? coach.level : 1;
  const canFold = cur > st.from && cur <= st.to;
  const first = canFold && !expanded ? cur : st.from;
  const levels = LEVELS.filter(({ n }) => n >= first && n <= st.to);
  const start = Math.max(0, Math.min(levels.length - 1, cur - first));
  // The curve and the buttons use the same percentage coordinates, even on narrow screens.
  const points = levels.map((l, i) => ({ ...l, x: [28, 40, 60, 72, 60, 40][i % 6], y: 56 + 108 * i }));
  const trail = (points) => points.map(({x, y}, i) =>
    i ? `C${points[i-1].x} ${y-54} ${x} ${y-54} ${x} ${y}` : `M${x} ${y}`).join(' ');
  const h = levels.length * 108;
  const next = index < STAGES.length - 1 ? index + 1 : 0;
  const nodes = points.map(({ n, x, y, title }, i) => {
    const state = n === cur ? 'current' : n < cur ? 'done' : 'locked';
    const stars = state === 'done' ? levelStars(n) : 0;
    const badge = state === 'locked' ? icon('lock', 14) : state === 'done' ? icon('check', 16) : icon('play', 14);
    return `<button class="node ${state} ${x > 50 ? 'left' : ''}" data-level="${n}" style="left:${x}%;top:${y}px;--i:${i}"
      aria-label="Level ${n}, ${esc(title)}, ${state}" aria-expanded="false" aria-haspopup="dialog">
      <span class="coin-face">${n}</span>
      <span class="node-label"><small>${badge} Level ${n}</small>${esc(title)}
        ${stars ? `<span class="node-stars">${[0,1,2].map(j=>icon(j < stars ? 'star' : 'starOff', 18)).join('')}</span>` : ''}
      </span></button>`;
  }).join('');
  $('#path-nodes').innerHTML = `<section class="stage-sec" style="${STAGE_VARS[index]}">
    <header class="banner">
      ${stageBadge(index)}
      <div><div class="eyebrow">Stage ${index + 1} · Levels ${st.from}–${st.to}</div><h2 tabindex="-1">${esc(st.name)}</h2></div>
      <button class="guide" data-go="map">${icon('book', 19)} All levels</button>
    </header>
    ${canFold ? `<button class="earlier" data-stage="${index}" data-expand="${!expanded}" aria-expanded="${expanded}">
      ${icon(expanded ? 'down' : 'up', 18)} ${expanded ? 'Back to Level ' + cur : 'Show earlier levels'}</button>` : ''}
    <div class="path-nodes" style="height:${h}px">
      <svg class="trail" viewBox="0 0 100 ${h}" preserveAspectRatio="none" aria-hidden="true">
        <path d="${trail(points)}"/>
        ${start ? `<path class="complete" d="${trail(points.slice(0,start+1))}"/>` : ''}
      </svg>
      <div class="doodles" aria-hidden="true">${[0,1,2,3].map((k) => icon(k%2 ? 'sparkle':'note', 36)).join('')}</div>
      ${nodes}
    </div>
    <button class="link next-stage" data-stage="${next}">${next ? 'Next stage' : 'Back to'} · ${esc(STAGES[next].name)} ${icon('fwd',22)}</button>
  </section>`;
  for (const el of $$('#journey [data-stage]')) el.setAttribute('aria-pressed', String(+el.dataset.stage === index));
}

$('#screen-home').addEventListener('click', (event) => {
  const link = event.target.closest('[data-stage]');
  if (!link) return;
  sfx('select');
  renderPath(+link.dataset.stage, link.dataset.expand === 'true');
  $('.banner h2').focus({ preventScroll: true });
  $('#path-nodes').scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'instant' : 'smooth' });
});

// ---- home: the card that pops from a tapped node --------------------------------------------
let popFor = 0;
function closeNodePop(instant = false) {
  for (const el of $$('#path-nodes .node-pop')) {
    if (instant || reducedMotion()) el.remove();
    else {
      el.classList.add('out');
      setTimeout(() => el.remove(), 130);
    }
  }
  for (const b of $$('#path-nodes .node.sel')) {
    b.classList.remove('sel');
    b.setAttribute('aria-expanded', 'false');
  }
  popFor = 0;
}

function nodePopHtml(n) {
  const placed = coach.s.placed;
  const cur = placed ? coach.level : 0;
  const lv = levelInfo(n);
  const first = (lv.concept || '').split(/(?<=[.!?])\s/)[0];
  const eb = (ic, t) => `<div class="eyebrow">${ic ? icon(ic, 16) : ''}${esc(t)}</div><h3>${esc(lv.title)}</h3>`;
  if (!placed && n === 1) {
    return ['cur', `${eb('play', 'Level 1')}<p>New to piano? Learn where to put your right hand and play your first notes.</p>
      <div class="np-actions"><button class="btn btn-white" data-np="first">Start at Level 1</button></div>`];
  }
  if (!placed) {
    return ['locked', `${eb(null, `Level ${n} · ${lv.stage}`)}<p>Find your level first. I'll unlock everything you already know.</p>
      <div class="np-actions"><button class="btn btn-primary" data-np="place">${icon('play', 18)} Find my level</button></div>`];
  }
  if (n === cur) {
    const ps = coach.planStatus();
    const next = ps.next;
    const label = next && next.kind === 'intro' ? `Start Level ${n}` : 'Continue';
    const up = next && next.kind !== 'intro' && next.label ? `Up next: ${next.label}` : first;
    return ['cur', `${eb('play', `Level ${n} · you are here`)}<p>${esc(up)}</p>
      <div class="np-prog">Lesson ${ps.lesson} of ${ps.total}${planSegs(ps, 'np')}</div>
      <div class="np-actions"><button class="btn btn-white" data-np="start">${icon('play', 20)} ${label}<span class="np-xp" title="Up to ${MAX_XP} XP per exercise">${icon('bolt', 14)}up to ${MAX_XP}</span></button></div>`];
  }
  if (n < cur) {
    const k = levelStars(n);
    const stars = `<div class="np-stars">${[0, 1, 2].map((j) => icon(j < k ? 'star' : 'starOff', 22)).join('')}<span>${k ? `${k} of 3 stars` : 'Passed'}</span></div>`;
    return ['done', `${eb('check', `Level ${n} · done`)}${stars}
      <div class="np-actions"><button class="btn btn-primary" data-np="practice">${icon('retry', 20)} Practise again</button></div>`];
  }
  return ['locked', `${eb('lock', `Level ${n} · locked`)}<p>Finish Level ${n-1} to unlock it. You can still try it for practice.</p>
    <div class="np-actions"><button class="btn" data-np="practice">Try it anyway</button><button class="btn btn-ghost" data-go="map">All levels</button></div>`];
}

function openNodePop(btn) {
  closeNodePop(true);
  const n = +btn.dataset.level;
  const wrap = btn.closest('.path-nodes');
  const cx = btn.offsetLeft + btn.offsetWidth / 2;
  const width = Math.min(318, wrap.clientWidth - 8);
  const left = Math.max(4, Math.min(wrap.clientWidth - width - 4, cx - width / 2));
  const [kind, inner] = nodePopHtml(n);
  const el = document.createElement('div');
  el.className = `node-pop ${kind}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `Level ${n}`);
  el.style.cssText = `width:${width}px;left:${left}px;top:${btn.offsetTop + btn.offsetHeight / 2 + 58}px;--ax:${cx - left}px`;
  el.innerHTML = `<div class="np-card">${inner}</div>`;
  btn.after(el);
  btn.classList.add('sel');
  btn.setAttribute('aria-expanded', 'true');
  popFor = n;
  el.querySelector('button').focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' });
}

function ring(value, max, prev = 0) {
  const r = 45.5,
    c = 2 * Math.PI * r;
  const pct = Math.min(1, max ? value / max : 0);
  const from = Math.min(1, max ? prev / max : 0);
  return `<div class="ring"><svg width="104" height="104" viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="${r}" class="ring-bg"/><circle cx="52" cy="52" r="${r}" class="ring-fg" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - from)).toFixed(1)}" data-to="${(c * (1 - pct)).toFixed(1)}"/></svg>
    <div class="v"><b>${prev}</b><small>of ${max} XP</small></div></div>`;
}

// Use actual session dates. A missed day should never hide earlier practice.
function weekHtml(sm) {
  const played = new Set(sm.history.map(({t}) => new Date(t).toDateString()));
  return Array.from({length: 7}, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const on = played.has(d.toDateString());
    const title = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
    return `<div class="d${i === 6 ? ' today' : ''}${on ? ' lit' : ''}" aria-label="${esc(title)}, ${on ? 'practised' : 'no practice'}">
      <i>${on ? icon('check', 18) : i === 6 ? icon('bolt', 17) : ''}</i>${'SMTWTFS'[d.getDay()]}</div>`;
  }).join('');
}

// What the numbers showed last time, so they count up from there (first visit: from 0).
const SEEN = { xp: 0, today: 0 };

function renderHome() {
  const sm = coach.summary();
  const placed = coach.s.placed;
  const lv = levelInfo(coach.level);
  updateRails();
  $('#path-col').scrollTop = 0;
  // pills: XP counts up from what was shown last time
  $('#pill-streak').innerHTML = `${icon('flame', 24)} <span>${sm.streak}</span>`;
  $('#pill-streak').setAttribute('aria-label', `${sm.streak} day streak`);
  $('#pill-xp').innerHTML = `${icon('bolt', 26)} <span class="xp-n">${SEEN.xp.toLocaleString()}</span> XP`;
  countUp($('#pill-xp .xp-n'), SEEN.xp, sm.xp, { ms: 800, delay: 260, fmt: (v) => v.toLocaleString() });
  const micOk = audio.micOn || coach.s.micChecked;
  const pm = $('#pill-mic');
  pm.classList.toggle('on', !!micOk);
  pm.innerHTML = `${icon('mic', 19)}<span>${audio.micOn ? 'Listening' : micOk ? 'Mic ready' : 'Set up mic'}</span>`;
  pm.setAttribute('aria-label', pm.textContent.trim());
  // hero
  const next = placed ? coach.nextActivity() : null;
  if (placed) {
    const concept = (lv.concept || '').split(/(?<=[.!?])\s/)[0];
    const ps = sm.plan;
    const upNext = next && next.kind !== 'intro' && next.label ? `Up next: ${next.label}` : concept;
    $('#today-level').innerHTML = `<div class="eyebrow">Level ${lv.n} · Lesson ${ps.lesson} of ${ps.total}</div><h2 id="lesson-title">${esc(lv.title)}</h2><p>${esc(upNext)}</p>
      <div class="prog plan"><span>${ps.lesson}/${ps.total}</span>${planSegs(ps, 'hero-segs')}</div>
      <div class="hero-foot">${ps.atCheck && !ps.extra ? `${icon('target', 16)} Score ${PROGRESSION.checkPass}% to ${lv.n === LEVELS.length ? 'finish the course' : 'unlock Level ' + (lv.n + 1)}` : `${sm.mastery}% mastery · Check at lesson ${ps.total}`}</div>`;
  } else {
    $('#today-level').innerHTML = `<div class="eyebrow">${icon('sparkle', 17)} Welcome to Maestro</div><h2 id="lesson-title">Find your level</h2><p>I’m Pip, your piano coach. Play a few short pieces and I’ll find the right lesson for you.</p>`;
  }
  $('#btn-start').innerHTML = `${icon('play', 24)} ${placed ? (next && next.kind === 'intro' ? `Start Level ${lv.n}` : 'Continue') : 'Find my level'}`;
  $('#btn-first').classList.toggle('hidden', placed);
  $('#btn-hear').classList.toggle('hidden', !placed || !next || next.kind === 'intro' || next.kind === 'keylesson');
  $('#btn-hear').innerHTML = `${icon('speaker', 20)} Hear it first`;
  // daily goal: the ring fills and its number counts up from the last value shown
  const left = Math.max(0, sm.dailyGoal - sm.todayXp);
  const prevToday = Math.min(SEEN.today, sm.todayXp);
  $('#today-goal').innerHTML = `${ring(sm.todayXp, sm.dailyGoal, prevToday)}<div><h3>Daily goal</h3><p>${left ? `${left} XP left · about ${Math.max(1, Math.ceil(left / XP_PER_EXERCISE))} exercise${left > XP_PER_EXERCISE ? 's' : ''}` : 'Goal reached today!'}</p></div><div class="week">${weekHtml(sm)}</div>`;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const c of $$('#today-goal .ring-fg')) c.style.strokeDashoffset = c.dataset.to;
    }),
  );
  countUp($('#today-goal .ring .v b'), prevToday, sm.todayXp, { ms: 900, delay: 320 });
  SEEN.xp = sm.xp;
  SEEN.today = sm.todayXp;
  $('#journey').innerHTML = `<h3>Your journey <small>40 levels</small></h3>${STAGES.map((st, i) => {
    const total = st.to - st.from + 1;
    const done = placed ? Math.max(0, Math.min(total, coach.level - st.from)) : 0;
    return `<button class="jrow" style="${STAGE_VARS[i]}" data-stage="${i}">
      ${stageBadge(i)}<b>${esc(st.name)}</b><span class="bar"><i style="width:${100 * done / total}%"></i></span>
      <span class="cnt">${done}/${total}</span>${icon('chevron', 14)}</button>`;
  }).join('')}`;
  renderPath(stageOf(coach.level));
  rise([$('.hero'), $('#path-nodes'), $('#today-goal'), $('#journey')], { delay: 20, step: 45 });
}

function beginFirstLesson() {
  app.withListening(() => {
    if (!coach.s.placed) coach.setLevel(1);
    app.runActivity(coach.nextActivity());
  });
}
$('#btn-first').addEventListener('click', beginFirstLesson);
screen('home', { enter: renderHome, leave: () => closeNodePop(true) });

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
    if (act.dataset.np === 'first') return beginFirstLesson();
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
  if (popFor && e.key === 'Escape') {
    $('#path-nodes .node.sel')?.focus({ preventScroll: true });
    closeNodePop();
  }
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

export function practiceLevel(n) {
  app.withListening(() => {
    if (n === coach.level && coach.s.placed) app.runActivity(coach.nextActivity());
    else {
      if (n > coach.level) toast(`Level ${n} is ahead of you. Practising it won't change your lesson level.`, 3500);
      app.runActivity({ kind: 'sight', level: n, mode: 'tempo', tempoFactor: coach.tempoFactor(n), free: true, label: `Practice: Level ${n}` });
    }
  });
}
