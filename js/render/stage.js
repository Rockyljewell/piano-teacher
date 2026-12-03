// The play surface: a scrolling grand staff with a fixed playhead (top), falling notes (middle,
// beginner levels) and a piano keyboard (bottom), all moving on one shared musical clock.
//
// Drawn in ink on paper. One accent colour means "right now / correct": the playhead, the notes
// due in wait mode, every note played right (on the staff and on the key), the key to start on.
// Grading lives on the notation itself: a note played right turns accent; a note played early or
// late also gets a hairline to where it was really played; a missed note greys out with a slash;
// a wrong note leaves a cross-shaped notehead at the pitch that sounded.
import { GLYPHS } from './glyphs.js';
import { diatonic, isBlack, STEP_NAMES, noteName } from '../music/theory.js';

const PATHS = {};
function glyph(name) {
  if (!PATHS[name]) PATHS[name] = new Path2D(GLYPHS[name].d);
  return PATHS[name];
}

export const COLORS = {
  paper: '#F6F5F1',
  key: '#FCFBF8', // white keys: a touch lighter than the page
  ink: '#101110',
  ink2: '#4A4B46', // secondary text (8.3:1 on paper)
  ink3: '#6A6B65', // small text and marks that must still read (5.1:1 on paper)
  mute: '#85857E', // missed notes and other things that are over (3.4:1: a graphic, always with a slash)
  rule: 'rgba(16,17,16,0.16)',
  hair: 'rgba(16,17,16,0.08)',
  tint: '#E9E8E2', // keys in the hand position, notes heard that were not asked for
  accent: '#147A45', // right now / correct (4.9:1 on paper)
  accentSoft: 'rgba(20,122,69,0.12)',
  playhead: '#147A45',
  bg: '#F6F5F1',
  font: '"Archivo", system-ui, sans-serif',
  fontMono: '"IBM Plex Mono", ui-monospace, Menlo, monospace',
};

// Kept for callers that still ask for a colour per pitch: everything is ink now (pitch is shown
// by the staff position and the note name, never by colour).
export const LETTER_COLORS = { C: [COLORS.ink, COLORS.ink], D: [COLORS.ink, COLORS.ink], E: [COLORS.ink, COLORS.ink], F: [COLORS.ink, COLORS.ink], G: [COLORS.ink, COLORS.ink], A: [COLORS.ink, COLORS.ink], B: [COLORS.ink, COLORS.ink] };
export const NOTE_COLORS = Array(12).fill(COLORS.ink);
export function noteColor() {
  return COLORS.ink;
}
export function noteEdge() {
  return COLORS.ink;
}

// Staff geometry in diatonic steps (C4 = 28).
const STAFF = {
  treble: { top: 38, bottom: 30, middle: 34 },
  bass: { top: 26, bottom: 18, middle: 22 },
  rhythm: { top: 34, bottom: 34, middle: 34 },
};
const SHARP_POS = { treble: [38, 35, 39, 36, 33, 37, 34], bass: [24, 21, 25, 22, 19, 23, 20] };
const FLAT_POS = { treble: [34, 37, 33, 36, 32, 35, 31], bass: [20, 23, 19, 22, 18, 21, 17] };

function baseDuration(dur, tuplet) {
  if (tuplet) return { base: dur * 1.5, dots: 0 };
  const eps = 1e-6;
  for (const b of [4, 2, 1, 0.5, 0.25, 0.125]) {
    if (Math.abs(dur - b) < eps) return { base: b, dots: 0 };
    if (Math.abs(dur - b * 1.5) < eps) return { base: b, dots: 1 };
  }
  return { base: dur >= 4 ? 4 : dur >= 2 ? 2 : dur >= 1 ? 1 : dur >= 0.5 ? 0.5 : 0.25, dots: 0 };
}

