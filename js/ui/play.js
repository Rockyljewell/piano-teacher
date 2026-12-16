// The play screen: builds the exercise, runs the graded session, draws the stage, handles the
// HUD (pause, tempo, wait mode, listen), the status strip (mic + bar progress), touch/keyboard
// input and free play.
import { $, $$, S, app, audio, coach, stage, show, screen, sfx, stopVoice } from './core.js';
import { Session } from '../game/engine.js';
import { generate, generateRhythm } from '../music/generator.js';
import { songPiece } from '../music/songs.js';
import { levelInfo } from '../music/curriculum.js';
import { noteName, chordName, Key } from '../music/theory.js';
import { icon, pip } from './brand.js';
import { wantsPrep, enterPrep, cancelPrep, prepNote, prepDrawState, placePrep, guideDrawState } from './prep.js';
import { ViewGlide } from './glide.js';
import { recorder } from './recordings.js';

// Grade colours (docs/brand/playful/spec.md): Perfect = sun, Great = mint, early = blue, late = orange.
export const GRADE_COLORS = { perfect: '#FFC23D', great: '#20C07A', early: '#2F9BFF', late: '#FF9A2E', wrong: '#FF5A6A' };
export function gradeColor(grade, errMs = 0) {
  if (grade === 'perfect') return GRADE_COLORS.perfect;
  if (grade === 'great') return GRADE_COLORS.great;
  return errMs < 0 ? GRADE_COLORS.early : GRADE_COLORS.late;
}

export function buildPiece(act) {
  if (act.piece) return act.piece;
  if (act.kind === 'song') return songPiece(act.songId, act.arrangementId, { hands: act.hands || 'both', tempoScale: act.tempoScale || 1, from: act.from, to: act.to });
  const opts = { kind: act.kind, seed: act.seed, measures: act.measures, tempoFactor: act.tempoFactor, bpm: act.bpm, bothHands: act.bothHands };
  // Key practice: a chosen key, hand and chord progression.
  if (act.key) opts.key = new Key(act.key.f, act.key.m);
  if (act.hand) opts.hand = act.hand;
  if (act.prog) opts.prog = act.prog;
  if (act.harmonic != null) opts.harmonic = act.harmonic;
  return act.kind === 'rhythm' ? generateRhythm(act.level, opts) : generate(act.level, opts);
}

export function runActivity(act) {
  clearTimeout(S.autoTimer);
  stopVoice();
  if (!act) return show('home');
  if (act.kind === 'intro') return app.showIntro(act.level);
  if (act.kind === 'keylesson') return app.showKeyLesson(act);
  let piece;
  try {
    piece = buildPiece(act);
  } catch (err) {
    console.error(err);
    return show('home');
  }
  S.activity = act;
  play(piece, act);
}
app.runActivity = runActivity;

export function stageOptions(level) {
  const st = coach.settings;
  return {
    showStaff: st.showStaff,
    showFalling: st.showFalling,
    showNames: coach.showNames(level),
    showFingers: st.showFingers,
    showHints: st.showHints,
    noteColors: st.noteColors === 'auto' ? level <= 16 : !!st.noteColors,
  };
}

function modeLabel(act) {
  if (act.placement) return 'Placement';
  if (act.keyFlow) return `Key lesson · step ${act.keyFlow.i + 1} of ${act.keyFlow.n}`;
  if (act.plan && act.lesson) return `Lesson ${act.lesson} of ${act.total}`;
  if (act.kind === 'song') return 'Song';
  if (act.kind === 'import') return 'Imported';
  return act.free ? 'Practice' : 'Lesson';
}

// Bars the student misses are played again (engine LOOP_RULES) in lessons and practice: not in
// placement tests, the listening test or while the app plays a demo.
export function wantsBarLoop(act) {
  return coach.settings.repeatBars !== false && !!act && !act.placement && !act.listenTest;
}

function cueHtml(dir) {
  if (!dir) return '';
  const [cls, ic, text] = dir === 'harder' ? ['harder', 'up', 'A bit harder'] : dir === 'easier' ? ['easier', 'down', 'A bit easier'] : ['same', 'retry', 'One more like that'];
  return `<span class="cue ${cls}"><span class="arrow">${icon(ic, 15)}</span>${text}</span>`;
}

function placementProgress(act) {
  const n = act.testIndex || 1;
  const total = Math.max(n, act.estTotal || n);
  let segs = '';
  for (let i = 1; i <= total; i++) segs += `<i class="${i < n ? 'done' : i === n ? 'cur' : i > total - 2 && i > n ? 'maybe' : ''}"></i>`;
  return `<div class="hp-row"><b>Test ${n} <span>of ~${total}</span></b>${cueHtml(S.placementCue)}</div><div class="segs">${segs}</div>`;
}

export function play(piece, act) {
  stopPlay(true);
  $('#screen-play').classList.remove('free');
  $('#screen-play').classList.toggle('placement', !!act.placement);
  S.piece = piece;
  $('#free-display').classList.add('hidden');
  $('#free-range').classList.add('hidden');
  $('#btn-pause').classList.remove('hidden');
  $('#results').classList.add('hidden');
  $('#pause-menu').classList.add('hidden');
  show('play');
  const level = act.level ?? piece.level ?? 1;
  stage.setOptions(stageOptions(level));
  stage.setPiece(piece);
  requestAnimationFrame(() => resizeStage());
  const lv = levelInfo(level);
  let title = act.label || piece.title;
  if (act.kind === 'song' && !act.plan) title = piece.title;
  $('#hud-title').textContent = act.placement ? 'Find my level' : title;
  const bits = act.placement ? ['Both hands', piece.key.name, piece.tsName] : [modeLabel(act)];
  if (!act.placement) {
    if (act.kind === 'song' && !act.plan) bits.push(piece.subtitle || '', piece.composer || '');
    else bits.push(`Level ${lv.n} · ${lv.title}`);
    bits.push(piece.key.name, piece.tsName);
  }
  $('#hud-sub').textContent = bits.filter(Boolean).join(' · ');
  // Placement progress: "Test 3 of ~7" + harder/easier cue.
  const prog = $('#hud-progress');
  if (act.placement) {
    prog.classList.remove('hidden');
    prog.innerHTML = placementProgress(act);
  } else prog.classList.add('hidden');
  const mode = act.mode || 'tempo';
  hideCoachCard(true);
  if (act.demoFirst) startDemo(mode);
  else if (wantsPrep(piece, act)) {
    resetHud(mode, { ready: true });
    enterPrep(piece, act, mode);
    loop();
  } else {
    startSession(mode);
    // No "get ready" step: Pip's lesson tip shows during the count-in instead.
    if ((act.plan || act.keyFlow) && !act.demoFirst && (act.coachLine || act.tip)) {
      showCoachCard({ eyebrow: modeLabel(act), title: act.label || '', text: [act.coachLine, act.tip].filter(Boolean).join(' '), pose: 'hello', until: 'go' });
    }
  }
  if (act.placement) {
    const line = S.placementCue === 'harder' ? "Nice! Here's a trickier one." : S.placementCue === 'easier' ? "Let's try an easier one." : 'Play what you can. Both hands!';
    flash(line, 'info', 3200);
  }
  acquireWakeLock();
}
app.play = play;

