// The play surface: a scrolling grand staff with a fixed playhead (top), falling notes (middle)
// and a piano keyboard (bottom), all moving on one shared musical clock.
import { GLYPHS } from './glyphs.js';
import { diatonic, isBlack, STEP_NAMES, noteName } from '../music/theory.js';

const PATHS = {};
function glyph(name) {
  if (!PATHS[name]) PATHS[name] = new Path2D(GLYPHS[name].d);
  return PATHS[name];
}

export const COLORS = {
  paper: '#FFFFFF',
  paperLine: '#E5E0F7',
  paperEdge: '#DAD4F1',
  ink: '#292349',
  staffInk: '#564E73',
  inkSoft: 'rgba(42,35,70,0.35)',
  rh: '#7047ED',
  rhEdge: '#4F30C9',
  lh: '#14B895',
  lhEdge: '#087966',
  hit: '#20C07A',
  near: '#FF9A2E',
  miss: '#FF5A6A',
  wrong: '#FF5A6A',
  playhead: '#7047ED',
  bg: '#F7F6FE',
  lane: '#F1EEFF',
  laneLine: '#E4DEF7',
  laneC: '#CEC3F1',
  sun: '#FFC23D',
  sunEdge: '#E09A0B',
  mint: '#20C07A',
  mintEdge: '#12985C',
  early: '#2F9BFF',
  earlyEdge: '#1673D1',
  earlyInk: '#1463B8',
  late: '#FF9A2E',
  lateEdge: '#D9760C',
  lateInk: '#A65400',
  coral: '#FF5A6A',
  coralEdge: '#D93A4C',
  brandSoft: '#EEE8FF',
  keyEdge: '#CBC5E3',
  blackKey: '#282344',
  font: '"Nunito", ui-rounded, system-ui, sans-serif',
  fontDisplay: '"Fredoka", "Nunito", ui-rounded, system-ui, sans-serif',
};