const mono = (px, w = 500) => `${w} ${px}px ${COLORS.fontMono}`;
const sans = (px, w = 700) => `${w} ${px}px ${COLORS.font}`;

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.piece = null;
    this.layout = null;
    this.opts = { showStaff: true, showFalling: true, showNames: false, showFingers: true, showHints: true, noteColors: false, preview: false, minKeyW: 0 };
    // A phone keyboard: white keys never narrower than opts.minKeyW. When the range doesn't fit,
    // the keyboard shows a window of it (viewN white keys from white index viewStart) that glides
    // to follow the notes coming up; a minimap above the keys shows the whole range and can be
    // tapped or dragged to move the window (that pauses the following for a few seconds).
    this.windowed = false;
    this.viewN = 0;
    this.viewStart = 0;
    this.viewTarget = 0;
    this.manualUntil = 0;
    this._viewT = 0;
    this.keyFlash = new Map(); // midi -> {t0, good}: a key played right holds its accent, then fades
    this.particles = [];
    this.chips = [];
    this.rings = [];
    this.landed = new Map(); // note id -> time it was hit
    this._pulse = 0; // 1 on the beat, decaying to 0 before the next one
    this._downbeat = false;
    this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // Override any of COLORS.
  setTheme(colors) {
    Object.assign(COLORS, colors);
  }

  // ---- effects ------------------------------------------------------------------------------
  clearFx() {
    this.particles = [];
    this.chips = [];
    this.rings = [];
    this.landed.clear();
    this.keyFlash.clear();
  }

  // A note was played right: its key holds the accent for a moment (the falling block, if any,
  // turns accent through state.status).
  land(note) {
    if (!this.keys || !this.L) return;
    const now = performance.now();
    this.landed.set(note.id, now);
    if (this.landed.size > 64) this.landed.delete(this.landed.keys().next().value);
    this.keyFlash.set(note.midi, { t0: now, good: true });
  }

  // A note went by unplayed: a short hairline drop above its key (gentle: beginners miss a lot).
  miss(midi) {
    const k = this.keys && this.keys.get(midi);
    if (!k || !this.L) return;
    this.particles.push({ drop: true, x: k.x + k.w / 2, y: this.L.kb.y - 4, w: k.w, t0: performance.now(), life: 420 });
  }

  // Streak milestones: a hairline runs along the top of the keys, left to right.
  sweep() {
    if (!this.L || this.reduced) return;
    this.particles.push({ sweep: true, t0: performance.now(), life: 600 });
  }

  // The piece is over: the keys are underlined in accent from left to right (the take is done).
  finale() {
    if (!this.L || !this.keys) return;
    const now = performance.now();
    const whites = [...this.keys].filter(([, k]) => !k.black);
    const span = this.reduced ? 0 : 420;
    whites.forEach(([, k], i) => {
      this.particles.push({ keyLine: true, x: k.x, w: k.w, t0: now + (span * i) / Math.max(1, whites.length - 1), life: 560 });
    });
  }

  // Hit feedback at a key: no sparks, just the key itself (see land()).
  burst(midi, _color, _count, opts = {}) {
    if (!this.keys || !this.keys.get(midi)) return;
    const f = this.keyFlash.get(midi);
    if (!f || performance.now() - f.t0 > 30) this.keyFlash.set(midi, { t0: performance.now(), good: true, perfect: opts.grade === 'perfect' });
  }

  // A timing label: "Perfect", "Great · 70 ms late", "Early · 150 ms", "Oops · E4". With a
  // staff it is set in small capitals above (or below) the note just played and travels left
  // with the music; otherwise it sits above the key.
  chip(midi, text, _color, opts = {}) {
    if (!this.L) return;
    const now = performance.now();
    // One label per chord: the other notes of the same event don't add their own.
    if (opts.eventId != null && this.chips.some((x) => x.eventId === opts.eventId && now - x.t0 < 400)) return;
    const parts = String(text).split(' · ');
    const c = { midi, main: parts[0], detail: parts.slice(1).join(' · '), grade: opts.grade || 'great', errMs: opts.errMs || 0, t0: now, life: 1400, eventId: opts.eventId };
    const k = this.keys && this.keys.get(midi);
    let anchored = false;
    if (opts.eventId != null && this.piece && this.opts.showStaff && this.L.staff.h > 0) {
      const e = this.piece.events.find((x) => x.id === opts.eventId);
      if (e && e._notes) {
        const n = e._notes.find((x) => x.midi === midi) || e._notes[e._notes.length - 1];
        c.beat = e.beat;
        c.staff = e.staff;
        c.d = n.d;
        anchored = true;
      }
    }
    if (!anchored) {
      if (!k) return;
      c.x = k.x + k.w / 2;
      const same = this.chips.filter((x) => x.x != null && Math.abs(x.x - c.x) < 60 && now - x.t0 < 500).length;
      c.y = this.L.kb.y - 26 - same * 26;
    }
    this.chips.push(c);
    if (this.chips.length > 8) this.chips.shift();
  }

  // A hairline circle opens around a note on the staff that was just played right.
  ring(eventId, midi) {
    if (!this.piece || !this.opts.showStaff || !this.L.staff.h || this.reduced) return;
    const e = this.piece.events.find((x) => x.id === eventId);
    if (!e || !e._notes) return;
    const n = e._notes.find((x) => x.midi === midi) || e._notes[0];
    this.rings.push({ beat: e.beat, staff: e.staff, d: n.d, t0: performance.now(), life: 460 });
  }

  // Global canvas x of a notehead centre at `beat` (staff coordinates live inside the staff area).
  _staffX(beat) {
    const sp = this.sp;
    const hw = GLYPHS.noteheadBlack.w * sp;
    return this.L.staff.x + this.playheadX + (beat - (this._now || 0)) * this.pxPerBeat - sp * 0.59 + hw / 2;
  }

  _drawFx() {
    const ctx = this.ctx;
    const now = performance.now();
    this.particles = this.particles.filter((p) => now - p.t0 < p.life);
    for (const p of this.particles) {
      const k = (now - p.t0) / p.life;
      if (k < 0) continue; // scheduled for later (finale cascade)
      if (p.drop) {
        ctx.globalAlpha = 0.6 * (1 - k);
        ctx.strokeStyle = COLORS.ink3;
        ctx.lineWidth = 1.5;
        const d = 4 + 10 * k;
        ctx.beginPath();
        ctx.moveTo(p.x - p.w * 0.22, p.y - d);
        ctx.lineTo(p.x + p.w * 0.22, p.y - d);
        ctx.stroke();
        ctx.globalAlpha = 1;
        continue;
      }
      if (p.sweep) {
        const { x, w } = this.L.kb;
        const e = 1 - Math.pow(1 - k, 3);
        ctx.fillStyle = COLORS.accent;
        ctx.globalAlpha = 1 - k * k;
        ctx.fillRect(x, this.L.kb.y - 1, w * e, 3);
        ctx.globalAlpha = 1;
        continue;
      }
      if (p.keyLine) {
        const y = this.L.kb.y + this.L.kb.h - 6;
        ctx.globalAlpha = Math.sin(Math.PI * Math.min(1, k * 1.2));
        ctx.fillStyle = COLORS.accent;
        ctx.fillRect(p.x + 3, y, p.w - 6, 3);
        ctx.globalAlpha = 1;
      }
    }
    ctx.globalAlpha = 1;
    if (this.piece && this.opts.showStaff && this.L.staff.h > 0 && this.sp) {
      this.rings = this.rings.filter((r) => now - r.t0 < r.life);
      const card = this.L.staff;
      ctx.save();
      ctx.beginPath();
      ctx.rect(card.x + this.headerW, card.y, card.w - this.headerW, card.h);
      ctx.clip();
      for (const r of this.rings) {
        const k = (now - r.t0) / r.life;
        const e = 1 - Math.pow(1 - k, 2);
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = COLORS.accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(this._staffX(r.beat), card.y + this._y(r.staff, r.d), this.sp * (0.9 + 1.5 * e), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    this.chips = this.chips.filter((c) => now - c.t0 < c.life);
    // Staff labels: one row above the treble staff, one below the bass staff. The newest label is
    // centred on its note; older ones are pushed left so they never overlap.
    const rows = new Map();
    for (const c of this.chips) {
      if (c.beat == null) continue;
      const below = c.staff === 'bass' && this.piece.staves.length > 1;
      const key = below ? 'below' : 'above';
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(c);
    }
    const card = this.L.staff;
    for (const [key, list] of rows) {
      list.sort((a, b) => b.t0 - a.t0);
      let leftLimit = Infinity;
      const topStaff = this.piece.staves[0];
      const botStaff = this.piece.staves[this.piece.staves.length - 1];
      const y = key === 'above' ? card.y + Math.max(this.sp * 1.4, this._y(topStaff, STAFF[topStaff].top) - this.sp * 3.4) : card.y + Math.min(card.h - this.sp * 1.4, this._y(botStaff, STAFF[botStaff].bottom) + this.sp * 3.4);
      for (const c of list) {
        const w = this._chipWidth(c);
        const nx = this._staffX(c.beat);
        let x = nx - w / 2;
        if (x + w > leftLimit - 10) x = leftLimit - 10 - w;
        leftLimit = x;
        if (x < card.x + this.headerW - 10) continue;
        this._drawChip(c, x, y, w, now, nx, card.y + this._y(c.staff, c.d), key === 'above' ? 1 : -1);
      }
    }
    for (const c of this.chips) {
      if (c.beat != null) continue;
      const w = this._chipWidth(c);
      const x = Math.max(8, Math.min(this.w - w - 8, c.x - w / 2));
      const k = (now - c.t0) / c.life;
      this._drawChip(c, x, c.y - 18 * Math.min(1, k * 1.4), w, now, null, null, 0);
    }
    ctx.globalAlpha = 1;
  }

  _chipText(c) {
    const g = c.grade;
    if (g === 'wrong') return { mark: '×', text: [c.main, c.detail].filter(Boolean).join(' · ').replace(/^Oops · /, '') };
    if (g === 'perfect' || g === 'great') return { mark: '', text: c.main };
    // early / late: an arrow that points the way the note was off, and the words ("190 ms late")
    const dir = c.errMs < 0 ? 'early' : 'late';
    return { mark: c.errMs < 0 ? '←' : '→', text: c.detail ? (/early|late/.test(c.detail) ? c.detail : `${c.detail} ${dir}`) : c.main };
  }

  _chipWidth(c) {
    const ctx = this.ctx;
    const { mark, text } = this._chipText(c);
    ctx.font = mono(13, 500);
    return ctx.measureText(`${mark ? `${mark} ` : ''}${text.toUpperCase()}`).width + 4;
  }

  // A label in small mono capitals with a hairline leader down (or up) to its note. Accent when
  // the note was right on time, ink otherwise.
  _drawChip(c, x, y, w, now, noteX, noteY, dir) {
    const ctx = this.ctx;
    const k = (now - c.t0) / c.life;
    const alpha = k > 0.7 ? Math.max(0, 1 - (k - 0.7) / 0.3) : Math.min(1, k / 0.08);
    const { mark, text } = this._chipText(c);
    const good = c.grade === 'perfect' || c.grade === 'great';
    ctx.save();
    ctx.globalAlpha = alpha;
    const col = good ? COLORS.accent : COLORS.ink;
    if (noteX != null && dir) {
      // leader: from the label to just short of the note
      const lx = Math.max(x + 2, Math.min(x + w - 2, noteX));
      const y0 = y + (dir > 0 ? 8 : -12);
      const y1 = noteY - dir * this.sp * 1.3;
      if ((dir > 0 && y1 > y0 + 4) || (dir < 0 && y1 < y0 - 4)) {
        ctx.strokeStyle = COLORS.rule;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lx, y0);
        ctx.lineTo(noteX, y1);
        ctx.stroke();
      }
    }
    ctx.fillStyle = COLORS.paper;
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillRect(x - 3, y - 11, w + 6, 20);
    ctx.globalAlpha = alpha;
    ctx.font = mono(13, 500);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = col;
    ctx.fillText(`${mark ? `${mark} ` : ''}${text.toUpperCase()}`, x + 2, y);
    ctx.restore();
  }

  // Early / late: a hairline ruler centred in the status strip. The accent bracket is the "on the
  // beat" window; ink ticks are the recent notes and the triangle is their average.
  _drawTimingMeter(tm) {
    if (!tm || !tm.profile || this.opts.preview) return;
    const ctx = this.ctx;
    const p = tm.profile;
    // (on a phone the strip is narrow: the ruler alone, without its words)
    const words = this.w >= 600;
    const trackW = words ? Math.max(110, Math.min(200, this.w * 0.18)) : Math.min(110, this.w * 0.28);
    ctx.font = mono(12, 500);
    const recent = (tm.recent || []).filter((r) => performance.now() - r.t < 6000);
    const avg = recent.length ? recent.reduce((a, r) => a + r.errMs, 0) / recent.length : null;
    const avgTxt = avg == null ? 'AVG –' : `AVG ${avg >= 0 ? '+' : '−'}${Math.abs(Math.round(avg))} MS`;
    const wEarly = words ? ctx.measureText('EARLY').width + 12 : 0;
    const wLate = words ? ctx.measureText('LATE').width + 18 : 0;
    const wAvg = words ? ctx.measureText('AVG +000 MS').width : 0;
    const W = wEarly + trackW + (words ? 12 : 0) + wLate + wAvg;
    const H = 30;
    // centred in the status strip, between the microphone and the bar count
    const x0 = (this.w - W) / 2;
    const y0 = this.L.strip.y + (this.L.strip.h - H) / 2;
    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(x0 - 8, y0, W + 16, H);
    const cy = y0 + H / 2;
    let x = x0;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.ink3;
    if (words) ctx.fillText('EARLY', x, cy + 1);
    x += wEarly;
    const tx = x,
      tw = trackW;
    const range = p.ok;
    const X = (ms) => tx + tw / 2 + (Math.max(-range, Math.min(range, ms)) / range) * (tw / 2);
    // ruler
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx, cy + 0.5);
    ctx.lineTo(tx + tw, cy + 0.5);
    for (const f of [-1, -0.5, 0.5, 1]) {
      const xx = Math.round(tx + tw / 2 + (f * tw) / 2) + 0.5;
      ctx.moveTo(xx, cy - 3);
      ctx.lineTo(xx, cy + 4);
    }
    ctx.stroke();
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(Math.round(X(0)) - 1, cy - 8, 2, 16);
    // on-the-beat window
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 2;
    const a = X(-p.perfect),
      b = X(p.perfect);
    ctx.beginPath();
    ctx.moveTo(a, cy - 6);
    ctx.lineTo(a, cy + 6);
    ctx.moveTo(b, cy - 6);
    ctx.lineTo(b, cy + 6);
    ctx.stroke();
    ctx.fillStyle = COLORS.accentSoft;
    ctx.fillRect(a, cy - 6, b - a, 12);
    const now = performance.now();
    recent.slice(-8).forEach((r, i, arr) => {
      const age = (now - r.t) / 6000;
      ctx.globalAlpha = Math.max(0.2, (0.35 + (0.65 * (i + 1)) / arr.length) * (1 - age * 0.7));
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(Math.round(X(r.errMs)) - 1, cy - 5, 2, 10);
    });
    ctx.globalAlpha = 1;
    if (avg != null) {
      const ax = X(avg);
      ctx.fillStyle = Math.abs(avg) <= p.perfect ? COLORS.accent : COLORS.ink;
      ctx.beginPath();
      ctx.moveTo(ax - 5, cy - 13);
      ctx.lineTo(ax + 5, cy - 13);
      ctx.lineTo(ax, cy - 7);
      ctx.closePath();
      ctx.fill();
    }
    if (!words) return;
    x += tw + 12;
    ctx.fillStyle = COLORS.ink3;
    ctx.fillText('LATE', x, cy + 1);
    x += wLate;
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(avgTxt, x, cy + 1);
  }

  resize() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.dpr = dpr;
    this._computeLayout();
  }

  setOptions(o) {
    Object.assign(this.opts, o);
    this._computeLayout();
  }

  setPiece(piece, range) {
    this.piece = piece;
    this.range = range || (piece ? piece.range : [21, 108]);
    if (piece) this._prepareNotation();
    this.manualUntil = 0;
    this._viewFresh = true;
    this._computeLayout();
  }

  setRange(range) {
    this.range = range;
    this._viewFresh = true;
    this._computeLayout();
  }

  // ------------------------------------------------------------------------------------------
  _computeLayout() {
    if (!this.w) return;
    const W = this.w,
      H = this.h;
    const piece = this.piece;
    const showStaff = this.opts.showStaff && piece;
    const pad = 0;
    const short = H < 420; // a phone on its side: the keys get a bigger share of the height
    const stripH = this.opts.preview ? 10 : short ? 32 : 44;
    const whites = this._whiteCount();
    const minW = this.opts.preview ? 0 : this.opts.minKeyW || 0;
    this.windowed = minW > 0 && W / whites < minW;
    this.viewN = this.windowed ? Math.max(7, Math.floor(W / minW)) : whites;
    const keyW = (W - 2 * pad) / this.viewN;
    const capF = this.opts.preview ? 0.36 : short ? 0.45 : minW > 0 ? 0.36 : 0.25;
    const kbH = Math.min(H * capF, Math.max(90, keyW * 5.2));
    const miniH = this.windowed ? 30 : 0; // (tall enough to drag with a finger)
    const low = kbH + miniH; // keyboard plus its minimap
    // A falling-notes lane too short to read (a phone on its side) is dropped: the keys need the room.
    let showFall = this.opts.showFalling && !this.opts.preview;
    if (showFall && piece && this.opts.showStaff && H - low - stripH - H * (piece.staves.length === 2 ? 0.4 : 0.3) < 70) showFall = false;
    this.fallOn = showFall;
    let staffH = 0;
    if (showStaff) {
      const two = piece.staves.length === 2;
      staffH = showFall ? H * (two ? 0.4 : 0.3) : H - low - stripH - 8;
      if (!two && piece.staves[0] === 'rhythm') staffH = showFall ? H * 0.22 : H - low - stripH - 8;
    }
    // Staff on top, the status strip, falling notes, then the keyboard (with its minimap).
    const cardH = Math.max(0, staffH - 6);
    const stripY = showStaff ? staffH + 2 : 0;
    const fallY = stripY + stripH;
    const fallH = H - low - fallY;
    this.L = {
      staff: { x: pad, y: 0, w: W - 2 * pad, h: cardH },
      strip: { y: stripY, h: stripH },
      fall: { x: pad, y: fallY, w: W - 2 * pad, h: Math.max(0, fallH) },
      mini: { x: pad, y: H - low, w: W - 2 * pad, h: miniH },
      kb: { x: pad, y: H - kbH, w: W - 2 * pad, h: kbH },
    };
    this._clampView();
    if (!showFall) {
      this.L.fall.h = 0;
      this.L.strip.y = showStaff ? staffH + 2 : 0;
    }
    if (showStaff) {
      const two = piece.staves.length === 2;
      // staff space: grand staff spans ~ (4 + gap + 4) spaces plus room for labels and ledger lines.
      const spans = two ? 22 : piece.staves[0] === 'rhythm' ? 8 : 13;
      this.sp = Math.max(7, Math.min(17, cardH / spans));
      const sp = this.sp;
      const midY = cardH / 2 + sp * 0.4;
      this.staffY = {};
      if (two) {
        const gap = 6 * sp;
        const total = 8 * sp + gap;
        this.staffY.treble = midY - total / 2;
        this.staffY.bass = this.staffY.treble + 4 * sp + gap;
      } else {
        this.staffY[piece.staves[0]] = midY - 2 * sp;
      }
      this.headerW = sp * (piece.key.fifths ? 7 + Math.abs(piece.key.fifths) * 1.1 : 7);
      this.playheadX = Math.max(this.headerW + sp * 6, this.L.staff.w * 0.26);
      // Horizontal zoom: shortest note gets enough room.
      const minDur = Math.min(...piece.events.map((e) => e.dur));
      this.pxPerBeat = Math.min(sp * 16, Math.max(sp * 8, (sp * 3.8) / Math.max(0.2, minDur)));
    }
    this._layoutKeys();
  }

  _whiteCount() {
    const [lo, hi] = this.range || [21, 108];
    let n = 0;
    for (let m = lo; m <= hi; m++) if (!isBlack(m)) n++;
    return Math.max(1, n);
  }

  _layoutKeys() {
    const [lo, hi] = this.range || [21, 108];
    const { x, w } = this.L.kb;
    const ww = w / this.viewN;
    const x0 = x - (this.windowed ? this.viewStart : 0) * ww;
    this.keys = new Map();
    this.whiteIdx = new Map(); // midi -> white key index in the range (a black key: between two)
    let wi = 0;
    for (let m = lo; m <= hi; m++) {
      if (!isBlack(m)) {
        this.keys.set(m, { x: x0 + wi * ww, w: ww, black: false });
        this.whiteIdx.set(m, wi);
        wi++;
      } else this.whiteIdx.set(m, wi - 0.5);
    }
    const bw = ww * 0.58;
    const off = { 1: -0.1, 3: 0.1, 6: -0.12, 8: 0, 10: 0.12 };
    for (let m = lo; m <= hi; m++) {
      if (isBlack(m)) {
        const left = this.keys.get(m - 1);
        if (!left) continue;
        const cx = left.x + left.w + off[m % 12] * bw;
        this.keys.set(m, { x: cx - bw / 2, w: bw, black: true });
      }
    }
    this.whiteW = ww;
  }

  // ---- the keyboard window (phones) -------------------------------------------------------
  _clampView() {
    const max = Math.max(0, this._whiteCount() - this.viewN);
    if (!this.windowed) {
      this.viewStart = this.viewTarget = 0;
      return;
    }
    if (this._viewFresh) {
      // start where the piece starts (its first notes), or around middle C
      this._viewFresh = false;
      const first = this.piece && this.piece.notes.length ? this.piece.notes.filter((n) => n.beat === Math.min(...this.piece.notes.map((x) => x.beat))).map((n) => n.midi) : [60];
      this._layoutKeys();
      const idx = first.map((m) => this.whiteIdx.get(m)).filter((v) => v != null);
      const mid = idx.length ? (Math.min(...idx) + Math.max(...idx)) / 2 : max / 2;
      this.viewStart = this.viewTarget = mid - this.viewN / 2 + 0.5;
    }
    this.viewStart = Math.max(0, Math.min(max, this.viewStart));
    this.viewTarget = Math.max(0, Math.min(max, this.viewTarget));
  }

  // Keep the notes due next in view: the soonest first, as many as fit, moving as little as possible.
  _follow(state) {
    if (!this.windowed || !this.whiteIdx) return;
    const now = performance.now();
    // Never slide the keys out from under a finger: while keys are down (and just after), the
    // window moves only if a note due now is out of sight.
    if (state.heard && state.heard.size) this._busyUntil = now + 500;
    const busy = now < (this._busyUntil || 0);
    if (now >= this.manualUntil) {
      const want = [];
      if (state.prep) {
        const firsts = [...state.prep.keys].filter(([, pk]) => pk.first).map(([m]) => m);
        want.push(...(firsts.length ? firsts : [...state.prep.keys.keys()]));
      } else {
        if (state.hints) want.push(...state.hints.keys());
        // looking ahead (the notes of the next two beats) only when nothing is due and no key is down
        if (!want.length && !busy && this.piece && state.nowBeat != null) {
          const soon = this.piece.notes
            .filter((n) => n.beat >= state.nowBeat - 0.05 && n.beat < state.nowBeat + 2 && !(state.status && state.status.get(n.id)))
            .sort((a, b) => a.beat - b.beat);
          want.push(...soon.map((n) => n.midi));
        }
      }
      let lo = Infinity,
        hi = -Infinity;
      for (const m of want) {
        const i = this.whiteIdx.get(m);
        if (i == null) continue;
        const nlo = Math.min(lo, Math.floor(i)),
          nhi = Math.max(hi, Math.ceil(i));
        if (nhi - nlo + 1 > this.viewN - 1 && lo !== Infinity) break; // the rest won't fit
        lo = nlo;
        hi = nhi;
      }
      if (lo !== Infinity) {
        let t = this.viewTarget;
        if (lo < t + 0.5) t = lo - 0.5;
        if (hi > t + this.viewN - 1.5) t = hi - this.viewN + 1.5;
        this.viewTarget = Math.max(0, Math.min(this._whiteCount() - this.viewN, t));
      }
    }
    const dt = Math.min(0.1, (now - (this._viewT || now)) / 1000);
    this._viewT = now;
    const d = this.viewTarget - this.viewStart;
    if (Math.abs(d) > 0.002) {
      this.viewStart = this.reduced ? this.viewTarget : this.viewStart + d * Math.min(1, dt * 9);
      this._layoutKeys();
    }
  }

  /** Is (px, py) on the minimap? */
  inMinimap(px, py) {
    const m = this.L && this.L.mini;
    return !!(this.windowed && m && m.h && py >= m.y - 6 && py <= m.y + m.h && px >= m.x && px <= m.x + m.w);
  }

  /** Centre the keyboard window on minimap x (a tap or a drag); following pauses for a moment. */
  panTo(px) {
    if (!this.windowed) return;
    const m = this.L.mini;
    const at = ((px - m.x) / m.w) * this._whiteCount();
    this.viewTarget = this.viewStart = Math.max(0, Math.min(this._whiteCount() - this.viewN, at - this.viewN / 2));
    this.manualUntil = performance.now() + 5000;
    this._layoutKeys();
  }

  // The whole range in miniature over the keys: the window as an ink bracket, the rest dimmed;
  // notes due now in accent (so a note off to one side can still be found).
  _drawMinimap(state) {
    const ctx = this.ctx;
    const m = this.L.mini;
    if (!this.windowed || !m.h) return;
    const whites = this._whiteCount();
    const mw = m.w / whites;
    const y = m.y + 5,
      h = m.h - 9;
    ctx.fillStyle = COLORS.key;
    ctx.fillRect(m.x, y, m.w, h);
    for (const [midi, i] of this.whiteIdx) {
      if (isBlack(midi)) {
        ctx.fillStyle = COLORS.ink;
        ctx.fillRect(m.x + (i + 0.5) * mw - mw * 0.3, y, mw * 0.6, h * 0.58);
      } else if (i > 0) {
        ctx.fillStyle = midi % 12 === 0 ? COLORS.ink3 : COLORS.rule;
        ctx.fillRect(Math.round(m.x + i * mw), y, 1, h);
      }
    }
    // outside the window: dimmed
    const a = m.x + this.viewStart * mw,
      b = m.x + (this.viewStart + this.viewN) * mw;
    ctx.fillStyle = 'rgba(246,245,241,0.62)';
    ctx.fillRect(m.x, y, a - m.x, h);
    ctx.fillRect(b, y, m.x + m.w - b, h);
    // notes sounding now (free play: whatever you play, even off to one side) and notes due
    if (state.heard)
      for (const [midi] of state.heard) {
        const i = this.whiteIdx.get(midi);
        if (i == null) continue;
        ctx.fillStyle = COLORS.accent;
        ctx.fillRect(m.x + (i + 0.5) * mw - 2.5, y + 1, 5, 4);
      }
    if (state.hints)
      for (const [midi] of state.hints) {
        const i = this.whiteIdx.get(midi);
        if (i == null) continue;
        ctx.fillStyle = COLORS.accent;
        ctx.fillRect(m.x + (i + 0.5) * mw - 2.5, y + h - 5, 5, 4);
      }
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(a + 0.75, y - 2.25, b - a - 1.5, h + 4.5);
    ctx.lineWidth = 1;
    ctx.strokeRect(m.x + 0.5, y + 0.5, m.w - 1, h - 1);
  }

  // Notes due now that are outside the window: an accent tab at that edge of the keyboard,
  // with the note's name and an arrow pointing to it.
  _drawEdgeHints(state) {
    if (!this.windowed || !state.hints || !state.hints.size) return;
    const ctx = this.ctx;
    const { x, y, w } = this.L.kb;
    const key = this.piece && this.piece.key;
    const left = [],
      right = [];
    for (const [midi] of state.hints) {
      const k = this.keys.get(midi);
      if (!k) continue;
      if (k.x + k.w * 0.5 < x) left.push(midi);
      else if (k.x + k.w * 0.5 > x + w) right.push(midi);
    }
    ctx.font = mono(12, 500);
    ctx.textBaseline = 'middle';
    const tab = (list, side) => {
      if (!list.length) return;
      const m = side < 0 ? Math.max(...list) : Math.min(...list);
      const label = side < 0 ? `‹ ${key ? noteName(m, key) : m}` : `${key ? noteName(m, key) : m} ›`;
      const tw = ctx.measureText(label).width + 14;
      const tx = side < 0 ? x : x + w - tw;
      ctx.fillStyle = COLORS.accent;
      ctx.fillRect(tx, y + 4, tw, 22);
      ctx.fillStyle = COLORS.paper;
      ctx.textAlign = 'left';
      ctx.fillText(label, tx + 7, y + 15.5);
    };
    tab(left, -1);
    tab(right, 1);
  }

  keyCenter(midi) {
    const k = this.keys && this.keys.get(midi);
    return k ? k.x + k.w / 2 : null;
  }

  // Which key is at a canvas point (for touch input).
  keyAt(px, py) {
    const { y, h } = this.L.kb;
    if (py < y || py > y + h) return null;
    for (const [m, k] of this.keys) if (k.black && py < y + h * 0.62 && px >= k.x && px <= k.x + k.w) return m;
    for (const [m, k] of this.keys) if (!k.black && px >= k.x && px <= k.x + k.w) return m;
    return null;
  }

  // ------------------------------------------------------------------------------------------
  _prepareNotation() {
    const p = this.piece;
    const key = p.key;
    const evs = p.events;
    // Spell notes, work out accidentals per measure and staff.
    const acc = {};
    for (const e of evs) {
      e._m = Math.floor(e.beat / p.beatsPer + 1e-6);
      const staffKey = `${e.staff}:${e._m}`;
      if (!acc[staffKey]) acc[staffKey] = {};
      const state = acc[staffKey];
      e._notes = e.midis.map((m) => {
        if (e.staff === 'rhythm') return { midi: m, d: 34, acc: null };
        const sp = key.spell(m);
        const d = diatonic(sp);
        const id = `${sp.step}:${sp.octave}`;
        const current = id in state ? state[id] : key.alter[sp.step];
        let a = null;
        if (sp.alter !== current && !e.tiedFrom) a = sp.alter === 1 ? 'accidentalSharp' : sp.alter === -1 ? 'accidentalFlat' : 'accidentalNatural';
        state[id] = sp.alter;
        return { midi: m, d, acc: a, name: STEP_NAMES[sp.step] };
      });
      e._notes.sort((a, b) => a.d - b.d);
      const { base, dots } = baseDuration(e.measureRest ? 4 : e.dur, e.tuplet);
      e._base = base;
      e._dots = e.measureRest ? 0 : dots;
    }
    // Beam groups: consecutive short notes inside the same beat group.
    const groupLen = p.ts.compound ? 1.5 : 1;
    for (const staff of p.staves) {
      const list = evs.filter((e) => e.staff === staff);
      let cur = [];
      const flush = () => {
        if (cur.length >= 2) {
          const g = { events: cur };
          for (const e of cur) e._beam = g;
        }
        cur = [];
      };
      for (const e of list) {
        const beamable = !e.rest && e._base <= 0.5;
        const grp = Math.floor(e.beat / groupLen + 1e-6);
        if (!beamable) {
          flush();
          continue;
        }
        if (cur.length && Math.floor(cur[0].beat / groupLen + 1e-6) !== grp) flush();
        cur.push(e);
      }
      flush();
      // Stem directions.
      const mid = STAFF[staff].middle;
      for (const e of list) {
        if (e.rest) continue;
        const group = e._beam ? e._beam.events : [e];
        if (staff === 'rhythm') {
          e._up = true;
          continue;
        }
        let far = 0;
        for (const g of group) for (const n of g._notes) if (Math.abs(n.d - mid) > Math.abs(far)) far = n.d - mid;
        e._up = far <= 0;
      }
    }
    // Ties
    const byId = new Map(evs.map((e) => [e.id, e]));
    for (const e of evs) if (e.tieNext) e._tieTo = byId.get(e.tieNext);
  }

  _y(staff, d) {
    const s = STAFF[staff];
    return this.staffY[staff] + ((s.top - d) * this.sp) / 2;
  }

  // ------------------------------------------------------------------------------------------
  draw(state) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, this.w, this.h);
    this._now = state.nowBeat;
    this._state = state;
    this._follow(state);
    // Beat pulse (1 on each beat, decaying) for the playhead and the hit line; stronger on beat 1.
    const p = this.piece;
    if (p && state.nowBeat != null && !state.prep) {
      const unit = p.ts && p.ts.compound ? 1.5 : 1;
      const b = (state.pulseBeat ?? state.nowBeat) / unit; // (the view may glide back: the pulse follows the beat)
      const bi = Math.floor(b);
      const per = Math.max(1, Math.round(p.beatsPer / unit));
      this._pulse = Math.exp(-(b - bi) * 7) * (this.reduced ? 0.5 : 1);
      this._downbeat = ((bi % per) + per) % per === 0;
      // Wait mode has no beat while it waits for you: breathe gently instead ("your turn").
      if (state.waitMode && (state.pulseBeat ?? state.nowBeat) >= 0) {
        this._pulse = this.reduced ? 0.3 : 0.3 + 0.3 * Math.sin((performance.now() / 1000) * 3.2);
        this._downbeat = true;
      }
    } else this._pulse = 0;
    if (this.piece && this.opts.showStaff && this.L.staff.h > 0) {
      const c = this.L.staff;
      ctx.save();
      ctx.beginPath();
      ctx.rect(c.x, c.y, c.w, c.h);
      ctx.clip();
      ctx.translate(c.x, c.y);
      this._drawStaff(state);
      ctx.restore();
      // a hairline closes the staff area
      if (!this.opts.preview) {
        ctx.fillStyle = COLORS.rule;
        ctx.fillRect(c.x, c.y + c.h + 3, c.w, 1);
      }
    }
    if (this.fallOn && this.L.fall.h > 0) this._drawFalling(state);
    this._drawKeyboard(state);
    this._drawMinimap(state);
    this._drawEdgeHints(state);
    if (state.timingMeter) this._drawTimingMeter(state.timingMeter);
    this._drawFx();
  }

  // How visible things at `beat` are: 1, except before the bar cleared for a bar played again
  // (state.hideBefore), where state.fadeBefore (1 -> 0 while the view glides back) applies.
  _cleared(state, beat) {
    return state.hideBefore != null && beat < state.hideBefore - 1e-6 ? state.fadeBefore ?? 0 : 1;
  }

  _status(state, e, n) {
    return state.status ? state.status.get(`${e.id}:${n.midi}`) : null;
  }

  _noteColor(state, e, n) {
    const st = this._status(state, e, n);
    if (st) {
      if (st.s === 'hit') return COLORS.accent;
      if (st.s === 'miss') return COLORS.mute;
    }
    return null;
  }

  _drawStaff(state) {
    const ctx = this.ctx;
    const p = this.piece;
    const { w, h } = this.L.staff;
    const sp = this.sp;
    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(0, 0, w, h);
    const now = state.nowBeat;
    // Noteheads are centred on their moment in time; bar lines sit just before the downbeat.
    const X = (beat) => this.playheadX + (beat - now) * this.pxPerBeat - sp * 0.59;
    const topY = this._y(p.staves[0], STAFF[p.staves[0]].top);
    const botStaff = p.staves[p.staves.length - 1];
    const botY = this._y(botStaff, STAFF[botStaff].bottom);

    // A bar being played again (bar loop): bracketed by two hairlines above and below the system,
    // with its name in mono capitals.
    if (state.loopBar) {
      const x0 = X(state.loopBar.from) - sp * 2.0;
      const x1 = X(state.loopBar.to) - sp * 2.0;
      if (x1 > this.headerW && x0 < w) {
        const ba = state.loopBar.a ?? 1; // (it fades in as it is announced, and out when the bar is done)
        ctx.globalAlpha = ba;
        ctx.fillStyle = COLORS.hair;
        ctx.fillRect(x0, 4, x1 - x0, h - 8);
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 1.5;
        const yt = Math.max(6, topY - sp * 2.6),
          yb = Math.min(h - 6, botY + sp * 2.6);
        ctx.beginPath();
        ctx.moveTo(x0, yt + 8);
        ctx.lineTo(x0, yt);
        ctx.lineTo(x1, yt);
        ctx.lineTo(x1, yt + 8);
        ctx.moveTo(x0, yb - 8);
        ctx.lineTo(x0, yb);
        ctx.lineTo(x1, yb);
        ctx.lineTo(x1, yb - 8);
        ctx.stroke();
        if (state.loopBar.label) {
          ctx.font = mono(12, 500);
          const label = state.loopBar.label.toUpperCase();
          const tw = ctx.measureText(label).width + 12;
          const lx = Math.max(this.headerW + 4, Math.min(w - tw - 4, x0 + 6));
          ctx.fillStyle = COLORS.paper;
          ctx.fillRect(lx, yt - 9, tw, 18);
          ctx.fillStyle = COLORS.ink;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, lx + 6, yt);
        }
        ctx.globalAlpha = 1;
      }
    }

    // staff lines
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = Math.max(1, sp * 0.09);
    for (const staff of p.staves) {
      const s = STAFF[staff];
      ctx.beginPath();
      if (staff === 'rhythm') {
        const y = this._y(staff, 34);
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      } else
        for (let d = s.bottom; d <= s.top; d += 2) {
          const y = this._y(staff, d);
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
        }
      ctx.stroke();
    }

    // bar lines
    ctx.lineWidth = Math.max(1, sp * 0.12);
    for (let m = 0; m <= p.measures; m++) {
      const x = X(m * p.beatsPer) - sp * (m === p.measures ? 0.2 : 2.0);
      if (x < this.headerW - 4 || x > w + 4) continue;
      const y0 = p.staves[0] === 'rhythm' ? topY - 2 * sp : topY;
      const y1 = p.staves[0] === 'rhythm' ? botY + 2 * sp : botY;
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.stroke();
      if (m === p.measures) {
        ctx.fillStyle = COLORS.ink;
        ctx.fillRect(x + sp * 0.35, y0, sp * 0.45, y1 - y0);
      }
    }

    // events
    const visLo = now - (this.playheadX - this.headerW) / this.pxPerBeat - 1;
    const visHi = now + (w - this.playheadX) / this.pxPerBeat + 1;
    const drawn = [];
    for (const e of p.events) {
      if (e.beat + e.dur < visLo || e.beat > visHi) continue;
      const a = this._cleared(state, e.beat); // (cleared before a bar played again: fading, then gone)
      if (a <= 0.01) continue;
      const x = X(e.beat) + (e.measureRest ? (p.beatsPer / 2) * this.pxPerBeat - sp * 0.6 : 0);
      ctx.globalAlpha = a;
      if (e.rest) this._drawRest(e, x);
      else {
        const d = this._drawChord(state, e, x);
        if (d) d.alpha = a;
        drawn.push(d);
      }
      ctx.globalAlpha = 1;
    }
    // beams (after heads so we know stem ends)
    const beams = new Map();
    for (const d of drawn) if (d && d.e._beam && !beams.has(d.e._beam)) beams.set(d.e._beam, d.alpha);
    for (const [g, a] of beams) {
      ctx.globalAlpha = a;
      this._drawBeam(state, g, X);
    }
    // flags / stems for unbeamed
    for (const d of drawn)
      if (d && !d.e._beam) {
        ctx.globalAlpha = d.alpha;
        this._drawStemFlag(d);
      }
    // ties
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = Math.max(1, sp * 0.14);
    for (const d of drawn) {
      if (!d || !d.e._tieTo) continue;
      ctx.globalAlpha = d.alpha;
      const x1 = X(d.e._tieTo.beat);
      for (const n of d.e._notes) {
        const y = this._y(d.e.staff, n.d);
        const dir = d.e._up ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(d.x + sp * 1.3, y + dir * sp * 0.6);
        ctx.quadraticCurveTo((d.x + x1) / 2 + sp * 0.6, y + dir * sp * 1.6, x1 - sp * 0.1, y + dir * sp * 0.6);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // wrong notes: a cross-shaped notehead at the pitch that sounded, fading out
    if (state.wrongMarks) {
      for (const wm of state.wrongMarks) {
        const x = X(wm.beat);
        if (x < this.headerW || x > w) continue;
        const staff = p.staves.includes('treble') && (wm.midi >= 60 || !p.staves.includes('bass')) ? 'treble' : p.staves.includes('bass') ? 'bass' : p.staves[0];
        const d = staff === 'rhythm' ? 34 : diatonic(p.key.spell(wm.midi));
        const y = this._y(staff, d);
        ctx.globalAlpha = Math.max(0, 1 - wm.age / 2.5) * (wm.fade ?? 1);
        this._ledger(staff, d, x, COLORS.ink);
        this._cross(x + (GLYPHS.noteheadBlack.w * sp) / 2, y, sp * 0.62, COLORS.ink);
        ctx.globalAlpha = 1;
      }
    }

    // header: clefs, key and time signature on a fixed panel (the music slides under it)
    const hw = this.headerW;
    const grad = ctx.createLinearGradient(hw - sp, 0, hw + sp * 2, 0);
    grad.addColorStop(0, COLORS.paper);
    grad.addColorStop(1, 'rgba(246,245,241,0)');
    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(0, 0, hw - sp, h);
    ctx.fillStyle = grad;
    ctx.fillRect(hw - sp, 0, sp * 3, h);
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = Math.max(1, sp * 0.09);
    for (const staff of p.staves) {
      const s = STAFF[staff];
      ctx.beginPath();
      if (staff === 'rhythm') {
        const y = this._y(staff, 34);
        ctx.moveTo(0, y);
        ctx.lineTo(hw, y);
      } else
        for (let d = s.bottom; d <= s.top; d += 2) {
          const y = this._y(staff, d);
          ctx.moveTo(sp * 0.6, y);
          ctx.lineTo(hw, y);
        }
      ctx.stroke();
      ctx.fillStyle = COLORS.ink;
      let x = sp * 1.1;
      if (staff === 'treble') this._glyph('gClef', x, this._y(staff, 32));
      else if (staff === 'bass') this._glyph('fClef', x, this._y(staff, 24));
      else {
        ctx.fillRect(x + sp * 0.5, this._y(staff, 34) - sp, sp * 0.35, sp * 2);
        ctx.fillRect(x + sp * 1.2, this._y(staff, 34) - sp, sp * 0.35, sp * 2);
      }
      x += sp * 3.4;
      const f = p.key.fifths;
      if (staff !== 'rhythm' && f !== 0) {
        const list = f > 0 ? SHARP_POS[staff] : FLAT_POS[staff];
        for (let i = 0; i < Math.abs(f); i++) {
          this._glyph(f > 0 ? 'accidentalSharp' : 'accidentalFlat', x, this._y(staff, list[i]));
          x += sp * 1.05;
        }
        x += sp * 0.4;
      }
      // time signature
      const cy = staff === 'rhythm' ? this._y(staff, 34) : this._y(staff, s.middle);
      this._digits(String(p.ts.num), x, cy - sp);
      this._digits(String(p.ts.den), x, cy + sp);
    }
    // system line
    if (p.staves.length === 2) {
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(sp * 0.45, topY, sp * 0.18, botY - topY);
    }

    // The playhead: "now", in accent. It thickens a little on each beat (more on beat 1).
    if (!this.opts.preview || now > -p.beatsPer) {
      const pul = this._pulse * (this._downbeat ? 1 : 0.6);
      const phTop = Math.max(sp * 0.5, topY - sp * 2.2),
        phBot = Math.min(h - sp * 0.5, botY + sp * 2.2);
      ctx.fillStyle = COLORS.playhead;
      const lw = 2 + 2 * pul;
      ctx.fillRect(this.playheadX - lw / 2, phTop, lw, phBot - phTop);
      const tri = 6 + 2 * pul;
      ctx.beginPath();
      ctx.moveTo(this.playheadX - tri, phTop - tri);
      ctx.lineTo(this.playheadX + tri, phTop - tri);
      ctx.lineTo(this.playheadX, phTop + 1);
      ctx.closePath();
      ctx.fill();
    }
  }

  // An "x" notehead (a wrong note) centred at (cx, cy).
  _cross(cx, cy, r, color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.6, this.sp * 0.2);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r, cy - r * 0.8);
    ctx.lineTo(cx + r, cy + r * 0.8);
    ctx.moveTo(cx + r, cy - r * 0.8);
    ctx.lineTo(cx - r, cy + r * 0.8);
    ctx.stroke();
    ctx.restore();
  }

  _digits(str, x, cy) {
    let xx = x;
    for (const ch of str) {
      const g = `timeSig${ch}`;
      if (!GLYPHS[g]) continue;
      this._glyph(g, xx, cy);
      xx += GLYPHS[g].w * this.sp;
    }
  }

  _glyph(name, x, y, scale = 1) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(this.sp * scale, this.sp * scale);
    ctx.fill(glyph(name));
    ctx.restore();
  }

  _ledger(staff, d, x, color) {
    if (staff === 'rhythm') return;
    const s = STAFF[staff];
    const ctx = this.ctx;
    const sp = this.sp;
    ctx.strokeStyle = color || COLORS.ink;
    ctx.lineWidth = Math.max(1, sp * 0.11);
    ctx.beginPath();
    for (let l = s.top + 2; l <= d; l += 2) {
      const y = this._y(staff, l);
      ctx.moveTo(x - sp * 0.4, y);
      ctx.lineTo(x + sp * 1.6, y);
    }
    for (let l = s.bottom - 2; l >= d; l -= 2) {
      const y = this._y(staff, l);
      ctx.moveTo(x - sp * 0.4, y);
      ctx.lineTo(x + sp * 1.6, y);
    }
    ctx.stroke();
  }

  _drawChord(state, e, x) {
    const ctx = this.ctx;
    const sp = this.sp;
    const staff = e.staff;
    const head = e._base >= 4 ? 'noteheadWhole' : e._base >= 2 ? 'noteheadHalf' : 'noteheadBlack';
    const hw = GLYPHS[head].w * sp;
    const notes = e._notes;
    // Seconds within a chord: displace alternate heads to the other side of the stem.
    const offsets = notes.map(() => 0);
    for (let i = 1; i < notes.length; i++) {
      if (notes[i].d - notes[i - 1].d === 1 && offsets[i - 1] === 0) offsets[i] = e._up ? hw - sp * 0.1 : -(hw - sp * 0.1);
    }
    let accCol = 0;
    let lastAccD = null;
    const inWait = state.waitMode && state.waitEvents && state.waitEvents.has(e.id);
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      const y = this._y(staff, n.d);
      const st = this._status(state, e, n);
      const col = this._noteColor(state, e, n) || (inWait ? COLORS.accent : COLORS.ink);
      this._ledger(staff, n.d, x + offsets[i], COLORS.ink);
      ctx.fillStyle = col;
      if (n.acc) {
        if (lastAccD !== null && lastAccD - n.d < 6) accCol++;
        else accCol = 0;
        lastAccD = n.d;
        this._glyph(n.acc, x - sp * (1.35 + accCol * 1.1), y);
      }
      this._glyph(head, x + offsets[i], y);
      if (e._dots) {
        const dy = n.d % 2 === 0 ? -sp * 0.5 : 0;
        this._glyph('augmentationDot', x + hw + sp * 0.35, y + dy);
      }
      const cx = x + offsets[i] + hw / 2;
      if (st && st.s === 'miss') {
        // missed: greyed, with a slash through the head
        ctx.strokeStyle = COLORS.ink3;
        ctx.lineWidth = Math.max(1.2, sp * 0.13);
        ctx.beginPath();
        ctx.moveTo(cx - sp * 0.9, y + sp * 0.75);
        ctx.lineTo(cx + sp * 0.9, y - sp * 0.75);
        ctx.stroke();
      } else if (st && st.s === 'hit' && st.err && !state.waitMode && state.spb && state.profile && Math.abs(st.err * 1000) > state.profile.perfect) {
        // early or late: a hairline from the note to where it was really played
        this._offsetMark(cx, y, (st.err / state.spb) * this.pxPerBeat, hw);
      }
      if (this.opts.showNames && staff !== 'rhythm') {
        ctx.fillStyle = head === 'noteheadBlack' ? COLORS.paper : col;
        ctx.font = sans(Math.round(sp * 0.82), 800);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(n.name, cx, y + sp * 0.04);
      }
    }
    // fingering
    if (this.opts.showFingers && e.fingers && e.fingers.some((f) => f)) {
      ctx.fillStyle = COLORS.ink2;
      ctx.font = sans(Math.round(sp * 1.1), 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const s = STAFF[staff];
      // A chord's fingers stack like its notes (the top note's finger on top), kept in view.
      const fs = e.fingers.filter(Boolean);
      const n = fs.length;
      if (n > 1) ctx.font = sans(Math.round(sp * 0.92), 700);
      const lineH = n > 1 ? sp * 0.98 : 0;
      const cardH = this.L.staff.h;
      // A scale's thumb tuck or cross-over: the finger number that lands there gets a dashed ring.
      const ring = (cy) => {
        if (!e.cross || n !== 1) return;
        ctx.save();
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = Math.max(1.2, sp * 0.12);
        ctx.setLineDash([sp * 0.3, sp * 0.22]);
        ctx.beginPath();
        ctx.arc(x + hw / 2, cy, sp * 0.95, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      };
      if (e.hand === 'R') {
        const top = Math.max(notes[notes.length - 1].d + (e._up ? 8 : 3), s.top + 3);
        const y0 = Math.max(this._y(staff, top), sp * 0.8 + (n - 1) * lineH); // lowest line
        fs.forEach((f, i) => ctx.fillText(String(f), x + hw / 2, y0 - i * lineH));
        ring(y0);
      } else {
        const bot = Math.min(notes[0].d - (e._up ? 3 : 8), s.bottom - 3);
        const y0 = Math.min(this._y(staff, bot), cardH - sp * 0.8 - (n - 1) * lineH); // top line
        [...fs].reverse().forEach((f, i) => ctx.fillText(String(f), x + hw / 2, y0 + i * lineH));
        ring(y0);
      }
    }
    if (e._base >= 4) return null;
    const colTop = this._noteColor(state, e, notes[notes.length - 1]) || (inWait ? COLORS.accent : COLORS.ink);
    return {
      e,
      x,
      hw,
      yTop: this._y(staff, notes[notes.length - 1].d),
      yBot: this._y(staff, notes[0].d),
      color: colTop,
    };
  }

  // Where an early or late note was really played: a hairline along the notehead's line to a
  // short tick (left of the note = early, right = late).
  _offsetMark(cx, y, dx, hw) {
    const ctx = this.ctx;
    const sp = this.sp;
    const max = sp * 6;
    const d = Math.max(-max, Math.min(max, dx));
    if (Math.abs(d) < hw * 0.6) return;
    const from = cx + Math.sign(d) * hw * 0.62;
    const to = cx + d;
    ctx.save();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = Math.max(1, sp * 0.1);
    ctx.beginPath();
    ctx.moveTo(from, y);
    ctx.lineTo(to, y);
    ctx.stroke();
    ctx.lineWidth = Math.max(1.4, sp * 0.16);
    ctx.beginPath();
    ctx.moveTo(to, y - sp * 0.7);
    ctx.lineTo(to, y + sp * 0.7);
    ctx.stroke();
    ctx.restore();
  }

  _stemX(d) {
    return d.e._up ? d.x + d.hw - this.sp * 0.06 : d.x + this.sp * 0.06;
  }

  _drawStemFlag(d) {
    const ctx = this.ctx;
    const sp = this.sp;
    const e = d.e;
    const len = sp * 3.4;
    const sx = this._stemX(d);
    const y0 = e._up ? d.yBot : d.yTop;
    const y1 = e._up ? d.yTop - len : d.yBot + len;
    ctx.fillStyle = d.color;
    ctx.fillRect(sx - sp * 0.06, Math.min(y0, y1), sp * 0.12, Math.abs(y1 - y0));
    if (e._base <= 0.5) {
      const fl = e._base <= 0.25 ? (e._up ? 'flag16thUp' : 'flag16thDown') : e._up ? 'flag8thUp' : 'flag8thDown';
      this._glyph(fl, sx - sp * 0.06, y1);
    }
  }

  _drawBeam(state, g, X) {
    const ctx = this.ctx;
    const sp = this.sp;
    const evs = g.events;
    const up = evs[0]._up;
    const pts = evs.map((e) => {
      const hw = GLYPHS.noteheadBlack.w * sp;
      const x = X(e.beat);
      const top = this._y(e.staff, e._notes[e._notes.length - 1].d);
      const bot = this._y(e.staff, e._notes[0].d);
      return { e, x: up ? x + hw - sp * 0.06 : x + sp * 0.06, top, bot };
    });
    const len = sp * 3.3;
    let y0 = up ? pts[0].top - len : pts[0].bot + len;
    let y1 = up ? pts[pts.length - 1].top - len : pts[pts.length - 1].bot + len;
    const maxSlope = sp * 1;
    if (y1 - y0 > maxSlope) y1 = y0 + maxSlope;
    if (y0 - y1 > maxSlope) y1 = y0 - maxSlope;
    const xa = pts[0].x,
      xb = pts[pts.length - 1].x;
    const at = (x) => (xb === xa ? y0 : y0 + ((y1 - y0) * (x - xa)) / (xb - xa));
    // make sure every stem is long enough
    let shift = 0;
    for (const p of pts) {
      const by = at(p.x);
      if (up) shift = Math.min(shift, p.top - sp * 2.5 - by);
      else shift = Math.max(shift, p.bot + sp * 2.5 - by);
    }
    y0 += shift;
    y1 += shift;
    const beamY = (x) => (xb === xa ? y0 : y0 + ((y1 - y0) * (x - xa)) / (xb - xa));
    const color = COLORS.ink;
    // stems
    for (const p of pts) {
      const col = this._noteColor(state, p.e, p.e._notes[p.e._notes.length - 1]) || color;
      ctx.fillStyle = col;
      const yStart = up ? p.bot : p.top;
      const yEnd = beamY(p.x);
      ctx.fillRect(p.x - sp * 0.06, Math.min(yStart, yEnd), sp * 0.12, Math.abs(yEnd - yStart));
    }
    ctx.fillStyle = color;
    const th = sp * 0.5;
    const beam = (xA, xB, off) => {
      const d = up ? off : -off;
      ctx.beginPath();
      ctx.moveTo(xA - sp * 0.06, beamY(xA) + d);
      ctx.lineTo(xB + sp * 0.06, beamY(xB) + d);
      ctx.lineTo(xB + sp * 0.06, beamY(xB) + d + (up ? th : -th));
      ctx.lineTo(xA - sp * 0.06, beamY(xA) + d + (up ? th : -th));
      ctx.closePath();
      ctx.fill();
    };
    beam(xa, xb, 0);
    // secondary beams for sixteenths
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].e._base > 0.25) continue;
      const prev = i > 0 && pts[i - 1].e._base <= 0.25;
      const next = i < pts.length - 1 && pts[i + 1].e._base <= 0.25;
      if (next) beam(pts[i].x, pts[i + 1].x, sp * 0.75);
      else if (!prev) {
        const stub = sp * 1.1;
        if (i > 0) beam(pts[i].x - stub, pts[i].x, sp * 0.75);
        else beam(pts[i].x, pts[i].x + stub, sp * 0.75);
      }
    }
    // tuplet number
    if (evs[0].tuplet) {
      ctx.font = `italic 700 ${Math.round(sp * 1.2)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const mx = (xa + xb) / 2;
      ctx.fillText('3', mx, beamY(mx) + (up ? -sp * 0.9 : sp * 0.9));
    }
  }

  _drawRest(e, x) {
    const sp = this.sp;
    const staff = e.staff;
    const s = STAFF[staff];
    this.ctx.fillStyle = COLORS.ink;
    const b = e._base;
    const mid = this._y(staff, s.middle);
    let g;
    let y = mid;
    if (b >= 4 || e.measureRest) {
      g = 'restWhole';
      y = this._y(staff, staff === 'rhythm' ? 34 : s.middle + 2);
    } else if (b >= 2) g = 'restHalf';
    else if (b >= 1) g = 'restQuarter';
    else if (b >= 0.5) g = 'rest8th';
    else g = 'rest16th';
    this._glyph(g, x, y);
    if (e._dots) this._glyph('augmentationDot', x + GLYPHS[g].w * sp + sp * 0.3, mid - sp * 0.5);
  }

  // ------------------------------------------------------------------------------------------
  // Falling notes (on by default for beginner levels): a piano roll drawn as a score would be.
  // Right hand solid ink, left hand an ink outline; a note played right turns accent; a note
  // about to land is outlined in accent as it reaches the line ("now").
  _drawFalling(state) {
    const ctx = this.ctx;
    const { x: fx, y: fy, w, h } = this.L.fall;
    const bottom = fy + h;
    ctx.save();
    ctx.beginPath();
    ctx.rect(fx, fy, w, h + 2);
    ctx.clip();
    // octave (C) guide lanes
    for (const [m, k] of this.keys) {
      if (m % 12 === 0) {
        ctx.fillStyle = COLORS.rule;
        ctx.fillRect(Math.round(k.x), fy, 1, h);
      } else if (m % 12 === 5) {
        ctx.fillStyle = COLORS.hair;
        ctx.fillRect(Math.round(k.x), fy, 1, h);
      }
    }
    const p = this.piece;
    if (!p) {
      // Free play: everything heard rises up from the keys like a piano roll. Notes still
      // sounding are accent (now); released ones turn to ink.
      const pps = h / 5;
      const now = state.nowSec || 0;
      for (const n of state.history || []) {
        const k = this.keys.get(n.midi);
        if (!k) continue;
        const yTop = bottom - (now - n.on) * pps; // the attack rises first
        const yBot = bottom - (now - (n.off ?? now)) * pps;
        if (yBot < fy) continue;
        const top = Math.max(fy, yTop);
        this._noteBlock(k, top, Math.max(6, yBot - top), n.off ? 'ink' : 'accent');
      }
      this._drawTrails(state, fy, bottom);
      ctx.restore();
      this._hitLine(bottom);
      return;
    }
    const now = state.nowBeat;
    const lookBeats = Math.max(2, (state.lookaheadSec || 3) * (p.bpm / 60));
    const pxb = h / lookBeats;
    // beat / bar lines
    for (let b = Math.ceil(now); b < now + lookBeats; b++) {
      const y = Math.round(bottom - (b - now) * pxb);
      const bar = b % p.beatsPer === 0;
      ctx.fillStyle = bar ? COLORS.rule : COLORS.hair;
      ctx.fillRect(fx, y, w, 1);
    }
    for (const n of p.notes) {
      if (n.beat > now + lookBeats || n.beat + n.dur < now - 0.5) continue;
      const fa = this._cleared(state, n.beat); // (cleared before a bar played again: fading, then gone)
      if (fa <= 0.01) continue;
      const k = this.keys.get(n.midi);
      if (!k) continue;
      const y1 = bottom - (n.beat - now) * pxb;
      const y0 = bottom - (n.beat + n.dur - now) * pxb;
      const st = state.status && state.status.get(n.id);
      const hit = st && st.s === 'hit';
      const missed = st && st.s === 'miss';
      const top = Math.max(fy - 20, y0 + 2),
        bot = Math.min(bottom, y1 - 2);
      if (bot <= top) continue;
      // About to land: an accent outline that closes in as the note reaches the line ("now!").
      const ahead = (n.beat - now) / Math.max(0.25, p.bpm / 120);
      if (!st && ahead < 1 && ahead > -0.2 && bot - top > 4) {
        const a = Math.max(0, Math.min(1, 1 - ahead));
        const pad = k.black ? 1 : Math.max(2, k.w * 0.12);
        const grow = 6 * (1 - a);
        ctx.globalAlpha = (0.3 + 0.7 * a) * fa;
        ctx.strokeStyle = COLORS.accent;
        ctx.lineWidth = 2;
        ctx.strokeRect(k.x + pad - 3 - grow, top - 3 - grow, k.w - pad * 2 + 6 + grow * 2, bot - top + 6 + grow * 2);
        ctx.globalAlpha = 1;
      }
      ctx.globalAlpha = fa;
      const kind = hit ? 'accent' : missed ? 'missed' : p.rhythmOnly || n.hand !== 'L' ? 'ink' : 'outline';
      this._noteBlock(k, top, bot - top, kind);
      if (this.opts.showNames && !p.rhythmOnly && bot - top >= 30 && k.w > 14) {
        ctx.fillStyle = kind === 'ink' || kind === 'accent' ? COLORS.paper : COLORS.ink;
        ctx.font = sans(Math.round(Math.min(15, k.w * 0.42)), 700);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(noteName(n.midi, p.key).replace(/-?\d+$/, ''), k.x + k.w / 2, bot - 5);
      }
      ctx.globalAlpha = 1;
    }
    // fade notes in at the top of the lanes
    const g = ctx.createLinearGradient(0, fy, 0, fy + Math.min(40, h * 0.14));
    g.addColorStop(0, 'rgba(246,245,241,1)');
    g.addColorStop(1, 'rgba(246,245,241,0)');
    ctx.fillStyle = g;
    ctx.fillRect(fx, fy, w, Math.min(40, h * 0.14));
    this._drawTrails(state, fy, bottom);
    ctx.restore();
    this._hitLine(bottom);
  }

  _noteBlock(k, top, hh, kind) {
    const ctx = this.ctx;
    const pad = k.black ? 1 : Math.max(2, k.w * 0.12);
    const x = k.x + pad,
      ww = k.w - pad * 2;
    const r = Math.min(2, ww / 2, hh / 2);
    if (kind === 'ink' || kind === 'accent') {
      ctx.fillStyle = kind === 'accent' ? COLORS.accent : COLORS.ink;
      roundRect(ctx, x, top, ww, Math.max(2, hh), r);
      ctx.fill();
      return;
    }
    ctx.fillStyle = COLORS.paper;
    roundRect(ctx, x + 0.75, top + 0.75, ww - 1.5, Math.max(2, hh - 1.5), r);
    ctx.fill();
    ctx.strokeStyle = kind === 'missed' ? COLORS.mute : COLORS.ink;
    ctx.lineWidth = 1.5;
    if (kind === 'missed') ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // The line where notes land: ink, thickening on the beat.
  _hitLine(y) {
    const ctx = this.ctx;
    const { x, w } = this.L.fall;
    const pul = this._pulse * (this._downbeat ? 1 : 0.55);
    const th = 2 + 2 * pul;
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(x, y - th, w, th);
  }

  // A short accent column over keys heard right now and played right.
  _drawTrails(state, fy, bottom) {
    if (!state.heard) return;
    const ctx = this.ctx;
    for (const [m, info] of state.heard) {
      const k = this.keys.get(m);
      if (!k || info.kind !== 'good') continue;
      const g = ctx.createLinearGradient(0, bottom - 60, 0, bottom);
      g.addColorStop(0, 'rgba(20,122,69,0)');
      g.addColorStop(1, 'rgba(20,122,69,0.22)');
      ctx.fillStyle = g;
      ctx.fillRect(k.x + 1, Math.max(fy, bottom - 60), k.w - 2, Math.min(60, bottom - fy));
    }
  }

  // The keyboard: paper keys ruled in ink, black keys solid ink. A key played right fills with
  // the accent; a wrong key is crossed out; the keys to play now are marked in accent.
  _drawKeyboard(state) {
    const ctx = this.ctx;
    const { x: kx, y, h, w } = this.L.kb;
    const hints = state.hints || new Map();
    const heard = state.heard || new Map();
    const bh = h * 0.6;
    const key = this.piece && this.piece.key;
    const nowP = performance.now();
    // The get-ready step (state.prep), or the hand guide kept on the keyboard while playing
    // (state.guide: the same keys and finger numbers, without the hand brackets).
    const prep = state.prep || state.guide || null;
    const flash = (m) => {
      const f = this.keyFlash.get(m);
      if (!f) return 0;
      const k = (nowP - f.t0) / 380;
      if (k >= 1) {
        this.keyFlash.delete(m);
        return 0;
      }
      return 1 - k;
    };
    // key bed (keys outside a phone's keyboard window are clipped away)
    ctx.save();
    ctx.beginPath();
    const above = (this.L.mini.h || 0) + 40; // (room for the get-ready brackets over the keys)
    ctx.rect(kx, y - above, w, h + above);
    ctx.clip();
    ctx.fillStyle = COLORS.key;
    ctx.fillRect(kx, y, w, h);
    const inView = (k) => k.x + k.w >= kx - 1 && k.x <= kx + w + 1;
    const drawWhite = (m, k) => {
      const info = heard.get(m);
      const hint = this.opts.showHints ? hints.get(m) : null;
      const pk = prep ? prep.keys.get(m) : null;
      const fl = flash(m);
      let fill = null;
      if (info) fill = info.kind === 'good' ? COLORS.accent : info.kind === 'bad' ? COLORS.tint : COLORS.tint;
      else if (fl > 0) fill = COLORS.accent;
      else if (pk) fill = COLORS.tint;
      if (fill) {
        ctx.globalAlpha = !info && fl > 0 ? fl : 1;
        ctx.fillStyle = fill;
        ctx.fillRect(k.x, y, k.w, h);
        ctx.globalAlpha = 1;
      }
      // separator
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(Math.round(k.x), y, 1, h);
      if (info && info.kind === 'bad' && k.w > 12) {
        const cx = k.x + k.w / 2,
          cy = y + h - Math.min(24, k.w * 0.6);
        const r = Math.min(7, k.w * 0.2);
        ctx.save();
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - r, cy - r);
        ctx.lineTo(cx + r, cy + r);
        ctx.moveTo(cx + r, cy - r);
        ctx.lineTo(cx - r, cy + r);
        ctx.stroke();
        ctx.restore();
        return;
      }
      if (pk && !info && k.w > 16) {
        this._fingerDisc(m, k, pk, y + h - Math.min(15, k.w * 0.32) - 12, key);
        return;
      }
      const good = info && info.kind === 'good';
      if ((hint && !info) || good) {
        // the key to play now: an accent bar along its foot, with its name
        const cx = k.x + k.w / 2;
        if (!good) {
          ctx.fillStyle = COLORS.accent;
          ctx.fillRect(k.x + 3, y + h - 7, k.w - 5, 4);
        }
        if (k.w > 16) {
          ctx.fillStyle = good ? COLORS.paper : COLORS.accent;
          ctx.font = sans(Math.round(Math.min(18, k.w * 0.44)), 800);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(key ? noteName(m, key).replace(/-?\d+$/, '') : STEP_LETTERS[m % 12], cx, y + h - 12);
        }
      } else if (m % 12 === 0 && k.w > 14) {
        ctx.fillStyle = info ? COLORS.ink : COLORS.ink3;
        ctx.font = mono(Math.round(Math.min(k.w * 0.32, 12)), 500);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`C${m / 12 - 1}`, k.x + k.w / 2, y + h - 8);
      }
    };
    const drawBlack = (m, k) => {
      const info = heard.get(m);
      const hint = this.opts.showHints ? hints.get(m) : null;
      const fl = flash(m);
      let fill = COLORS.ink;
      if (info) fill = info.kind === 'good' ? COLORS.accent : '#5C5D58';
      ctx.fillStyle = fill;
      ctx.fillRect(k.x, y, k.w, bh);
      if (!info && fl > 0) {
        ctx.globalAlpha = fl;
        ctx.fillStyle = COLORS.accent;
        ctx.fillRect(k.x, y, k.w, bh);
        ctx.globalAlpha = 1;
      }
      const pk = prep && !info ? prep.keys.get(m) : null;
      if (hint && !info) {
        ctx.fillStyle = COLORS.accent;
        ctx.fillRect(k.x + 2, y + bh - 9, k.w - 4, 5);
      }
      if (pk) {
        // a key in the hand position: a paper ring, with the finger number
        ctx.strokeStyle = pk.first ? COLORS.accent : COLORS.paper;
        ctx.lineWidth = 2;
        ctx.strokeRect(k.x + 2, y + 2, k.w - 4, bh - 4);
        if (pk.finger && k.w > 10) {
          ctx.fillStyle = pk.first ? COLORS.accent : COLORS.paper;
          ctx.font = sans(Math.round(Math.min(17, k.w * 0.62)), 800);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (pk.first) {
            ctx.beginPath();
            ctx.arc(k.x + k.w / 2, y + bh - 26, Math.min(11, k.w * 0.42), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = COLORS.paper;
          }
          ctx.fillText(String(pk.finger), k.x + k.w / 2, y + bh - 25);
        }
      }
    };
    for (const [m, k] of this.keys) if (!k.black && inView(k)) drawWhite(m, k);
    // frame: the fallboard line on top and the key bed's edge at the bottom
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(kx, y, w, 2);
    ctx.fillRect(kx, y + h - 1, w, 1);
    ctx.fillRect(kx + w - 1, y, 1, h);
    if (prep) this._prepGlow(prep, false);
    for (const [m, k] of this.keys) if (k.black && inView(k)) drawBlack(m, k);
    if (prep) {
      this._prepGlow(prep, true);
      if (!prep.guide) this._drawPrep(prep);
    }
    ctx.restore();
  }

  // A pulsing accent outline on the first keys to play (white keys under the black ones).
  _prepGlow(prep, black) {
    const ctx = this.ctx;
    const { y } = this.L.kb;
    const pulse = this.reduced ? 1 : 0.5 + 0.5 * Math.sin((performance.now() / 1000) * 4);
    for (const [m, pk] of prep.keys) {
      const k = this.keys.get(m);
      if (!pk.first || !k || k.black !== black) continue;
      const bh = this.L.kb.h * (k.black ? 0.6 : 1);
      ctx.strokeStyle = COLORS.accent;
      ctx.globalAlpha = 0.45 + 0.55 * pulse;
      ctx.lineWidth = 3;
      ctx.strokeRect(k.x + 1.5, y + 3.5, k.w - 3, bh - 5);
      ctx.globalAlpha = 1;
    }
  }

  // A white key in the "get ready" hand position: the finger number in an ink circle (accent and
  // filled on the key to start on), with the note's letter above it.
  _fingerDisc(m, k, pk, cy, key) {
    const ctx = this.ctx;
    const rr = Math.min(14, k.w * 0.32);
    const cx = k.x + k.w / 2;
    const letter = key ? noteName(m, key).replace(/-?\d+$/, '') : STEP_LETTERS[m % 12];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (pk.finger) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      if (pk.first) {
        ctx.fillStyle = COLORS.accent;
        ctx.fill();
      } else {
        ctx.fillStyle = COLORS.key;
        ctx.fill();
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.fillStyle = pk.first ? COLORS.paper : COLORS.ink;
      ctx.font = sans(Math.round(rr * 1.2), 800);
      ctx.fillText(String(pk.finger), cx, cy + 1);
      ctx.fillStyle = COLORS.ink2;
      ctx.font = sans(Math.round(Math.min(16, k.w * 0.32)), 700);
      ctx.textBaseline = 'bottom';
      ctx.fillText(letter, cx, cy - rr - 5);
    } else {
      ctx.fillStyle = pk.first ? COLORS.accent : COLORS.ink;
      ctx.font = sans(Math.round(rr * 1.2), 800);
      ctx.fillText(letter, cx, cy + 1);
    }
  }

  // "Get ready" extras: a hairline bracket naming each hand over its position, an "ANY KEY" flag
  // for rhythm drills and a "MIDDLE C" flag for beginners.
  _drawPrep(prep) {
    const ctx = this.ctx;
    const { y } = this.L.kb;
    const byHand = new Map();
    for (const [m, pk] of prep.keys) {
      const k = this.keys.get(m);
      if (!k) continue;
      const b = byHand.get(pk.hand) || { x0: Infinity, x1: -Infinity };
      b.x0 = Math.min(b.x0, k.x);
      b.x1 = Math.max(b.x1, k.x + k.w);
      byHand.set(pk.hand, b);
    }
    const by = (this.L.mini.h ? this.L.mini.y : y) - 30;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [hand, b] of byHand) {
      if (prep.anyKey != null) break;
      const label = hand === 'L' ? 'LEFT HAND' : 'RIGHT HAND';
      ctx.font = mono(12, 500);
      const lw = ctx.measureText(label).width + 16;
      const x0 = b.x0 + 3;
      const x1 = Math.max(b.x1 - 3, x0 + lw);
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x0, by + 20);
      ctx.lineTo(x0, by + 12);
      ctx.lineTo(x1, by + 12);
      ctx.lineTo(x1, by + 20);
      ctx.stroke();
      const cx = (x0 + x1) / 2;
      ctx.fillStyle = COLORS.paper;
      ctx.fillRect(cx - lw / 2, by + 2, lw, 20);
      ctx.fillStyle = COLORS.ink;
      ctx.fillText(label, cx, by + 12.5);
    }
    if (prep.anyKey != null) {
      const k = this.keys.get(prep.anyKey);
      if (k) this._flag(k.x + k.w / 2, by, 'ANY KEY', true);
    }
    if (prep.middleC && this.keys.get(60) && !(prep.keys.has(60) && prep.anyKey == null)) {
      const k = this.keys.get(60);
      this._flag(k.x + k.w / 2, by, 'MIDDLE C', false);
    }
  }

  _flag(cx, y, text, now) {
    const ctx = this.ctx;
    ctx.font = mono(12, 500);
    const w = ctx.measureText(text).width + 16;
    const col = now ? COLORS.accent : COLORS.ink;
    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(cx - w / 2, y + 2, w, 20);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - w / 2 + 0.75, y + 2.75, w - 1.5, 18.5);
    ctx.beginPath();
    ctx.moveTo(cx, y + 22);
    ctx.lineTo(cx, y + 30);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, y + 12.5);
  }
}

const STEP_LETTERS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
  else ctx.rect(x, y, w, h);
}