function resizeStage() {
  stage.resize();
  placeStrip();
  placePrepCard();
  placeCoachCard();
}
app.stageLayout = () => stage.L;

function placeStrip() {
  const L = stage.L;
  const strip = $('#status-strip');
  if (!L || !L.strip) return;
  strip.style.top = `${Math.round(L.strip.y + (L.strip.h - 36) / 2)}px`;
  const cd = $('#countdown');
  const area = L.fall.h > 0 ? L.fall : L.staff;
  cd.style.top = `${Math.round(area.y + area.h / 2)}px`;
  cd.style.transform = `scale(${Math.max(0.35, Math.min(1, area.h / 210))})`;
}

// If there is no roll, or it cannot fit the card, use the space above
// the keyboard instead. The starting keys must always remain playable.
function placePrepCard() {
  placePrep();
  if (!stage.L || !S.prep) return;
  const { kb, fall } = stage.L;
  if (fall.h >= 220 && stage.w >= 720) return;
  const card = $('#prep');
  card.style.maxHeight = `${Math.max(70, kb.y - 48)}px`;
  const top = Math.max(0, Math.min(fall.y + 8, kb.y - card.offsetHeight - 42));
  card.style.top = `${Math.round(top)}px`;
}

function resetHud(mode, { ready = false } = {}) {
  const piece = S.piece;
  $('#hud-score').textContent = '–';
  $('#hud-combo').textContent = '0';
  $('#hud-combo').parentElement.classList.remove('hot');
  $('#hud-bpm').textContent = String(piece.bpm);
  const m = $('#btn-mode');
  m.classList.toggle('on', mode === 'wait');
  m.setAttribute('aria-checked', String(mode === 'wait'));
  m.classList.toggle('hidden', !!piece.waitOnly);
  const beats = piece.beatsPer / (piece.ts.compound ? 1.5 : 1);
  $('#hud-beats').innerHTML = '<i></i>'.repeat(Math.round(beats));
  $('#btn-pause').disabled = ready || S.demo;
  $('#countdown').innerHTML = '';
  $('#countdown').classList.remove('go', 'pulse');
}

// Play the piece again from the top: Restart in the pause menu and "Try again" on the results.
// It goes back through the get-ready step (where the hands go), the same as the first time, when
// the piece would get one; otherwise it just starts over.
export function restartPiece(mode) {
  const piece = S.piece;
  const act = S.activity;
  // (a lesson started with "Hear it first" skipped the step then, but a restart is a new start)
  const again = act && { ...act, demoFirst: false };
  if (!piece || !again || S.demo || !wantsPrep(piece, again)) return startSession(mode);
  stopPlay(true);
  stage.clearFx && stage.clearFx();
  $('#results').classList.add('hidden');
  $('#pause-menu').classList.add('hidden');
  S.combo = 0;
  resetHud(mode, { ready: true });
  enterPrep(piece, again, mode);
  placePrepCard();
  loop();
}
app.restartPiece = restartPiece;

export function startSession(mode, { demo = false } = {}) {
  recorder.discard();
  const piece = S.piece;
  cancelPrep();
  if (!demo) hideCoachCard(true);
  stopBarDemo();
  if (S.session) S.session.finished = true;
  S.combo = 0;
  S.bestCombo = 0;
  S.judged = 0;
  S.credit = 0;
  S.lastKind.clear();
  S.ghostKeys.clear();
  S.band = null;
  glide.reset();
  resetTicks();
  S.timingRecent = [];
  S.timingLast = '';
  S.lastTap = -1;
  S.expKey = null;
  // Tell the listener the piece's range: stray sounds far outside it need more evidence.
  if (piece.rhythmOnly || !piece.notes.length) audio.setRange(null);
  else audio.setRange(Math.min(...piece.notes.map((n) => n.midi)), Math.max(...piece.notes.map((n) => n.midi)));
  stage.clearFx && stage.clearFx();
  $('#results').classList.add('hidden');
  $('#pause-menu').classList.add('hidden');
  resetHud(mode);
  const level = S.activity ? S.activity.level ?? piece.level : piece.level;
  // Reading drills normally wait forever for input. A demo must follow
  // the piano clock even when the exercise itself is wait-only.
  const session = new Session(demo ? { ...piece, waitOnly: false } : piece, {
    mode,
    countInBeats: demo ? 0.5 : undefined,
    level: level || 1,
    clock: () => audio.now(),
    latency: coach.settings.latencyMs / 1000,
    onEvent: onSessionEvent,
    barLoop: !demo && wantsBarLoop(S.activity),
  });
  S.session = session;
  S.startedAt = audio.now();
  session.start();
  if (!demo) recorder.start(session, S.activity);
  if (app.listenTestStart) app.listenTestStart(session, piece, S.activity); // (records the mic for the listening test)
  if (!demo) sfx('countin');
  loop();
}
app.startSession = startSession;

function resetTicks() {
  audio.synth?.stopTicks();
  S.scheduledTicks.clear();
}

function scheduleTicks() {
  const s = S.session;
  if (!s || !audio.synth || s.paused || S.demo) return;
  const met = coach.settings.metronome;
  if (met === 'off') return;
  const now = audio.now();
  const piece = S.piece;
  const beatUnit = piece.ts.compound ? 1.5 : 1;
  for (let k = Math.ceil(s.beat / beatUnit - 1e-6); k * beatUnit < s.beat + 1.5; k++) {
    const b = k * beatUnit;
    const lead = s.lead && b >= s.lead.from - 1e-6 && b < s.lead.to - 1e-6; // count-in before a bar again
    if (s.lead && b < s.lead.from - 1e-6) continue; // (the pause before it: quiet)
    if (b >= 0 && !lead && (met !== 'always' || s.playMode !== 'tempo')) continue;
    if (b >= piece.totalBeats) continue;
    const t = s.timeOfBeat(b);
    if (t < now - 0.01 || t > now + 0.2) continue;
    const key = b.toFixed(3);
    if (S.scheduledTicks.has(key)) continue;
    S.scheduledTicks.add(key);
    const inBar = lead ? Math.abs(b - s.lead.from) < 1e-6 : (((b % piece.beatsPer) + piece.beatsPer) % piece.beatsPer) < 1e-6;
    audio.synth.tick(Math.max(audio.ctx.currentTime, t - audio.now() + audio.ctx.currentTime), inBar, !audio.micWanted);
  }
}