// Per-pitch colours ("by pitch" mode, Levels 1-16): C red, D orange, E yellow, F green, G teal,
// A blue, B violet. Sharps take their letter's colour (C# = C) unless a key spells them as flats.
export const LETTER_COLORS = { C: ['#F2545B', '#C73840'], D: ['#FF9A2E', '#D9760C'], E: ['#FFC93D', '#DDA10E'], F: ['#3CC46F', '#229A51'], G: ['#22B8CF', '#148FA3'], A: ['#3E7BFA', '#2358CC'], B: ['#A45CF0', '#7D38C9'] };
const PC_LETTER = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
export const NOTE_COLORS = PC_LETTER.map((l) => LETTER_COLORS[l][0]);
function letterFor(midi, key) {
  if (key && typeof key.spell === 'function') {
    try {
      const sp = key.spell(midi);
      if (sp && STEP_NAMES[sp.step]) return STEP_NAMES[sp.step][0];
    } catch {
      /* fall back */
    }
  }
  return PC_LETTER[((midi % 12) + 12) % 12];
}
export function noteColor(midi, key) {
  return LETTER_COLORS[letterFor(midi, key)][0];
}
export function noteEdge(midi, key) {
  return LETTER_COLORS[letterFor(midi, key)][1];
}
// Staff noteheads take their grade colour once played (dark shades read well on paper).
const STAFF_GRADE = { perfect: '#E09A0B', great: '#12985C', early: '#1673D1', late: '#D9760C', miss: '#D93A4C' };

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

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.piece = null;
    this.opts = { showStaff: true, showFalling: true, showNames: false, showFingers: true, showHints: true, noteColors: false };
    this.particles = [];
    this.chips = [];
    this.rings = [];
    this.landed = new Map(); // note id -> time it was hit (white flash on the falling block)
    this._pulse = 0; // 1 on the beat, decaying to 0 before the next one
    this._downbeat = false;
    this._heat = 0; // 0..1 with the streak
    this.motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  }

  get reduced() {
    return !!this.motion?.matches;
  }

  // Override any of COLORS (brand theme).
  setTheme(colors) {
    Object.assign(COLORS, colors);
  }

  // ---- effects ------------------------------------------------------------------------------
  clearFx() {
    this.particles = [];
    this.chips = [];
    this.rings = [];
    this.landed.clear();
  }

  // A note was played right: its falling block flashes and a bright capsule bursts along the
  // hit line at its key.
  land(note, color = COLORS.hit, opts = {}) {
    if (this.reduced) return;
    const k = this.keys && this.keys.get(note.midi);
    if (!k || !this.L) return;
    const now = performance.now();
    this.landed.set(note.id, now);
    if (this.landed.size > 64) this.landed.delete(this.landed.keys().next().value);
    const col = this.opts.noteColors ? noteColor(note.midi, this.piece && this.piece.key) : color;
    this.particles.push({ land: true, x: k.x + k.w / 2, y: this.L.kb.y - 1, w: k.w, t0: now, life: opts.grade === 'perfect' ? 340 : 280, color: col, gold: opts.grade === 'perfect' });
  }

  // A note went by unplayed: a small coral puff at its key (gentle: beginners miss a lot).
  miss(midi) {
    if (this.reduced) return;
    const k = this.keys && this.keys.get(midi);
    if (!k || !this.L) return;
    this.particles.push({ puff: true, x: k.x + k.w / 2, y: this.L.kb.y - 4, w: k.w, t0: performance.now(), life: 420, color: COLORS.coral });
  }

  // A band of light that sweeps across the keys (streak milestones).
  sweep(color = COLORS.sun) {
    if (!this.L || this.reduced) return;
    this.particles.push({ sweep: true, t0: performance.now(), life: 650, color });
  }

  // The piece is over: the keys light up left to right.
  finale() {
    if (this.reduced) return;
    if (!this.L || !this.keys) return;
    const now = performance.now();
    const whites = [...this.keys].filter(([, k]) => !k.black);
    const span = this.reduced ? 0 : 420;
    whites.forEach(([m, k], i) => {
      this.particles.push({ keyGlow: true, x: k.x, w: k.w, t0: now + (span * i) / Math.max(1, whites.length - 1), life: 520, color: this.opts.noteColors ? noteColor(m) : COLORS.brandHi || '#9B82FF' });
    });
    this.sweep(COLORS.sun);
  }

  // Hit feedback at a key: a soft glow (sun for Perfect) and a few sparks in the note's colour.
  burst(midi, color = COLORS.hit, count = 8, opts = {}) {
    if (this.reduced) return;
    const k = this.keys && this.keys.get(midi);
    if (!k || !this.L) return;
    const x = k.x + k.w / 2,
      y = this.L.kb.y;
    const now = performance.now();
    const perfect = opts.grade === 'perfect';
    const col = this.opts.noteColors ? noteColor(midi, this.piece && this.piece.key) : color;
    this.particles.push({ glow: true, x, y, t0: now, life: 300, color: perfect ? COLORS.sun : color, r: Math.max(26, k.w * 0.9) });
    if (perfect) this.particles.push({ shock: true, x, y: y - 6, t0: now, life: 260, color: COLORS.sun, r: 46 });
    const n = Math.min(10, count);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const v = 120 + Math.random() * 140;
      this.particles.push({ x, y: y - 4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t0: now, life: 450, color: i % 3 === 0 && perfect ? COLORS.sun : col, r: 2.5 + Math.random() * 2.5, star: i % 2 === 0 });
    }
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
  }

  // A timing chip: "Perfect", "Great · 70 ms late", "Early · 150 ms", "Oops · E4". With a staff,
  // it points at the note just played near the playhead and drifts left with the music;
  // otherwise it floats above the key.
  chip(midi, text, color = COLORS.hit, opts = {}) {
    if (!this.L) return;
    const now = performance.now();
    // One chip per chord: the other notes of the same event don't add their own.
    if (opts.eventId != null && this.chips.some((x) => x.eventId === opts.eventId && now - x.t0 < 400)) return;
    const parts = String(text).split(' · ');
    const c = { midi, main: parts[0], detail: parts.slice(1).join(' · '), color, grade: opts.grade || 'great', errMs: opts.errMs || 0, t0: now, life: 1300, eventId: opts.eventId };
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
      c.y = this.L.kb.y - 30 - same * 44;
    }
    this.chips.push(c);
    if (this.chips.length > 8) this.chips.shift();
  }

  // An expanding ring on the staff at a note that was just played correctly.
  ring(eventId, midi, color = COLORS.hit) {
    if (this.reduced) return;
    if (!this.piece || !this.opts.showStaff || !this.L.staff.h) return;
    const e = this.piece.events.find((x) => x.id === eventId);
    if (!e || !e._notes) return;
    const n = e._notes.find((x) => x.midi === midi) || e._notes[0];
    this.rings.push({ beat: e.beat, staff: e.staff, d: n.d, color, t0: performance.now(), life: 500 });
  }

  // Global canvas x of a notehead centre at `beat` (staff coordinates live inside the paper card).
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
      if (p.land) {
        // capsule that widens along the hit line, white-hot core, then fades
        const e = 1 - (1 - k) * (1 - k);
        const w = p.w * (0.9 + 1.5 * e);
        const h = 12 * (1 - k) + 3;
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.fillStyle = p.gold ? COLORS.sun : p.color;
        roundRect(ctx, p.x - w / 2, p.y - h / 2, w, h, h / 2);
        ctx.fill();
        ctx.globalAlpha = (1 - k) * (1 - k);
        ctx.fillStyle = '#fff';
        roundRect(ctx, p.x - w * 0.3, p.y - h * 0.22, w * 0.6, h * 0.44, h * 0.22);
        ctx.fill();
        // upward light column
        const g = ctx.createLinearGradient(0, p.y - 60, 0, p.y);
        g.addColorStop(0, hexA(p.gold ? COLORS.sun : p.color, 0));
        g.addColorStop(1, hexA(p.gold ? COLORS.sun : p.color, 0.35 * (1 - k)));
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.fillRect(p.x - p.w * 0.45, p.y - 60, p.w * 0.9, 60);
        continue;
      }
      if (p.puff) {
        ctx.globalAlpha = 0.55 * (1 - k);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        const d = 6 + 10 * k;
        ctx.beginPath();
        ctx.moveTo(p.x - p.w * 0.25, p.y - d);
        ctx.lineTo(p.x + p.w * 0.25, p.y - d);
        ctx.stroke();
        ctx.lineCap = 'butt';
        ctx.globalAlpha = 1;
        continue;
      }
      if (p.sweep) {
        const { x: fx, w: fw } = this.L.fall;
        const bx = fx - 120 + (fw + 240) * k;
        const top = this.L.kb.y - 70;
        const g = ctx.createLinearGradient(bx - 90, 0, bx + 90, 0);
        g.addColorStop(0, hexA(p.color, 0));
        g.addColorStop(0.5, hexA(p.color, 0.38 * Math.sin(Math.PI * k)));
        g.addColorStop(1, hexA(p.color, 0));
        ctx.fillStyle = g;
        ctx.fillRect(bx - 90, top, 180, this.L.kb.h + 70);
        continue;
      }
      if (p.keyGlow) {
        const y = this.L.kb.y;
        ctx.globalAlpha = 0.5 * Math.sin(Math.PI * k);
        ctx.fillStyle = p.color;
        roundRect(ctx, p.x + 2, y + 6, p.w - 4, this.L.kb.h - 12, [0, 0, 8, 8]);
        ctx.fill();
        ctx.globalAlpha = 1;
        continue;
      }
      if (p.glow) {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * (1 + k * 0.4));
        g.addColorStop(0, hexA(p.color, 0.55 * (1 - k)));
        g.addColorStop(1, hexA(p.color, 0));
        ctx.fillStyle = g;
        ctx.fillRect(p.x - p.r * 1.5, p.y - p.r * 1.5, p.r * 3, p.r * 3);
        continue;
      }
      if (p.shock) {
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 4 * (1 - k) + 0.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * k, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        continue;
      }
      const t = (now - p.t0) / 1000;
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.fillStyle = p.color;
      const x = p.x + p.vx * t,
        y = p.y + p.vy * t + 300 * t * t,
        r = p.r * (1 - 0.6 * k);
      if (p.star) sparkle(ctx, x, y, r * 1.8);
      else {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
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
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 3 * (1 - k) + 1;
        ctx.beginPath();
        ctx.arc(this._staffX(r.beat), card.y + this._y(r.staff, r.d), this.sp * (0.9 + 1.6 * k), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    this.chips = this.chips.filter((c) => now - c.t0 < c.life);
    // Staff chips: one row above the treble staff, one below the bass staff. The newest chip is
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
      const targetY = key === 'above' ? card.y + this._y(topStaff, STAFF[topStaff].top) - this.sp * 1.2 - 18 : card.y + this._y(botStaff, STAFF[botStaff].bottom) + this.sp * 1.2 + 18;
      const compact = card.h < (this.piece.staves.length > 1 ? 185 : 110);
      const inset = compact ? 14 : 19;
      const y = Math.max(card.y + inset, Math.min(card.y + card.h - inset - 4, targetY));
      for (const c of list) {
        const w = this._chipWidth(c);
        const nx = this._staffX(c.beat);
        let x = nx - w / 2;
        if (x + w > leftLimit - 6) x = leftLimit - 6 - w;
        leftLimit = x;
        // Keep the most recent grade legible at tablet and phone sizes, even
        // when its note has drifted behind the clef or off the left edge.
        const left = card.x + 4;
        if (x < left && c !== list[0]) continue;
        x = Math.max(left, x);
        this._drawChip(c, x, y, w, now, nx, key === 'above' ? 1 : -1, compact);
      }
    }
    for (const c of this.chips) {
      if (c.beat != null) continue;
      const w = this._chipWidth(c);
      const x = Math.max(8, Math.min(this.w - w - 8, c.x - w / 2));
      const k = (now - c.t0) / c.life;
      this._drawChip(c, x, c.y - (this.reduced ? 0 : 26 * Math.min(1, k * 1.4)), w, now, null, 0);
    }
    ctx.globalAlpha = 1;
  }

  _chipWidth(c) {
    const ctx = this.ctx;
    ctx.font = `600 17px ${COLORS.fontDisplay}`;
    let w = ctx.measureText(c.main).width + 50;
    if (c.detail) {
      ctx.font = `800 13px ${COLORS.font}`;
      w += ctx.measureText(`· ${c.detail}`).width + 6;
    }
    return w;
  }

  _drawChip(c, x, y, w, now, noteX, dir, compact = false) {
    const ctx = this.ctx;
    const k = (now - c.t0) / c.life;
    const pop = this.reduced ? 1 : k < 0.1 ? 0.65 + (k / 0.1) * 0.43 : k < 0.18 ? 1.08 - ((k - 0.1) / 0.08) * 0.08 : 1;
    const alpha = k > 0.72 ? Math.max(0, 1 - (k - 0.72) / 0.28) : 1;
    const h = 34;
    const rise = dir && !compact && !this.reduced ? -6 * dir * Math.min(1, k) : 0;
    ctx.save();
    ctx.globalAlpha = alpha * (c === this.chips[this.chips.length - 1] ? 1 : 0.9);
    ctx.translate(x + w / 2, y + rise);
    const scale = compact ? 0.72 : pop;
    ctx.scale(scale, scale);
    ctx.translate(-w / 2, -h / 2);
    const col = c.color;
    const edge = c.grade === 'perfect' ? COLORS.sunEdge : c.grade === 'great' ? COLORS.mintEdge : c.grade === 'wrong' ? COLORS.coralEdge : c.errMs < 0 ? COLORS.earlyEdge : COLORS.lateEdge;
    // pointer towards the note
    if (noteX != null && dir) {
      const px = Math.max(16, Math.min(w - 16, noteX - x));
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      if (dir > 0) {
        ctx.moveTo(px - 7, h - 1);
        ctx.lineTo(px, h + 8);
        ctx.lineTo(px + 7, h - 1);
      } else {
        ctx.moveTo(px - 7, 1);
        ctx.lineTo(px, -8);
        ctx.lineTo(px + 7, 1);
      }
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = edge;
    roundRect(ctx, 0, 4, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    roundRect(ctx, 0, 0, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    roundRect(ctx, 1.25, 1.25, w - 2.5, h - 2.5, (h - 2.5) / 2);
    ctx.stroke();
    // icon disc
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(19, h / 2, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = c.grade === 'perfect' ? COLORS.ink : '#fff';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (c.grade === 'perfect') sparkle(ctx, 19, h / 2, 8);
    else if (c.grade === 'great') {
      ctx.moveTo(13.5, h / 2);
      ctx.lineTo(17.5, h / 2 + 4);
      ctx.lineTo(24.5, h / 2 - 4);
      ctx.stroke();
    } else if (c.grade === 'wrong') {
      ctx.moveTo(15, h / 2 - 4);
      ctx.lineTo(23, h / 2 + 4);
      ctx.moveTo(23, h / 2 - 4);
      ctx.lineTo(15, h / 2 + 4);
      ctx.stroke();
    } else {
      const s = c.errMs < 0 ? -1 : 1;
      ctx.moveTo(19 - 5 * s, h / 2);
      ctx.lineTo(19 + 5 * s, h / 2);
      ctx.moveTo(19 + 1 * s, h / 2 - 4);
      ctx.lineTo(19 + 5 * s, h / 2);
      ctx.lineTo(19 + 1 * s, h / 2 + 4);
      ctx.stroke();
    }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.ink;
    ctx.font = `600 17px ${COLORS.fontDisplay}`;
    ctx.fillText(c.main, 37, h / 2 + 1);
    if (c.detail) {
      const mw = ctx.measureText(c.main).width;
      ctx.font = `800 13px ${COLORS.font}`;
      ctx.fillStyle = '#5E5775';
      ctx.fillText(`· ${c.detail}`, 37 + mw + 6, h / 2 + 1);
    }
    ctx.restore();
  }

  // Reserve the staff for notation and keep the timing meter between the
  // status chips. On smaller screens trim the labels before scaling the track.
  _drawTimingMeter(tm) {
    if (!tm?.profile || this.w < 290) return;
    const ctx = this.ctx;
    const p = tm.profile;
    const full = this.w >= 900;
    const labels = this.w >= 620;
    const trackW = full ? Math.min(200, this.w * 0.19) : labels ? 104 : Math.min(132, this.w * 0.22, this.w - 250);
    const now = performance.now();
    const recent = (tm.recent || []).filter((r) => now - r.t < 6000);
    const avg = recent.length ? recent.reduce((a, r) => a + r.errMs, 0) / recent.length : null;
    const W = trackW + (full ? 236 : labels ? 126 : 30);
    const H = 32;
    const x0 = (this.w - W) / 2;
    const y0 = this.L.strip.y + (this.L.strip.h - H) / 2;
    ctx.fillStyle = COLORS.paper;
    roundRect(ctx, x0, y0, W, H, H / 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.paperLine;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const cy = y0 + H / 2;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `800 14px ${COLORS.font}`;
    if (labels) {
      ctx.fillStyle = COLORS.earlyInk;
      arrow(ctx, x0 + 16, cy, -1, COLORS.earlyInk);
      ctx.fillText('Early', x0 + 26, cy + 1);
    }
    // track
    const tx = x0 + (labels ? 66 : 15), tw = trackW, th = 11;
    const g = ctx.createLinearGradient(tx, 0, tx + tw, 0);
    g.addColorStop(0, COLORS.early);
    g.addColorStop(0.42, '#DDEEFF');
    g.addColorStop(0.5, '#FFFFFF');
    g.addColorStop(0.58, '#FFE9CF');
    g.addColorStop(1, COLORS.late);
    ctx.fillStyle = g;
    roundRect(ctx, tx, cy - th / 2, tw, th, th / 2);
    ctx.fill();
    const range = p.ok;
    const X = (ms) => tx + tw / 2 + (Math.max(-range, Math.min(range, ms)) / range) * (tw / 2 - 6);
    ctx.fillStyle = COLORS.mint;
    ctx.fillRect(X(-p.perfect), cy - th / 2, X(p.perfect) - X(-p.perfect), th);
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(X(0) - 1.5, cy - th / 2 - 3, 3, th + 6);
    recent.slice(-8).forEach((r, i, arr) => {
      const age = (now - r.t) / 6000;
      ctx.globalAlpha = Math.max(0.2, (0.35 + (0.65 * (i + 1)) / arr.length) * (1 - age * 0.7));
      ctx.fillStyle = COLORS.ink;
      roundRect(ctx, X(r.errMs) - 2, cy - th / 2 + 3, 4, th - 6, 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    if (avg != null) {
      const ax = X(avg);
      ctx.fillStyle = COLORS.playhead;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ax - 7, cy - th / 2 - 11);
      ctx.lineTo(ax + 7, cy - th / 2 - 11);
      ctx.lineTo(ax, cy - th / 2 - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (!labels) return;
    const x = tx + tw + 7;
    ctx.fillStyle = COLORS.lateInk;
    ctx.fillText('Late', x, cy + 1);
    arrow(ctx, x + ctx.measureText('Late').width + 9, cy, 1, COLORS.lateInk);
    if (full) {
      const avgTxt = avg == null ? 'avg –' : `avg ${avg >= 0 ? '+' : '−'}${Math.abs(Math.round(avg))} ms`;
      ctx.fillStyle = COLORS.paperLine;
      ctx.fillRect(x + 56, cy - 10, 2, 20);
      ctx.fillStyle = COLORS.staffInk;
      ctx.font = `600 15px ${COLORS.fontDisplay}`;
      ctx.fillText(avgTxt, x + 66, cy + 1);
    }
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
    this._computeLayout();
  }

  setRange(range) {
    this.range = range;
    this._computeLayout();
  }

  // ------------------------------------------------------------------------------------------
  _computeLayout() {
    if (!this.w) return;
    const W = this.w,
      H = this.h;
    const piece = this.piece;
    const showStaff = this.opts.showStaff && piece;
    const showFall = this.opts.showFalling;
    const pad = W < 700 ? 4 : 8;
    const stripH = H < 400 ? 42 : 50;
    const keyWidth = (W - 2 * pad) / this._whiteCount();
    const target = piece ? H * 0.24 : H * 0.34;
    const kbH = Math.round(Math.min(H * 0.32, Math.max(84, Math.min(target, Math.max(115, keyWidth * 5.2)))));
    let staffH = 0;
    if (showStaff) {
      const share = piece.staves.length === 2 ? 0.38 : piece.staves[0] === 'rhythm' ? 0.22 : 0.3;
      staffH = showFall ? Math.round(H * share) : H - kbH - stripH - 8;
    }
    // Paper card (sheet music) on top, the status strip, falling notes, then the keyboard.
    const cardH = Math.max(0, staffH - 6);
    const stripY = showStaff ? staffH + 2 : 0;
    const fallY = stripY + stripH;
    const fallH = H - kbH - fallY;
    this.L = {
      staff: { x: pad, y: 0, w: W - 2 * pad, h: cardH },
      strip: { y: stripY, h: stripH },
      fall: { x: pad, y: fallY, w: W - 2 * pad, h: Math.max(0, fallH) },
      kb: { x: pad, y: H - kbH, w: W - 2 * pad, h: kbH },
    };
    if (!showFall) {
      this.L.fall.h = 0;
      this.L.strip.y = showStaff ? staffH + 2 : 0;
    }
    if (showStaff) {
      const two = piece.staves.length === 2;
      // staff space: grand staff spans ~ (4 + gap + 4) spaces plus room for chips and ledger lines.
      const spans = two ? 22 : piece.staves[0] === 'rhythm' ? 8 : 13;
      this.sp = Math.max(4, Math.min(16, cardH / spans, (W - 2 * pad) / 34));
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
    const whites = this._whiteCount();
    const ww = w / whites;
    this.keys = new Map();
    let wi = 0;
    for (let m = lo; m <= hi; m++) {
      if (!isBlack(m)) {
        this.keys.set(m, { x: x + wi * ww, w: ww, black: false });
        wi++;
      }
    }
    const bw = ww * 0.6;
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
    this.blackH = Math.round(this.L.kb.h * 0.58);
    // Share the same highlight and shadow across unplayed keys.
    const { y, h } = this.L.kb;
    const gradient = (len, stops) => {
      const g = this.ctx.createLinearGradient(0, y, 0, y + len);
      for (const [position, color] of stops) g.addColorStop(position, color);
      return g;
    };
    this.ivory = gradient(h, [[0, '#D8D5EE'], [0.18, '#F5F5FE'], [0.7, '#FFFFFF'], [1, '#F7F6FE']]);
    this.ebony = gradient(this.blackH, [[0, '#231D3F'], [0.75, COLORS.blackKey], [1, '#4A456B']]);
  }

  keyCenter(midi) {
    const k = this.keys && this.keys.get(midi);
    return k ? k.x + k.w / 2 : null;
  }

  // Which key is at a canvas point (for touch input).
  keyAt(px, py) {
    if (!this.L) return null;
    const { y, h } = this.L.kb;
    if (py < y || py > y + h) return null;
    for (const [m, k] of this.keys) if (k.black && py < y + this.blackH && px >= k.x && px <= k.x + k.w) return m;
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
    // Beat pulse (1 on each beat, decaying) for the playhead and the hit line; stronger on beat 1.
    const p = this.piece;
    if (p && state.nowBeat != null && !state.prep) {
      const unit = p.ts && p.ts.compound ? 1.5 : 1;
      const b = (state.pulseBeat ?? state.nowBeat) / unit; // (the view may glide back: the pulse follows the beat)
      const bi = Math.floor(b);
      const per = Math.max(1, Math.round(p.beatsPer / unit));
      this._pulse = this.reduced ? 0 : Math.exp(-(b - bi) * 7);
      this._downbeat = ((bi % per) + per) % per === 0;
      // Wait mode has no beat while it waits for you: breathe gently instead ("your turn").
      if (state.waitMode && (state.pulseBeat ?? state.nowBeat) >= 0) {
        this._pulse = this.reduced ? 0.3 : 0.3 + 0.3 * Math.sin((performance.now() / 1000) * 3.2);
        this._downbeat = true;
      }
    } else this._pulse = 0;
    this._heat += (Math.min(1, (state.streak || 0) / 20) - this._heat) * 0.08;
    if (this.piece && this.opts.showStaff && this.L.staff.h > 0) {
      const c = this.L.staff;
      // paper card with a 3D bottom edge
      ctx.fillStyle = COLORS.paperEdge;
      roundRect(ctx, c.x, c.y + 5, c.w, c.h, 22);
      ctx.fill();
      ctx.fillStyle = COLORS.paper;
      roundRect(ctx, c.x, c.y, c.w, c.h, 22);
      ctx.fill();
      ctx.save();
      roundRect(ctx, c.x + 1, c.y + 1, c.w - 2, c.h - 2, 21);
      ctx.clip();
      ctx.translate(c.x, c.y);
      this._drawStaff(state);
      ctx.restore();
      ctx.strokeStyle = COLORS.paperLine;
      ctx.lineWidth = 2;
      roundRect(ctx, c.x + 1, c.y + 1, c.w - 2, c.h - 2, 21);
      ctx.stroke();
    }
    if (this.opts.showFalling && this.L.fall.h > 0) this._drawFalling(state);
    this._drawKeyboard(state);
    if (state.timingMeter) this._drawTimingMeter(state.timingMeter);
    this._drawFx();
  }

  // How visible things at `beat` are: 1, except before the bar cleared for a bar played again
  // (state.hideBefore), where state.fadeBefore (1 -> 0 while the view glides back) applies.
  _cleared(state, beat) {
    return state.hideBefore != null && beat < state.hideBefore - 1e-6 ? state.fadeBefore ?? 0 : 1;
  }

  _noteColor(state, e, n) {
    if (state.demo && e.beat <= state.nowBeat && state.nowBeat < e.beat + e.dur) return e.hand === 'L' ? COLORS.lhEdge : COLORS.rh;
    const st = state.status && state.status.get(`${e.id}:${n.midi}`);
    if (st) {
      if (st.s === 'hit') {
        if (state.waitMode) return STAFF_GRADE.great;
        if (st.grade === 'perfect') return STAFF_GRADE.perfect;
        if (st.grade === 'great') return STAFF_GRADE.great;
        return st.err < 0 ? STAFF_GRADE.early : STAFF_GRADE.late;
      }
      if (st.s === 'miss') return STAFF_GRADE.miss;
    }
    return null;
  }

  _drawStaff(state) {
    const ctx = this.ctx;
    const p = this.piece;
    const { w, h } = this.L.staff;
    const sp = this.sp;
    // paper
    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(0, 0, w, h);
    const now = state.nowBeat;
    // Noteheads are centred on their moment in time; bar lines sit just before the downbeat.
    const X = (beat) => this.playheadX + (beat - now) * this.pxPerBeat - sp * 0.59;

    // A bar being played again (bar loop): a soft sun band behind it, with its name on top.
    if (state.loopBar) {
      const x0 = X(state.loopBar.from) - sp * 2.0;
      const x1 = X(state.loopBar.to) - sp * 2.0;
      if (x1 > this.headerW && x0 < w) {
        const ba = state.loopBar.a ?? 1; // (it fades in as it is announced, and out when the bar is done)
        ctx.globalAlpha = ba;
        ctx.fillStyle = 'rgba(255,194,61,0.20)';
        roundRect(ctx, x0, 4, x1 - x0, h - 8, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(224,154,11,0.55)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (state.loopBar.label) {
          ctx.font = `800 ${Math.round(Math.max(12, sp * 1.1))}px Nunito, system-ui, sans-serif`;
          const tw = ctx.measureText(state.loopBar.label).width + 18;
          const lx = Math.max(this.headerW + 4, Math.min(w - tw - 4, x0 + 8));
          ctx.fillStyle = '#FFC23D';
          roundRect(ctx, lx, 8, tw, Math.round(sp * 1.1) + 10, 10);
          ctx.fill();
          ctx.fillStyle = '#292349';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(state.loopBar.label, lx + 9, 8 + (Math.round(sp * 1.1) + 10) / 2 + 1);
        }
        ctx.globalAlpha = 1;
      }
    }

    // staff lines
    ctx.strokeStyle = COLORS.staffInk;
    ctx.lineWidth = Math.max(1, sp * 0.1);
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
    const topY = this._y(p.staves[0], STAFF[p.staves[0]].top);
    const botStaff = p.staves[p.staves.length - 1];
    const botY = this._y(botStaff, STAFF[botStaff].bottom);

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

    // playhead band (brightens on each beat)
    const pul = this._pulse * (this._downbeat ? 1 : 0.6);
    ctx.fillStyle = `rgba(111,75,242,${(0.1 + 0.1 * pul).toFixed(3)})`;
    ctx.fillRect(this.playheadX - sp * (1.2 + 0.25 * pul), 0, sp * (2.4 + 0.5 * pul), h);

    // Draw behind the notes so the playhead never crosses out a pitch name.
    // playhead line with a small marker on top
    const phTop = Math.max(sp * 0.5, topY - sp * 1.6),
      phBot = Math.min(h - sp * 0.5, botY + sp * 1.6);
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = COLORS.playhead;
    ctx.lineWidth = 2 + 1.5 * pul;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.playheadX, phTop);
    ctx.lineTo(this.playheadX, phBot);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.playhead;
    const tri = Math.min(phTop - 2, 8 + 3 * pul);
    ctx.beginPath();
    ctx.moveTo(this.playheadX - tri, phTop - tri);
    ctx.lineTo(this.playheadX + tri, phTop - tri);
    ctx.lineTo(this.playheadX, phTop + 1);
    ctx.closePath();
    ctx.fill();

    // events
    const visLo = now - (this.playheadX - this.headerW) / this.pxPerBeat - 1;
    const visHi = now + (w - this.playheadX) / this.pxPerBeat + 1;
    const drawn = [];
    for (const e of p.events) {
      if (e.beat + e.dur < visLo || e.beat > visHi) continue;
      const a = this._cleared(state, e.beat); // (cleared before a bar played again: fading, then gone)
      if (a <= 0.01) continue;
      const x = X(e.beat) + (e.measureRest ? ((p.beatsPer / 2) * this.pxPerBeat - sp * 0.6) : 0);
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

    // wrong-note ghosts (what the player actually played)
    if (state.wrongMarks) {
      for (const wm of state.wrongMarks) {
        const x = X(wm.beat);
        if (x < this.headerW || x > w) continue;
        const staff = p.staves.includes('treble') && (wm.midi >= 60 || !p.staves.includes('bass')) ? 'treble' : p.staves.includes('bass') ? 'bass' : p.staves[0];
        const d = staff === 'rhythm' ? 34 : diatonic(p.key.spell(wm.midi));
        const y = this._y(staff, d);
        ctx.globalAlpha = Math.max(0, 1 - wm.age / 2.5) * 0.85 * (wm.fade ?? 1);
        this._ledger(staff, d, x, COLORS.wrong);
        ctx.fillStyle = COLORS.wrong;
        this._glyph('noteheadBlack', x, y);
        ctx.globalAlpha = 1;
      }
    }

    // header: clefs, key and time signature on a fixed panel
    const hw = this.headerW;
    const grad = ctx.createLinearGradient(hw - sp, 0, hw + sp * 2, 0);
    grad.addColorStop(0, COLORS.paper);
    grad.addColorStop(1, hexA(COLORS.paper, 0));
    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(0, 0, hw - sp, h);
    ctx.fillStyle = grad;
    ctx.fillRect(hw - sp, 0, sp * 3, h);
    ctx.strokeStyle = COLORS.staffInk;
    ctx.lineWidth = Math.max(1, sp * 0.1);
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
    // brace-ish connector
    if (p.staves.length === 2) {
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(sp * 0.45, topY, sp * 0.18, botY - topY);
    }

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
      const col = this._noteColor(state, e, n) || (inWait ? COLORS.playhead : COLORS.ink);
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
      if (this.opts.showNames && staff !== 'rhythm') {
        ctx.fillStyle = head === 'noteheadBlack' ? '#fff' : col;
        ctx.font = `800 ${Math.round(sp * 0.82)}px ${COLORS.font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(n.name, x + offsets[i] + hw / 2, y + sp * 0.04);
      }
    }
    // fingering
    if (this.opts.showFingers && e.fingers && e.fingers.some((f) => f)) {
      ctx.fillStyle = e.hand === 'R' ? COLORS.rhEdge : COLORS.lhEdge;
      ctx.font = `600 ${Math.round(sp * 1.15)}px ${COLORS.fontDisplay}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const s = STAFF[staff];
      // A chord's fingers stack like its notes (the top note's finger on top), kept on the card.
      const fs = e.fingers.filter(Boolean);
      const n = fs.length;
      if (n > 1) ctx.font = `600 ${Math.round(sp * 0.95)}px ${COLORS.fontDisplay}`;
      const lineH = n > 1 ? sp * 0.98 : 0;
      const cardH = this.L.staff.h;
      // A scale's thumb tuck or cross-over: the finger number that lands there gets a dashed ring.
      const ring = (cy) => {
        if (!e.cross || n !== 1) return;
        ctx.save();
        ctx.strokeStyle = '#E09A0B';
        ctx.lineWidth = Math.max(2, sp * 0.2);
        ctx.setLineDash([sp * 0.35, sp * 0.25]);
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
    const colTop = this._noteColor(state, e, notes[notes.length - 1]) || (inWait ? COLORS.playhead : COLORS.ink);
    return {
      e, x, hw,
      yTop: this._y(staff, notes[notes.length - 1].d),
      yBot: this._y(staff, notes[0].d),
      color: colTop,
    };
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
    const ctx = this.ctx;
    ctx.fillStyle = COLORS.inkSoft.replace('0.35', '0.9');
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
  _drawFalling(state) {
    const ctx = this.ctx;
    const { x: fx, y: fy, w, h } = this.L.fall;
    const bottom = fy + h;
    // lane bed with rounded top corners
    ctx.fillStyle = COLORS.lane;
    roundRect(ctx, fx, fy, w, h + 2, [22, 22, 0, 0]);
    ctx.fill();
    ctx.save();
    roundRect(ctx, fx, fy, w, h + 2, [22, 22, 0, 0]);
    ctx.clip();
    // Subtle key shadows in the roll give the falling notes a fixed lane.
    for (const [m, k] of this.keys) {
      if (k.black) {
        ctx.fillStyle = 'rgba(92, 68, 165, 0.035)';
        ctx.fillRect(k.x, fy, k.w, h);
      }
      if (m % 12 === 0) {
        ctx.fillStyle = COLORS.laneC;
        ctx.fillRect(k.x - 1, fy, 2, h);
      } else if (m % 12 === 5) {
        ctx.fillStyle = COLORS.laneLine;
        ctx.fillRect(k.x - 0.5, fy, 1, h);
      }
    }
    const p = this.piece;
    const r = Math.max(4, Math.min(12, this.whiteW * 0.24));
    if (!p) {
      // Free play: everything heard rises up from the keys like a piano roll.
      const pps = h / 5;
      const now = state.nowSec || 0;
      for (const n of state.history || []) {
        const k = this.keys.get(n.midi);
        if (!k) continue;
        const yTop = bottom - (now - n.on) * pps; // the attack rises first
        const yBot = bottom - (now - (n.off ?? now)) * pps;
        if (yBot < fy) continue;
        const top = Math.max(fy, yTop);
        ctx.globalAlpha = n.off ? 0.75 : 1;
        this._noteBlock(k, top, Math.max(6, yBot - top), noteColor(n.midi), noteEdge(n.midi), r);
        ctx.globalAlpha = 1;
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
      const y = bottom - (b - now) * pxb;
      const bar = b % p.beatsPer === 0;
      ctx.fillStyle = bar ? COLORS.laneC : COLORS.laneLine;
      ctx.fillRect(fx, y - (bar ? 1.5 : 0.5), w, bar ? 3 : 1);
    }
    const key = p.key;
    for (const n of p.notes) {
      if (n.beat > now + lookBeats || n.beat + n.dur < now - 0.5) continue;
      const fa = this._cleared(state, n.beat); // (cleared before a bar played again: fading, then gone)
      if (fa <= 0.01) continue;
      const k = this.keys.get(n.midi);
      if (!k) continue;
      const y1 = bottom - (n.beat - now) * pxb;
      const y0 = bottom - (n.beat + n.dur - now) * pxb;
      const st = state.status && state.status.get(n.id);
      let col, edge;
      if (p.rhythmOnly) [col, edge] = [COLORS.rh, COLORS.rhEdge];
      else if (this.opts.noteColors) [col, edge] = [noteColor(n.midi, key), noteEdge(n.midi, key)];
      else [col, edge] = n.hand === 'L' ? [COLORS.lh, COLORS.lhEdge] : [COLORS.rh, COLORS.rhEdge];
      const hit = st && st.s === 'hit';
      if (st && st.s === 'miss') [col, edge] = ['#D8D1EC', '#B9B0D5'];
      const top = Math.max(fy - 20, y0 + 2),
        bot = Math.min(bottom, y1 - 2);
      if (bot <= top) continue;
      // About to land: a soft halo that grows as the note reaches the line ("now!").
      const ahead = (n.beat - now) / Math.max(0.25, p.bpm / 120);
      if (!st && ahead < 1 && ahead > -0.2 && bot - top > 4) {
        const a = Math.max(0, Math.min(1, 1 - ahead));
        const pad = k.black ? 1 : Math.max(2, k.w * 0.1);
        ctx.globalAlpha = (0.25 + 0.45 * a) * fa;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2 + 4 * a;
        roundRect(ctx, k.x + pad - 3, top - 3, k.w - pad * 2 + 6, bot - top + 6, r + 3);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.globalAlpha = (hit ? 0.8 : st && st.s === 'miss' ? 0.7 : 1) * fa;
      this._noteBlock(k, top, bot - top, col, edge, r);
      if (hit) {
        // played: lit from inside while it sounds, with a white flash right after the hit
        const pad = k.black ? 1 : Math.max(2, k.w * 0.1);
        const t = this.landed.get(n.id);
        const flash = t ? Math.max(0, 1 - (performance.now() - t) / 180) : 0;
        ctx.globalAlpha = (0.28 + 0.6 * flash) * fa;
        ctx.fillStyle = '#fff';
        roundRect(ctx, k.x + pad, top, k.w - pad * 2, Math.max(2, bot - top - 1), Math.min(r, (bot - top) / 2));
        ctx.fill();
      }
      // left-hand notes in colour mode get a small dark stripe
      if (this.opts.noteColors && n.hand === 'L' && !p.rhythmOnly && bot - top > 12) {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        roundRect(ctx, k.x + (k.black ? 2 : 6), top + 6, 3, bot - top - 12, 1.5);
        ctx.fill();
      }
      if (this.opts.showNames && !p.rhythmOnly && bot - top >= 30 && k.w > 14) {
        const rr = Math.min(12.5, k.w * 0.3);
        const cx = k.x + k.w / 2,
          cy = bot - rr - 5;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = COLORS.ink;
        ctx.font = `600 ${Math.round(rr * 1.4)}px ${COLORS.fontDisplay}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(noteName(n.midi, key).replace(/-?\d+$/, ''), cx, cy + 1);
      }
      ctx.globalAlpha = 1;
    }
    // fade notes in at the top of the lanes
    const g = ctx.createLinearGradient(0, fy, 0, fy + Math.min(40, h * 0.14));
    g.addColorStop(0, hexA(COLORS.lane, 1));
    g.addColorStop(1, hexA(COLORS.lane, 0));
    ctx.fillStyle = g;
    ctx.fillRect(fx, fy, w, Math.min(40, h * 0.14));
    this._drawTrails(state, fy, bottom);
    ctx.restore();
    this._hitLine(bottom);
  }

  _noteBlock(k, top, hh, col, edge, r) {
    const ctx = this.ctx;
    const pad = k.black ? 1 : Math.max(2, k.w * 0.1);
    const x = k.x + pad,
      ww = k.w - pad * 2;
    if (ww <= 0) return;
    const rr = Math.min(r, ww / 2, hh / 2);
    ctx.fillStyle = edge;
    roundRect(ctx, x, top + 3, ww, hh, rr);
    ctx.fill();
    ctx.fillStyle = col;
    roundRect(ctx, x, top, ww, Math.max(2, hh - 1), rr);
    ctx.fill();
    if (hh > 14 && ww > 10) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      roundRect(ctx, x + 5, top + 4, Math.max(2, ww - 10), 4, 2);
      ctx.fill();
    }
  }

  // The line where notes land. It pulses on the beat and warms from violet to gold with the
  // streak.
  _hitLine(y) {
    const ctx = this.ctx;
    const { x, w } = this.L.fall;
    const pul = this._pulse * (this._downbeat ? 1 : 0.55);
    const heat = this._heat;
    const mix = (a, b, t) => Math.round(a + (b - a) * t);
    const [r, g0, b] = [mix(112, 255, heat), mix(71, 176, heat), mix(237, 40, heat)];
    if (pul > 0.02 || heat > 0.05) {
      const glowH = 26 + 18 * pul;
      const gl = ctx.createLinearGradient(0, y - glowH, 0, y);
      gl.addColorStop(0, `rgba(${r},${g0},${b},0)`);
      gl.addColorStop(1, `rgba(${r},${g0},${b},${(0.1 + 0.22 * pul + 0.12 * heat).toFixed(3)})`);
      ctx.fillStyle = gl;
      ctx.fillRect(x, y - glowH, w, glowH);
    }
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, `rgba(${r},${g0},${b},${(0.35 + 0.25 * pul).toFixed(3)})`);
    g.addColorStop(0.5, `rgba(${r},${g0},${b},${(0.75 + 0.25 * pul).toFixed(3)})`);
    g.addColorStop(1, `rgba(${r},${g0},${b},${(0.35 + 0.25 * pul).toFixed(3)})`);
    ctx.fillStyle = g;
    const th = 5 + 3 * pul;
    roundRect(ctx, x, y - th + 2, w, th, th / 2);
    ctx.fill();
  }

  // Short upward glows for notes the listener hears right now.
  _drawTrails(state, fy, bottom) {
    if (!state.heard) return;
    const ctx = this.ctx;
    for (const [m, info] of state.heard) {
      const k = this.keys.get(m);
      if (!k) continue;
      const col = info.kind === 'bad' ? COLORS.coral : this.opts.noteColors ? noteColor(m, this.piece?.key) : info.hand === 'L' ? COLORS.lh : COLORS.rh;
      const g = ctx.createLinearGradient(0, bottom - 70, 0, bottom);
      g.addColorStop(0, hexA(col, 0));
      g.addColorStop(1, hexA(col, 0.45));
      ctx.fillStyle = g;
      ctx.fillRect(k.x + 1, Math.max(fy, bottom - 70), k.w - 2, Math.min(70, bottom - fy));
    }
  }

  _drawKeyboard(state) {
    const ctx = this.ctx;
    const { x, y, h, w } = this.L.kb;
    const key = this.piece?.key;
    const guide = state.prep || state.guide;
    const felt = 5;
    const gap = Math.min(1.2, this.whiteW * 0.05);
    const depth = Math.min(7, h * 0.05);
    const radius = Math.min(9, this.whiteW * 0.2);
    const blackDepth = Math.min(9, h * 0.06);
    const labelY = y + h - depth - (h - this.blackH - depth) * 0.43;

    // The felt, then the white keys. A played key sinks toward its front
    // edge. Its target stays in place so a held finger never loses the key.
    ctx.fillStyle = COLORS.playhead;
    ctx.fillRect(x, y, w, felt);
    for (const [m, k] of this.keys) {
      if (k.black) continue;
      const info = state.heard?.get(m);
      const hint = this.opts.showHints && state.hints?.get(m);
      const pk = guide?.keys.get(m);
      const left = (info?.hand || hint || pk?.hand) === 'L';
      const col = info?.kind === 'bad' ? COLORS.coral : this.opts.noteColors ? noteColor(m, key) : left ? COLORS.lh : COLORS.rh;
      const edge = info?.kind === 'bad' ? COLORS.coralEdge : this.opts.noteColors ? noteEdge(m, key) : left ? COLORS.lhEdge : COLORS.rhEdge;
      const fill = info ? col : pk || hint ? left ? '#C8F5EC' : COLORS.brandSoft : this.ivory;
      const dy = info && !this.reduced ? depth * 0.67 : 0;
      const l = k.x + gap;
      const width = k.w - 2 * gap;
      const face = h - felt - depth + dy;
      ctx.fillStyle = info ? edge : COLORS.keyEdge;
      roundRect(ctx, l, y + felt, width, h - felt, [0, 0, radius, radius]);
      ctx.fill();
      ctx.fillStyle = fill;
      roundRect(ctx, l, y + felt, width, face, [0, 0, radius, radius]);
      ctx.fill();
      if (k.w > 14) {
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 1;
        roundRect(ctx, l + 1, y + felt + 1, width - 2, face - 2, [0, 0, radius, radius]);
        ctx.stroke();
      }
      if (pk && !info && k.w >= 9) {
        this._fingerDisc(m, k, pk, labelY, key);
        continue;
      }
      const cx = k.x + k.w / 2;
      const cy = labelY + dy;
      const name = key ? noteName(m, key).replace(/-?\d+$/, '') : STEP_LETTERS[m % 12];
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if ((hint || info) && k.w > 16) {
        const r = Math.min(15, k.w * 0.32, h * 0.13);
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        if (!info) {
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.min(3, r / 3);
          ctx.stroke();
        }
        ctx.fillStyle = COLORS.ink;
        ctx.font = `600 ${Math.round(r * 1.28)}px ${COLORS.fontDisplay}`;
        ctx.fillText(name, cx, cy + 1);
      } else if ((m % 12 === 0 && k.w > 14) || (this.opts.showNames && k.w >= 28)) {
        const middle = m === 60;
        const label = m % 12 === 0 ? `C${m / 12 - 1}` : name;
        ctx.fillStyle = middle ? COLORS.rhEdge : '#706B8D';
        ctx.font = `${middle ? 900 : 800} ${Math.round(Math.min(17, k.w * 0.45, h * 0.16))}px ${COLORS.font}`;
        ctx.fillText(label, cx, cy, width - 2);
        if (middle) {
          roundRect(ctx, cx - width / 5, cy + Math.min(12, h * 0.11), width * 0.4, 3, 1.5);
          ctx.fill();
        }
      }
    }
    if (guide) this._prepGlow(guide, false);

    // The raised black keys cast a short shadow and catch the light on the
    // front bevel. Their actual lower edges are shared with keyAt().
    for (const [m, k] of this.keys) {
      if (!k.black) continue;
      const info = state.heard?.get(m);
      const hint = this.opts.showHints && state.hints?.get(m);
      const pk = guide?.keys.get(m);
      const left = (info?.hand || hint || pk?.hand) === 'L';
      const col = info?.kind === 'bad' ? COLORS.coralEdge : this.opts.noteColors && (!pk || info) ? noteEdge(m, key) : left ? COLORS.lhEdge : COLORS.rhEdge;
      const dy = info && !this.reduced ? blackDepth * 0.65 : 0;
      const top = y + felt;
      const face = this.blackH - felt - blackDepth + dy;
      const r = Math.min(k.w * 0.21, 7);
      ctx.fillStyle = 'rgba(34,26,76,0.13)';
      roundRect(ctx, k.x - gap * 1.5, top, k.w + 3 * gap, this.blackH - felt + (info ? 1 : 4), [0, 0, r, r]);
      ctx.fill();
      ctx.fillStyle = '#191632';
      roundRect(ctx, k.x, top, k.w, this.blackH - felt, [0, 0, r, r]);
      ctx.fill();
      ctx.fillStyle = info || hint || pk ? col : this.ebony;
      roundRect(ctx, k.x + gap, top, k.w - gap * 2, face, [0, 0, r, r]);
      ctx.fill();
      if (k.w > 9) {
        ctx.fillStyle = 'rgba(255,255,255,0.27)';
        roundRect(ctx, k.x + k.w * 0.17, top + face - 5, k.w * 0.66, 2, 1);
        ctx.fill();
      }
      const finger = !info && pk?.finger;
      if (finger || ((info || hint || this.opts.showNames) && k.w > 17)) {
        const name = key ? noteName(m, key).replace(/-?\d+$/, '') : STEP_LETTERS[m % 12];
        ctx.fillStyle = info || hint || pk ? '#fff' : '#DED8FB';
        ctx.font = `600 ${Math.round(Math.min(17, k.w * (finger ? 1.35 : 0.6), face * 0.38))}px ${COLORS.fontDisplay}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(finger ? String(finger) : name, k.x + k.w / 2, top + face * 0.64, k.w * 0.82);
      }
    }
    if (guide) {
      this._prepGlow(guide, true);
      if (!guide.guide) this._drawPrep(guide);
    }
  }

  // Pulsing outline on the first notes to play (white keys under the black ones).
  _prepGlow(prep, black) {
    const ctx = this.ctx;
    const { y } = this.L.kb;
    const pulse = this.reduced ? 0.7 : 0.5 + 0.5 * Math.sin((performance.now() / 1000) * 5);
    for (const [m, pk] of prep.keys) {
      const k = this.keys.get(m);
      if (!pk.first || !k || k.black !== black) continue;
      const col = prep.anyKey != null ? COLORS.sun : pk.hand === 'L' ? COLORS.lh : COLORS.rh;
      const bh = k.black ? this.blackH : this.L.kb.h;
      ctx.strokeStyle = hexA(col, 0.45 + 0.45 * pulse);
      ctx.lineWidth = Math.min(k.w * 0.25, 3 + 3 * pulse);
      roundRect(ctx, k.x - 1, y + 2, k.w + 2, bh - 4, [4, 4, 10, 10]);
      ctx.stroke();
    }
  }

  // A white key in the "get ready" hand position: finger number in a disc of the hand's colour,
  // with the note's letter above it.
  _fingerDisc(m, k, pk, cy, key) {
    const ctx = this.ctx;
    const col = pk.hand === 'L' ? COLORS.lhEdge : COLORS.rh;
    const rr = Math.min(15, k.w * 0.32, this.L.kb.h * 0.11);
    const cx = k.x + k.w / 2;
    const label = key ? noteName(m, key).replace(/-?\d+$/, '') : STEP_LETTERS[m % 12];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (k.w < 19) {
      ctx.fillStyle = COLORS.ink;
      ctx.font = `600 ${Math.min(14, Math.round(k.w * 1.1))}px ${COLORS.fontDisplay}`;
      ctx.fillText(pk.finger ? String(pk.finger) : label, cx, cy, k.w - 2);
      return;
    }
    ctx.fillStyle = pk.finger ? col : '#fff';
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.fill();
    if (!pk.finger) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.fillStyle = pk.finger ? '#fff' : COLORS.ink;
    ctx.font = `700 ${Math.round(rr * 1.25)}px ${COLORS.fontDisplay}`;
    ctx.fillText(pk.finger ? String(pk.finger) : label, cx, cy + 1);
    if (pk.finger && this.L.kb.h >= 125 && k.w > 25) {
      ctx.fillStyle = COLORS.ink;
      ctx.font = `800 ${Math.round(Math.min(16, k.w * 0.3))}px ${COLORS.font}`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(label, cx, cy - rr - 5);
    }
  }

  // "Get ready" extras: a bracket naming each hand over its position, an "ANY KEY" tag for
  // rhythm drills and a "middle C" flag for beginners.
  _drawPrep(prep) {
    const ctx = this.ctx;
    const { y } = this.L.kb;
    // Bracket per hand above its keys.
    const byHand = new Map();
    for (const [m, pk] of prep.keys) {
      const k = this.keys.get(m);
      if (!k) continue;
      const b = byHand.get(pk.hand) || { x0: Infinity, x1: -Infinity };
      b.x0 = Math.min(b.x0, k.x);
      b.x1 = Math.max(b.x1, k.x + k.w);
      byHand.set(pk.hand, b);
    }
    const by = y - 34;
    const left = byHand.get('L'), right = byHand.get('R');
    const tight = left && right && right.x0 + right.x1 - left.x0 - left.x1 < 226;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [hand, b] of byHand) {
      if (prep.anyKey != null) break;
      const col = hand === 'L' ? COLORS.lhEdge : COLORS.rh;
      const label = (hand === 'L' ? 'LEFT' : 'RIGHT') + (tight ? '' : ' HAND');
      ctx.font = `800 13px ${COLORS.font}`;
      const lw = ctx.measureText(label).width + 22;
      const x0 = b.x0 + 3;
      const x1 = Math.max(b.x1 - 3, x0);
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, by + 18);
      ctx.lineTo(x0, by + 11);
      ctx.lineTo(x1, by + 11);
      ctx.lineTo(x1, by + 18);
      ctx.stroke();
      const cx = Math.min(this.w - lw / 2, Math.max(lw / 2, (x0 + x1) / 2));
      ctx.fillStyle = col;
      roundRect(ctx, cx - lw / 2, by, lw, 22, 11);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, cx, by + 11.5);
    }
    if (prep.anyKey != null) {
      const k = this.keys.get(prep.anyKey);
      if (k) this._flag(k.x + k.w / 2, by, 'ANY KEY', COLORS.sun, COLORS.ink);
    }
    if (prep.middleC && this.keys.get(60) && !(prep.keys.has(60) && prep.anyKey == null)) {
      const k = this.keys.get(60);
      // A label on the last key must stay on the canvas. Hide it when
      // there is no space between the hand position and middle C.
      if (this.w >= 600 && prep.anyKey == null && [...byHand.values()].every((b) => b.x1 < k.x - 55 || b.x0 > k.x + k.w + 55))
        this._flag(k.x + k.w / 2, by, 'MIDDLE C', '#fff', COLORS.ink, COLORS.inkSoft);
    }
  }

  _flag(cx, y, text, bg, ink, stroke) {
    const ctx = this.ctx;
    ctx.font = `800 13px ${COLORS.font}`;
    const w = ctx.measureText(text).width + 22;
    const target = cx;
    cx = Math.max(w / 2 + 2, Math.min(this.w - w / 2 - 2, cx));
    ctx.fillStyle = bg;
    roundRect(ctx, cx - w / 2, y, w, 22, 11);
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(target - 6, y + 21);
    ctx.lineTo(target + 6, y + 21);
    ctx.lineTo(target, y + 29);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, y + 11.5);
  }
}

const STEP_LETTERS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
  else ctx.rect(x, y, w, h);
}

// '#RRGGBB' + alpha -> rgba()
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// A 4-point sparkle centred at (x, y).
function sparkle(ctx, x, y, r) {
  const q = r * 0.3;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + q, y - q);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + q, y + q);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - q, y + q);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - q, y - q);
  ctx.closePath();
  ctx.fill();
}

// A small arrow for the meter labels (dir -1 = left / early, +1 = right / late).
function arrow(ctx, x, y, dir, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 5 * dir * -1, y);
  ctx.lineTo(x + 5 * dir, y);
  ctx.moveTo(x + 1 * dir, y - 4);
  ctx.lineTo(x + 5 * dir, y);
  ctx.lineTo(x + 1 * dir, y + 4);
  ctx.stroke();
  ctx.restore();
}