function onSessionEvent(ev) {
  recorder.event(ev);
  if (S.demo) {
    if (ev.type === 'finish') endDemo();
    return;
  }
  if (ev.type === 'hit') {
    S.combo++;
    S.bestCombo = Math.max(S.bestCombo, S.combo);
    S.judged++;
    S.credit += ev.grade === 'perfect' ? 1 : ev.grade === 'great' ? 0.9 : ev.grade === 'good' ? 0.75 : 0.5;
    S.lastKind.set(ev.note.midi, { kind: 'good', hand: ev.note.hand, t: performance.now() });
    // Wait mode has no timing: colour by how cleanly the note was found, not early/late.
    const col = ev.wait ? (ev.grade === 'perfect' ? GRADE_COLORS.perfect : ev.grade === 'great' ? GRADE_COLORS.great : '#6F4BF2') : gradeColor(ev.grade, ev.errMs);
    stage.burst(ev.note.midi, col, ev.grade === 'perfect' ? 10 : 7, { grade: ev.grade });
    stage.land(ev.note, col, { grade: ev.grade });
    stage.ring(ev.note.eventId, ev.note.midi, col);
    stage.chip(ev.note.midi, ev.label, col, { grade: ev.grade, errMs: ev.errMs, eventId: ev.note.eventId });
    sfx(ev.grade === 'perfect' ? 'perfect' : 'hit');
    if (S.combo > 0 && S.combo % 10 === 0) {
      sfx('combo', { level: Math.min(8, S.combo / 10) });
      comboFlash(S.combo);
      stage.sweep();
    }
    if (S.session.playMode === 'tempo') {
      S.timingRecent.push({ errMs: ev.errMs, t: performance.now(), color: col });
      if (S.timingRecent.length > 12) S.timingRecent.shift();
      S.timingLast = ev.grade === 'perfect' ? `on time (${ev.errMs >= 0 ? '+' : ''}${ev.errMs} ms)` : `${Math.abs(ev.errMs)} ms ${ev.errMs < 0 ? 'early' : 'late'}`;
    }
  } else if (ev.type === 'miss') {
    S.combo = 0;
    S.judged++;
    if (!S.piece.rhythmOnly) stage.miss(ev.note.midi);
  } else if (ev.type === 'wrong') {
    S.combo = 0;
    S.lastKind.set(ev.midi, { kind: 'bad', t: performance.now() });
    const want = ev.wait && ev.expected && ev.expected.length ? ` · try ${noteName(ev.expected[0], S.piece.key)}` : '';
    stage.chip(ev.midi, `Oops · ${noteName(ev.midi, S.piece.key)}${want}`, GRADE_COLORS.wrong, { grade: 'wrong' });
    sfx('wrong');
  } else if (ev.type === 'octave') {
    // The hand is in the wrong octave (not a one-off microphone slip): say so, kindly.
    S.combo = 0;
    const high = ev.dir > 0;
    flash(`${icon(high ? 'down' : 'up', 18)} One octave too ${high ? 'high' : 'low'}: move your hand ${high ? 'down' : 'up'} to ${noteName(ev.expected, S.piece.key)}`, 'info', 3600);
  } else if (ev.type === 'beat') {
    const dots = $$('#hud-beats i');
    const unit = S.piece.ts.compound ? 1.5 : 1;
    const idx = Math.floor((((ev.beat % S.piece.beatsPer) + S.piece.beatsPer) % S.piece.beatsPer) / unit);
    dots.forEach((d, i) => {
      d.classList.toggle('on', i === idx);
      d.classList.toggle('first', i === 0);
    });
    // Count-in: the number sits in a ring that closes over one beat; "Go!" on beat 1. (The same
    // before a bar played again.)
    const cd = $('#countdown');
    if (ev.rest) {
      // the pause before a bar again's count-in: nothing to count yet
      cd.classList.remove('pulse', 'go');
      cd.innerHTML = '';
    } else if (ev.beat < 0 || ev.lead) {
      cd.style.setProperty('--beat', `${Math.max(0.25, S.session.spb * (S.piece.ts.compound ? 1.5 : 1)).toFixed(3)}s`);
      cd.innerHTML = `<b>${ev.lead || -ev.beat}</b>`;
      cd.classList.remove('pulse', 'go');
      void cd.offsetWidth;
      cd.classList.add('pulse');
    } else if (((ev.beat === 0 && S.session.countIn > 0 && S.session.playMode === 'tempo') || ev.go) && !S.demo) {
      if (S.coachUntil === 'go') hideCoachCard();
      cd.innerHTML = '<b>Go!</b>';
      cd.classList.remove('pulse');
      void cd.offsetWidth;
      cd.classList.add('pulse', 'go');
      clearTimeout(S.goTimer);
      S.goTimer = setTimeout(() => {
        if (cd.classList.contains('go')) cd.innerHTML = '';
        cd.classList.remove('go');
      }, 520);
    } else if (!cd.classList.contains('go')) cd.innerHTML = '';
  } else if (ev.type === 'loop') {
    onLoop(ev);
  } else if (ev.type === 'loop-offer') {
    onLoopOffer(ev);
  } else if (ev.type === 'bar-pass') {
    hideCoachCard();
    flash(`${icon('check', 18)} Bar ${ev.bar}: got it!${ev.learned ? ' Now with the beat.' : ''}`, 'info', 2200);
  } else if (ev.type === 'bar-move-on') {
    hideCoachCard();
    flash(`Let's keep going. Bar ${ev.bar} can wait for next time.`, 'info', 2600);
  } else if (ev.type === 'tempo') {
    $('#hud-bpm').textContent = String(ev.bpm);
  } else if (ev.type === 'finish') {
    // A short flourish across the keys, then the results.
    const result = ev.result;
    const piece = S.piece;
    if (app.listenTestFinish && S.activity && S.activity.listenTest) app.listenTestFinish(result);
    stage.finale();
    clearTimeout(S.finishTimer);
    S.finishTimer = setTimeout(() => {
      if (S.screen === 'play' && S.piece === piece) app.finishPiece(result);
    }, stage.reduced ? 150 : 650);
  }
  const c = $('#hud-combo');
  c.textContent = String(S.combo);
  c.parentElement.classList.toggle('hot', S.combo >= 10);
  if (S.judged) $('#hud-score').textContent = `${Math.round((100 * S.credit) / S.judged)}%`;
}

// A short message in the middle of the status strip.
export function flash(text, kind = '', ms = 2200) {
  const el = $('#feedback-pop');
  el.className = `feedback-pop ${kind}`;
  el.innerHTML = text;
  void el.offsetWidth;
  el.classList.add('show');
  el.style.animationDuration = `${ms}ms`;
}
// (When it has played, drop the class: a hidden screen that is shown again would replay it.)
$('#feedback-pop').addEventListener('animationend', (e) => {
  if (e.target.id === 'feedback-pop') e.target.classList.remove('show');
});

app.flash = flash;

// ---- Pip's card over the falling notes: lesson tips, "let's try bar 3 again", the offer -------
const LOOP_TIPS = [
  'Read the bar during the count-in, before you play.',
  'Slow and steady: every note, right on the beat.',
  'Keep your eyes on the music, not your hands.',
  'Count along out loud.',
];
export function showCoachCard({ eyebrow = '', title = '', text = '', pose = 'hello', actions = '', until = null, ms = 0 } = {}) {
  const el = $('#coach-card');
  clearTimeout(S.coachTimer);
  el.innerHTML = `<div class="cc-pip">${pip(pose, 70)}</div><div class="cc-body">${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ''}<div class="cc-title">${esc(title)}</div>${text ? `<div class="cc-text">${esc(text)}</div>` : ''}</div>${actions ? `<div class="cc-actions">${actions}</div>` : ''}`;
  el.classList.toggle('offer', !!actions);
  el.classList.remove('hidden', 'leave');
  void el.offsetWidth;
  el.classList.add('show');
  S.coachUntil = until;
  placeCoachCard();
  if (ms) S.coachTimer = setTimeout(() => hideCoachCard(), ms);
}
export function hideCoachCard(instant = false) {
  const el = $('#coach-card');
  clearTimeout(S.coachTimer);
  clearTimeout(S.offerTimer);
  S.coachUntil = null;
  if (el.classList.contains('hidden')) return;
  if (instant || stage.reduced) {
    el.classList.add('hidden');
    el.classList.remove('show', 'leave');
    return;
  }
  el.classList.add('leave');
  S.coachTimer = setTimeout(() => {
    el.classList.add('hidden');
    el.classList.remove('show', 'leave');
  }, 200);
}
function placeCoachCard() {
  const el = $('#coach-card');
  const L = stage.L;
  if (!el || !L || !L.fall) return;
  const top = L.fall.h >= 170 ? L.fall.y + 10 : Math.max(0, L.kb.y - el.offsetHeight - 12);
  el.style.top = `${Math.round(top)}px`;
}
function esc(t) {
  return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

// A bar played again: say so kindly, with a short tip (Pip's level tips and a few general ones).
function onLoop(ev) {
  const act = S.activity || {};
  const n = ev.attempt || 2;
  const lv = act.level ?? S.piece.level ?? coach.level;
  const tips = [...LOOP_TIPS, coach.tipFor(lv, n)].filter(Boolean);
  const tip = tips[(ev.bar + n) % tips.length];
  S.combo = 0;
  if (ev.mode === 'wait' && !ev.learning) {
    // Wait mode: the app plays the bar first, counts the student in, then waits for its notes.
    const want = ev.expected && ev.expected.length ? noteName(ev.expected[0], S.piece.key) : '';
    showCoachCard({ eyebrow: `Bar ${ev.bar} · try ${n}`, title: `Let's try bar ${ev.bar} again`, text: `Listen first, then I'll count you in${want ? ` - start on ${want}` : ''}. ${tip}`, pose: 'listen', until: 'go' });
    resetTicks();
    playBar(ev.bar);
    return;
  }
  if (ev.learning) {
    showCoachCard({ eyebrow: `Bar ${ev.bar} · learn it`, title: `Bar ${ev.bar}, step by step`, text: "I'll count you in, then wait for each note. Then we go on with the beat.", pose: 'think', until: 'go' });
    return;
  }
  const title = ev.slowed ? `Bar ${ev.bar} again, a bit slower` : `Let's try bar ${ev.bar} again`;
  showCoachCard({ eyebrow: `Bar ${ev.bar} · try ${n}`, title, text: tip, pose: ev.slowed ? 'think' : 'hello', until: 'go' });
  resetTicks();
  stage.clearFx && stage.clearFx();
}

// After a few tries: slower, step by step, or keep going. Hands-free: slower on its own.
function onLoopOffer(ev) {
  const actions = `<button class="btn btn-primary" data-loop="slower">${icon('metronome', 20)} Slower</button><button class="btn" data-loop="learn">${icon('hourglass', 20)} Step by step</button><button class="btn btn-ghost" data-loop="continue">Keep going ${icon('chevron', 18)}</button>`;
  showCoachCard({ eyebrow: `Bar ${ev.bar} · ${ev.tries} tries`, title: `Bar ${ev.bar} is a tricky one!`, text: 'Shall we play it slower, or learn it step by step?', pose: 'think', actions });
  clearTimeout(S.offerTimer);
  if (ev.played && coach.settings.autoAdvance !== false) {
    let left = 10;
    const tick = () => {
      const b = $('#coach-card [data-loop="slower"]');
      if (!b || !S.session || !S.session.offer) return;
      if (left <= 0) return chooseLoop('slower');
      b.innerHTML = `${icon('metronome', 20)} Slower (${left})`;
      left--;
      S.offerTimer = setTimeout(tick, 1000);
    };
    S.offerTimer = setTimeout(tick, 1500);
  }
}
function chooseLoop(choice) {
  clearTimeout(S.offerTimer);
  const s = S.session;
  if (!s || !s.offer) return;
  hideCoachCard(true);
  resetTicks();
  s.chooseLoop(choice);
}
$('#coach-card').addEventListener('click', (e) => {
  const b = e.target.closest('[data-loop]');
  if (!b) return;
  sfx('tap');
  chooseLoop(b.dataset.loop);
});

// Play one bar to the student (wait mode, after several wrong tries), holding the lesson meanwhile.
function playBar(bar) {
  const s = S.session;
  const piece = S.piece;
  if (!s || !piece || typeof audio.playDemo !== 'function' || !audio.ctx) return;
  const from = s.barStart(bar);
  const to = bar * s.beatsPerBar;
  const events = (piece.events || []).filter((e) => e.beat >= from - 1e-6 && e.beat < to - 1e-6).map((e) => ({ ...e, beat: e.beat - from, tieNext: null }));
  if (!events.some((e) => !e.rest)) return;
  stopBarDemo();
  s.hold();
  const h = audio.playDemo({ ...piece, events, notes: [], totalBeats: to - from }, { startAt: audio.ctx.currentTime + 0.35, bpm: s.bpm });
  S.barDemo = h;
  const done = () => {
    if (S.barDemo !== h) return;
    S.barDemo = null;
    if (S.session === s && !s.finished) s.release();
    setTimeout(() => S.coachUntil == null && hideCoachCard(), 1200);
  };
  const ms = (to - from) * s.spb * 1000 + 900;
  if (h && h.done) Promise.race([h.done, new Promise((r) => setTimeout(r, ms + 2500))]).then(() => setTimeout(done, 150));
  else setTimeout(done, ms);
}
function stopBarDemo() {
  const h = S.barDemo;
  S.barDemo = null;
  if (h && typeof h.stop === 'function') h.stop();
}

function comboFlash(n) {
  flash(`${icon('flame', 20)} ${n} in a row!`);
  const c = $('#hud-combo').parentElement;
  c.classList.remove('bump');
  void c.offsetWidth;
  c.classList.add('bump');
}

// Audio events -> session
audio.on('noteon', (ev) => {
  if (S.free) {
    // the same key struck again while it still sounds: its previous bar ends here (otherwise the
    // key's one note-off would close only the newest bar and the older one would stay lit)
    for (let i = S.history.length - 1; i >= 0; i--)
      if (S.history[i].midi === ev.midi && S.history[i].off === null) S.history[i].off = ev.time;
    S.history.push({ midi: ev.midi, on: ev.time, off: null });
    if (S.history.length > 400) S.history.shift();
    return;
  }
  if (S.prep) {
    prepNote(ev);
    return;
  }
  if (!S.session || S.demo || !S.piece) return;
  if (S.piece.rhythmOnly) {
    // Rhythm drills: any key counts as a tap. Use notes, not raw onsets (speech and claps
    // make onsets), and treat the notes of one chord as a single tap.
    if (ev.time - S.lastTap < 0.08) return;
    S.lastTap = ev.time;
    S.session.noteOn(0, ev.time, { anyPitch: true, confidence: ev.confidence ?? 1 });
    return;
  }
  // (a detection the session ignores as a ghost - a partial, a low-confidence double - is not a
  // key strike: its key stays dark)
  S.ghostKeys.delete(ev.midi);
  if (!S.session.noteOn(ev.midi, ev.time, { confidence: ev.confidence ?? 1 }) && S.session.lastIgnore === 'ghost') S.ghostKeys.add(ev.midi);
});
audio.on('noteoff', (ev) => {
  S.ghostKeys.delete(ev.midi);
  if (!S.free) return;
  for (let i = S.history.length - 1; i >= 0; i--)
    if (S.history[i].midi === ev.midi && S.history[i].off === null) {
      S.history[i].off = ev.time;
      break;
    }
});

// Mic indicator: live level bars; "Not listening" while Maestro itself makes sound.
let micHeld = false;
let heldWhy = '';
audio.on('hold', (ev) => {
  micHeld = !!(ev && ev.held);
  const r = ev && ev.reasons ? [...(ev.reasons instanceof Map ? ev.reasons.keys() : ev.reasons)].map(String) : [];
  heldWhy = r.some((x) => x.includes('voice')) ? 'talk' : r.some((x) => x.includes('demo')) ? 'play' : '';
});
const LV_SHAPE = [0.55, 1, 0.8, 0.4];
function micDot() {
  const md = $('#mic-dot');
  const lvl = Math.min(1, audio.level * 8);
  const on = audio.micOn;
  md.classList.toggle('on', on && !micHeld && !listenDown);
  md.classList.toggle('held', on && micHeld && !listenDown);
  md.classList.toggle('lost', !!listenDown);
  const compact = stage.w <= 640;
  let label = 'Listening';
  if (listenDown) label = compact ? 'Mic lost' : 'Mic stopped · tap to check';
  else if (!on) label = audio.midiOn ? 'MIDI' : compact ? 'Touch' : 'On-screen keys';
  else if (micHeld) {
    if (compact) label = 'Paused';
    else if (heldWhy === 'talk') label = 'Not listening while I talk';
    else if (heldWhy === 'play') label = 'Not listening while I play';
    else label = 'Listening paused';
  }
  const lab = md.querySelector('.mic-label');
  if (lab.textContent !== label) lab.textContent = label;
  const bars = md.querySelectorAll('.lv i');
  bars.forEach((b, i) => (b.style.height = `${Math.round(4 + (on && !micHeld ? lvl : 0) * 12 * LV_SHAPE[i])}px`));
  md.style.setProperty('--lvl', lvl.toFixed(2));
  audio.level *= 0.9;
}

// ---- listening health -----------------------------------------------------------------------
// If iOS stops the audio engine or the microphone mid-lesson (a call, Siri, another app, the
// voice), grading would freeze or count misses. Pause instead, and ask for a tap: a tap is what
// lets Safari resume audio and re-open the microphone.
let listenDown = null; // the failed health state, or null
let lostTimer = 0;
let pausedForHealth = false;
function lostReason(ev) {
  const r = `${(ev && ev.reason) || ''} ${(ev && ev.context) || ''} ${(ev && ev.mic) || ''}`.toLowerCase();
  if (/interrupt|suspend|stall|clock|context/.test(r)) return "Something paused the iPad's sound, like a call, Siri or another app. Tap and we'll carry on.";
  return "The microphone stopped sending sound. Tap and I'll switch it back on.";
}
function showLost() {
  if (!listenDown || S.screen !== 'play') return;
  $('#lost-why').textContent = lostReason(listenDown);
  $('#pause-menu').classList.add('hidden');
  $('#listen-lost').classList.remove('hidden');
}
function healthDown(ev) {
  listenDown = ev;
  if (S.screen !== 'play') return;
  if (S.session && !S.session.finished && !S.session.paused && !S.demo) {
    pauseSession();
    pausedForHealth = true;
  }
  clearTimeout(lostTimer);
  // Give automatic recovery a moment unless only a tap can fix it.
  if (ev.needsGesture) showLost();
  else lostTimer = setTimeout(showLost, 1500);
}
function healthUp() {
  clearTimeout(lostTimer);
  const shown = !$('#listen-lost').classList.contains('hidden');
  listenDown = null;
  $('#listen-lost').classList.add('hidden');
  if (S.session?.paused && !S.session.finished && $('#pause-menu').classList.contains('hidden')) {
    if (pausedForHealth) {
      S.session.resume();
      if (shown) flash(S.listenSkipped ? 'On-screen keys ready.' : 'Listening again. Here we go!', 'info', 1800);
    } else if (shown) {
      // A manual pause or backgrounding the app already paused this lesson.
      // Restore the controls hidden by showLost, leaving Resume to the player.
      $('#pause-menu').classList.remove('hidden');
    }
  }
  pausedForHealth = false;
}
audio.on('health', (ev) => {
  if (!ev || ev.reason === 'page-hidden') return; // (leaving the app already pauses the lesson)
  if (ev.ok) healthUp();
  // (micOn turns false the moment the mic dies, so ask whether we *want* the mic.)
  else if ((audio.micWanted && !S.listenSkipped) || /context|clock|stall|interrupt|suspend/.test(`${ev.reason || ''} ${ev.context || ''}`)) healthDown(ev);
});
app.listenLost = (ev) => healthDown({ ...ev, needsGesture: true });
$('#btn-lost-fix').addEventListener('click', async () => {
  const btn = $('#btn-lost-fix');
  // Call recover() inside the tap itself: iOS only resumes audio / opens the mic on a gesture.
  const p = typeof audio.recover === 'function' ? audio.recover() : audio.ensureContext().then(() => ({ ok: true }));
  btn.disabled = true;
  btn.textContent = 'Starting…';
  let h = null;
  try {
    h = await p;
  } catch {
    h = { ok: false };
  }
  btn.disabled = false;
  btn.textContent = 'Tap to start listening again';
  if (!h || h.ok !== false) healthUp();
  else $('#lost-why').textContent = 'Still no sound from the microphone. Try the Listening check, or close and reopen Maestro.';
});
$('#btn-lost-check').addEventListener('click', () => {
  if (app.openDiagnostics) app.openDiagnostics();
});
$('#btn-lost-keys').addEventListener('click', () => {
  S.listenSkipped = true;
  audio.stopMic();
  listenDown = null;
  healthUp();
});
// The mic chip opens the Listening check (pausing the lesson first).
$('#mic-dot').addEventListener('click', () => {
  if (!app.openDiagnostics) return;
  if (S.session && !S.session.finished && !S.session.paused && !S.demo && !S.free) pause();
  app.openDiagnostics();
});

// "Bar 3 · try 2", "Bar 3 · step by step", "Bar 3 · 3 tries" (while offering help).
function loopLabel(li) {
  if (li.learning) return `Bar ${li.bar} · step by step`;
  if (li.held) return `Bar ${li.bar} · ${li.attempt} tries`;
  return `Bar ${li.bar} · try ${li.attempt}${li.slowed ? ' · slower' : ''}`;
}

function barProgress(shown) {
  const s = S.session;
  const p = S.piece;
  if (!s || !p) return;
  const total = p.measures || Math.ceil(p.totalBeats / p.beatsPer);
  const beat = Math.max(0, s.beat);
  const bar = Math.min(total, Math.floor(beat / p.beatsPer) + 1);
  const li = s.loopInfo;
  const fill = Math.max(0, shown ?? s.beat); // (glides back with the view)
  let label = stage.w < 370 ? `${bar} / ${total}` : `Bar ${bar} of ${total}`;
  if (li) label = stage.w < 760 ? `Bar ${li.bar} · ${li.attempt}` : loopLabel(li);
  else if (s.beat < 0) label = `${total} bar${total === 1 ? '' : 's'}`;
  $('#status-strip .bar-prog').classList.toggle('looping', !!li);
  const el = $('#bar-label');
  if (el.textContent !== label) el.textContent = label;
  $('#bar-fill').style.width = `${Math.max(0, Math.min(100, (100 * fill) / Math.max(1, p.totalBeats)))}%`;
}

// The bar band on the staff: the bar that is going to be played again is marked while it is still
// being played ("again next"), and the same band stays through the jump back. It fades in and out.
const BAND_MS = 300;
function bandState(s, li, now) {
  const risk = s.riskBar;
  const src = risk || li;
  const cur = S.band;
  if (src) {
    const b = { bar: src.bar, from: src.from, to: src.to, label: risk ? `Bar ${risk.bar} · again next` : loopLabel(li) };
    S.band = cur && cur.bar === b.bar ? Object.assign(cur, b, { seen: now }) : { ...b, since: now, seen: now };
    return { from: b.from, to: b.to, label: b.label, a: Math.min(1, (now - S.band.since) / BAND_MS) };
  }
  if (!cur) return null;
  const gone = (now - cur.seen) / BAND_MS;
  if (gone >= 1) {
    S.band = null;
    return null;
  }
  return { from: cur.from, to: cur.to, label: cur.label, a: Math.min(1, (now - cur.since) / BAND_MS) * (1 - gone) };
}

const glide = new ViewGlide();
let glideFor = null;

export function loop() {
  cancelAnimationFrame(S.raf);
  let lastStrip = -1;
  const frame = () => {
    S.raf = requestAnimationFrame(frame);
    if (S.screen !== 'play') return;
    if (stage.L && stage.L.strip && stage.L.strip.y !== lastStrip) {
      lastStrip = stage.L.strip.y;
      placeStrip();
    }
    if (S.free) return drawFree();
    if (S.prep) return drawPrep();
    const s = S.session;
    if (!s) return;
    s.update();
    recorder.sync();
    scheduleTicks();
    const expected = s.expectedNotes(1);
    const expKey = expected.map((n) => n.midi).join(',');
    if (expKey !== S.expKey) {
      S.expKey = expKey; // (the listener runs in a worker: only tell it about changes)
      audio.setExpected(expected.map((n) => n.midi));
    }
    const hints = new Map();
    const soon = s.playMode === 'wait' ? expected : expected.filter((n) => n.beat - s.beat < 0.6);
    for (const n of soon) hints.set(n.midi, n.hand);
    const heard = new Map();
    const nowP = performance.now();
    for (const [m] of audio.heard) {
      if (S.ghostKeys.has(m)) continue;
      const lk = S.lastKind.get(m);
      heard.set(m, lk && nowP - lk.t < 1500 ? lk : { kind: 'neutral' });
    }
    // The demo is a model to copy. Light its sounding keys, without
    // feeding synthetic events into the listener or showing missed notes.
    if (S.demo) {
      for (const e of S.piece.events) {
        if (e.beat > s.beat) break;
        if (e.rest || s.beat >= e.beat + e.dur) continue;
        for (const m of e.midis) heard.set(m, { kind: 'demo', hand: e.hand });
      }
    }
    const waitEvents = new Set();
    const waiting = s.playMode === 'wait';
    if (waiting && s.waitGroup) for (const n of s.waitGroup.notes) waitEvents.add(n.eventId);
    const li = s.loopInfo;
    const now = audio.now();
    // The view glides back when the playhead jumps back (a bar played again); the notes before the
    // cleared bar fade as it goes.
    if (glideFor !== s) {
      glide.reset();
      glideFor = s;
    }
    const wall = performance.now();
    const view = glide.update(s.beat, wall, { instant: stage.reduced });
    const before = (beat) => s.clearBefore != null && beat < s.clearBefore; // (in the cleared stretch)
    const wrongMarks = s.wrong
      .filter((w) => now - w.t < 2.5 && !(before(w.beat) && view.fade <= 0.01))
      .map((w) => ({ ...w, age: now - w.t, fade: before(w.beat) ? view.fade : 1 }));
    stage.draw({
      nowBeat: view.beat,
      pulseBeat: s.beat,
      hideBefore: s.clearBefore,
      fadeBefore: view.fade,
      status: S.demo ? null : s.status,
      demo: S.demo,
      hints,
      heard,
      waitMode: waiting,
      waitEvents,
      wrongMarks,
      loopBar: bandState(s, li, wall),
      lookaheadSec: coach.settings.lookaheadSec,
      timingMeter: !waiting && !S.piece.waitOnly && !S.demo ? { profile: s.profile, recent: S.timingRecent, last: S.timingLast } : null,
      streak: S.demo ? 0 : S.combo,
      guide: S.demo ? null : guideDrawState(S.piece, S.activity || {}, s.beat, hints),
    });
    micDot();
    barProgress(view.beat);
  };
  S.raf = requestAnimationFrame(frame);
}

// Getting ready: the piece waits at the start of the count-in while the keyboard shows the
// hand position.
function drawPrep() {
  const heard = new Map();
  for (const [m] of audio.heard) heard.set(m, { kind: 'neutral' });
  stage.draw({
    nowBeat: -S.piece.beatsPer,
    status: new Map(),
    hints: new Map(),
    heard,
    prep: prepDrawState(),
    lookaheadSec: coach.settings.lookaheadSec,
  });
  micDot();
  const total = S.piece.measures || Math.ceil(S.piece.totalBeats / S.piece.beatsPer);
  const label = `${total} bar${total === 1 ? '' : 's'}`;
  const el = $('#bar-label');
  if (el.textContent !== label) el.textContent = label;
  $('#bar-fill').style.width = '0%';
}

export function stopPlay(keepScreen) {
  recorder.discard();
  clearTimeout(lostTimer);
  listenDown = null;
  pausedForHealth = false;
  $('#listen-lost').classList.add('hidden');
  releaseInputs();
  S.free = false;
  cancelPrep();
  stopBarDemo();
  hideCoachCard(true);
  S.expKey = null;
  S.band = null;
  S.ghostKeys.clear();
  cancelAnimationFrame(S.raf);
  clearTimeout(S.autoTimer);
  if (S.session) S.session.finished = true;
  S.session = null;
  audio.setExpected([]);
  audio.setRange(null);
  cancelDemo();
  stage.clearFx();
  if (audio.synth) audio.synth.stopAll();
  clearTimeout(S.finishTimer);
  clearTimeout(S.goTimer);
  $('#countdown').innerHTML = '';
  $('#countdown').classList.remove('go', 'pulse');
  $('#feedback-pop').classList.remove('show');
  if (!keepScreen) releaseWakeLock();
}
app.stopPlay = stopPlay;

// ---- HUD controls -------------------------------------------------------------------------
$('#btn-exit').addEventListener('click', () => {
  sfx('tap');
  stopPlay();
  show('home');
});
function pauseSession() {
  releaseInputs();
  resetTicks();
  S.session.pause();
  recorder.sync();
}
function pause() {
  if (!S.session || S.free || S.session.finished || S.demo) return;
  pauseSession();
  fillViewMenu();
  $('#pause-menu').classList.remove('hidden');
  sfx('tap');
}
$('#btn-pause').addEventListener('click', pause);
$('#btn-resume').addEventListener('click', () => {
  $('#pause-menu').classList.add('hidden');
  S.session.resume();
});
$('#btn-restart').addEventListener('click', () => restartPiece(S.session.mode));
$('#btn-skip').addEventListener('click', () => {
  $('#pause-menu').classList.add('hidden');
  const act = S.activity;
  if (act && act.placement) {
    // Skipping a placement test counts as not being able to play it.
    S.session.finished = true;
    app.finishPiece({ ...S.session.result(), score: 0 });
  } else if (act && !act.plan && !act.keyFlow && (act.free || act.kind === 'song' || act.kind === 'import')) {
    stopPlay();
    show(act.kind === 'song' || act.kind === 'import' ? 'songs' : 'home');
  } else {
    coach.skip(act, S.piece);
    const next = coach.nextActivity();
    // Skipping the last step of a key practice from the Keys section goes back there.
    if (act && act.keyFlow && act.free && !(next && next.keyFlow)) {
      stopPlay();
      show('practice');
    } else runActivity(next);
  }
});
$('#btn-quit').addEventListener('click', () => {
  $('#pause-menu').classList.add('hidden');
  stopPlay();
  show('home');
});
$('#btn-mode').addEventListener('click', () => {
  if (S.demo || (!S.session && !S.prep) || S.piece.waitOnly) return;
  const mode = (S.prep || S.session).mode === 'wait' ? 'tempo' : 'wait';
  sfx('toggle', { on: mode === 'wait' });
  if (S.prep) {
    S.prep.mode = mode;
    resetHud(mode, { ready: true });
  } else startSession(mode);
});
function changeTempo(d) {
  if (!S.piece) return;
  S.piece.bpm = Math.max(30, Math.min(200, S.piece.bpm + d));
  sfx('tap');
  if (S.prep) resetHud(S.prep.mode, { ready: true });
  else startSession(S.session?.mode || 'tempo');
}
$('#btn-tempo-down').addEventListener('click', () => changeTempo(-5));
$('#btn-tempo-up').addEventListener('click', () => changeTempo(5));

// Demo ("Listen" / "Hear it first"): the piano plays the piece while the playhead moves. The
// engine schedules with lookahead and keeps the mic held until the sound has decayed.
function setDemo(on) {
  S.demo = on;
  const btn = $('#btn-listen');
  btn.innerHTML = on ? `${icon('close', 20)}<span>Stop</span>` : `${icon('speaker', 22)}<span>Listen</span>`;
  btn.title = on ? 'Stop the demo' : 'Hear how it should sound';
  btn.setAttribute('aria-label', btn.title);
  for (const el of $$('#btn-pause, #btn-mode, #btn-tempo-down, #btn-tempo-up')) el.disabled = on;
}

let demoRequest = 0;
async function startDemo(mode = S.prep?.mode || S.session?.mode || S.activity?.mode || 'tempo') {
  const piece = S.piece;
  if (!piece || S.demo) return;
  stopVoice();
  stopPlay(true);
  setDemo(true);
  const request = demoRequest;
  S.demoMode = mode;
  try {
    await audio.ensureContext();
  } catch {
    if (request === demoRequest) {
      cancelDemo();
      restartPiece(mode);
      flash('Sound unavailable. Check your audio settings.', 'info');
    }
    return;
  }
  if (request !== demoRequest || S.screen !== 'play') return;
  startSession('tempo', { demo: true });
  const s = S.session;
  S.demoHandle = audio.playDemo(piece, { timeOfBeat: (b) => s.timeOfBeat(b) });
  flash(`${icon('speaker', 18)} Listen first…`, 'info', 3000);
}
app.startDemo = startDemo;

function cancelDemo() {
  demoRequest++;
  S.demoHandle?.stop();
  S.demoHandle = null;
  if (S.demo) setDemo(false);
}

$('#btn-listen').addEventListener('click', () => {
  sfx('tap');
  if (!S.demo) return startDemo();
  cancelDemo();
  restartPiece(S.demoMode);
});

async function endDemo() {
  const h = S.demoHandle;
  if (!h) return;
  await Promise.race([h.done, new Promise((resolve) => setTimeout(resolve, 2500))]);
  // Stopping or leaving mid-tail must never restart a different exercise.
  if (S.demoHandle !== h || S.screen !== 'play') return;
  cancelDemo();
  startSession(S.demoMode);
}

// Display options live in the pause sheet.
function fillViewMenu() {
  const level = S.activity ? S.activity.level ?? 1 : coach.level;
  const opts = stageOptions(level);
  for (const el of $$('#view-menu [data-opt]')) {
    const k = el.dataset.opt;
    if (el.type === 'checkbox') el.checked = k in opts ? !!opts[k] : !!coach.settings[k];
    else el.value = coach.settings[k];
  }
}
$('#view-menu').addEventListener('change', (e) => {
  const k = e.target.dataset.opt;
  if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  coach.setSetting(k, v);
  if (k === 'repeatBars' && S.session && !S.demo) {
    const s = S.session;
    s.barLoop = !!v && wantsBarLoop(S.activity);
    // (switched on mid-piece: only bars from here on are judged)
    if (s.barLoop) s.barChecked = Math.max(s.barChecked, s.barOf(Math.max(0, s.beat)) - 1);
  }
  stage.setOptions(stageOptions(S.activity ? S.activity.level ?? 1 : coach.level));
  resizeStage();
});

// ---- input: on-screen keys and computer keyboard --------------------------------------------
// A physical key and several fingertips may all hold the same piano key.
// Start it once, and damp it only after the last holder lifts.
const inputs = new Map(); // pointerId or keyboard code -> pitch (null when sliding outside)
const voices = new Map(); // pitch -> shared press
function moveInput(id, midi, velocity = 0.7) {
  const prev = inputs.get(id);
  if (prev === midi) return;
  inputs.set(id, midi);
  const old = voices.get(prev);
  if (old && --old.holders === 0) {
    voices.delete(prev);
    if (old.sounding) audio.noteOff(prev, audio.now(), 'touch');
  }
  if (midi == null) return;
  const current = voices.get(midi);
  if (current) {
    current.holders++;
    return;
  }
  const press = { holders: 1, sounding: false };
  voices.set(midi, press);
  const strike = () => {
    // A tap may have ended while Safari was waking the audio context.
    if (voices.get(midi) !== press) return;
    press.sounding = true;
    audio.noteOn(midi, audio.now(), velocity, 'touch');
  };
  if (audio.ctx?.state === 'running') strike();
  else audio.ensureContext().then(strike, () => {
    if (voices.get(midi) === press) flash('Check your audio settings.', 'info');
  });
}

function releaseInput(id) {
  if (!inputs.has(id)) return;
  moveInput(id, null);
  inputs.delete(id);
}
function releaseInputs() {
  for (const id of inputs.keys()) releaseInput(id);
}
function canPlay() {
  return S.screen === 'play' && !S.demo && (S.free || S.prep || (S.session && !S.session.finished && !S.session.paused));
}
function pointerKey(e) {
  const rect = e.currentTarget.getBoundingClientRect();
  return stage.keyAt(e.clientX - rect.left, e.clientY - rect.top);
}
function velocity(e) {
  // A mouse or touch screen without pressure support reports 0.5.
  return e.pressure > 0 ? 0.4 + e.pressure * 0.6 : 0.7;
}
const canvas = $('#stage');
canvas.addEventListener('pointerdown', (e) => {
  if (!canPlay() || e.button !== 0) return;
  const midi = pointerKey(e);
  if (midi == null) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  moveInput(e.pointerId, midi, velocity(e));
});
canvas.addEventListener('pointermove', (e) => {
  if (!inputs.has(e.pointerId)) return;
  if (!canPlay()) return releaseInput(e.pointerId);
  moveInput(e.pointerId, pointerKey(e), velocity(e));
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, (e) => releaseInput(e.pointerId));
}

const KEYMAP = { a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66, g: 67, y: 68, h: 69, u: 70, j: 71, k: 72, o: 73, l: 74, p: 75, ';': 76 };
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !canPlay()) return;
  if (e.target.closest?.('input, select, textarea, [contenteditable]')) return;
  if (e.key === ' ' && !S.free && !e.target.closest?.('button')) {
    e.preventDefault();
    pause();
    return;
  }
  const base = KEYMAP[e.key.toLowerCase()];
  if (base == null) return;
  moveInput(e.code || e.key.toLowerCase(), base + (e.shiftKey ? -12 : 0));
});
window.addEventListener('keyup', (e) => releaseInput(e.code || e.key.toLowerCase()));
window.addEventListener('blur', releaseInputs);

window.addEventListener('resize', () => {
  if (S.screen !== 'play') return;
  resizeStage();
  if (S.free) renderRange();
});

// ---- free play ----------------------------------------------------------------------------
// The full 88-key overview tracks a real piano. Zoom to playable keys for
// touch, keeping middle C visible on either side of the phone breakpoint.
let overview = false;
let octave = 4;
function renderRange() {
  const wide = stage.w >= 600;
  octave = Math.max(1, Math.min(wide ? 6 : 7, octave));
  const low = octave === 1 ? 21 : (octave + 1) * 12;
  const high = Math.min(108, (octave + (wide ? 3 : 2)) * 12);
  const zoom = $('#free-zoom');
  const label = overview ? '88 keys' : `${noteName(low)}–${noteName(high)}`;
  const action = overview ? 'Zoom in' : 'Show all keys';
  zoom.innerHTML = `${icon('pianokeys', 19)}${label}`;
  zoom.title = action;
  zoom.setAttribute('aria-label', `${label}. ${action}`);
  $('#free-lower').disabled = !overview && low === 21;
  $('#free-higher').disabled = !overview && high === 108;
  stage.setRange(overview ? [21, 108] : [low, high]);
}
function changeRange(step) {
  releaseInputs();
  if (step === 0) overview = !overview;
  else {
    overview = false;
    octave += step;
  }
  renderRange();
  sfx('tap');
}
$('#free-lower').innerHTML = icon('back', 20);
$('#free-higher').innerHTML = icon('fwd', 20);
$('#free-lower').addEventListener('click', () => changeRange(-1));
$('#free-higher').addEventListener('click', () => changeRange(1));
$('#free-zoom').addEventListener('click', () => changeRange(0));

export function startFreePlay() {
  app.withListening(() => {
    stopPlay(true);
    S.free = true;
    $('#pause-menu').classList.add('hidden');
    $('#results').classList.add('hidden');
    $('#screen-play').classList.add('free');
    $('#screen-play').classList.remove('placement');
    S.piece = null;
    S.activity = null;
    S.history = [];
    show('play');
    $('#free-range').classList.remove('hidden');
    $('#btn-pause').classList.add('hidden');
    stage.setOptions({ showStaff: false, showFalling: true, showHints: false, showNames: true, noteColors: true });
    stage.setPiece(null, [21, 108]);
    resizeStage();
    overview = audio.micOn || audio.midiOn;
    octave = stage.w >= 600 ? 3 : 4;
    renderRange();
    $('#hud-title').textContent = 'Free play';
    $('#hud-sub').textContent = 'Tap the range to zoom.';
    $('#hud-progress').classList.add('hidden');
    $('#hud-bpm').textContent = '';
    $('#hud-beats').innerHTML = '';
    $('#results').classList.add('hidden');
    $('#free-display').classList.remove('hidden');
    $('#free-display')._html = '';
    audio.setExpected([]);
    acquireWakeLock();
    loop();
  });
}
app.startFreePlay = startFreePlay;

const IDLE = `<div class="fd-idle">${pip('listen', 110)}<div class="bubble tail-left">Play a note or a chord</div></div>`;
function drawFree() {
  const heard = new Map();
  for (const [m] of audio.heard) heard.set(m, { kind: 'neutral' });
  const now = audio.now();
  // (a bar still open after 12 s lost its note-off: close it rather than let it stay lit)
  for (const n of S.history) if (n.off === null && now - n.on > 12) n.off = now;
  S.history = S.history.filter((n) => !n.off || now - n.off < 6);
  stage.draw({ nowBeat: 0, heard, history: S.history, nowSec: now });
  const notes = [...audio.heard.keys()].sort((a, b) => a - b);
  const el = $('#free-display');
  const chord = chordName(notes);
  const html = notes.length
    ? `<div class="fd-notes">${notes.map((m) => noteName(m, new Key(0))).join(' · ')}</div>${chord ? `<div class="fd-chord">${chord}</div>` : ''}`
    : IDLE;
  if (el._html !== html) {
    el.innerHTML = html;
    el._html = html;
  }
  micDot();
}

// ---- keep the screen awake ------------------------------------------------------------------
async function acquireWakeLock() {
  try {
    if ('wakeLock' in navigator && !S.wakeLock) {
      S.wakeLock = await navigator.wakeLock.request('screen');
      S.wakeLock.addEventListener('release', () => (S.wakeLock = null));
    }
  } catch {
    /* not supported / denied */
  }
}
function releaseWakeLock() {
  if (S.wakeLock) S.wakeLock.release().catch(() => {});
  S.wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (S.screen === 'play') acquireWakeLock();
    if (audio.ctx && audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {});
  } else {
    releaseInputs();
    if (S.demo) {
      cancelDemo();
      restartPiece(S.demoMode);
    }
    if (S.session && !S.session.finished && !S.session.paused && !S.free) {
      pauseSession();
      fillViewMenu();
      $('#pause-menu').classList.remove('hidden');
    }
  }
});

screen('play', {
  enter() {
    requestAnimationFrame(() => resizeStage());
  },
});
