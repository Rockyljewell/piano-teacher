// A single graded exercise. Keep the audio clock (used by the transcriber and
// grader) separate from the file clock, which excludes pauses and lost input.
import { pcm16, wavHeader } from './wav.js';

export const MAX_SECONDS = 180;
const round = x => Math.round(x * 10000) / 10000;
const select = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] != null).map(k => [k, o[k]]));

// Intentionally exclude device IDs, mic labels, other lessons and prior notes.
function diagnostic(audio) {
  const d = audio.diagnostics();
  return {
    context: d.context, audioSession: d.audioSession, levels: d.levels,
    mic: select(d.mic?.track?.settings, ['sampleRate', 'channelCount', 'echoCancellation', 'autoGainControl', 'noiseSuppression', 'latency']),
    listener: select(d.listener, ['mode', 'engine', 'load', 'gaps', 'errors', 'chunkRate']),
    health: select(d.health, ['ok', 'context', 'mic', 'reason']),
  };
}

export class LessonTake {
  constructor(audio, session, activity, settings, onEnd) {
    this.audio = audio;
    this.session = session;
    this.onEnd = onEnd;
    this.createdAt = new Date().toISOString();
    this.sr = audio.ctx.sampleRate;
    this.parts = [];
    this.heard = [];
    this.events = [];
    this.grades = new Map();
    this.piece = session.piece;
    this.title = activity.label || this.piece.title || 'Level ' + session.level;
    this.details = {
      ...select(activity, ['kind', 'level', 'lesson', 'seed', 'songId', 'arrangementId', 'hands', 'check']),
      key: this.piece.key?.name, timeSignature: this.piece.tsName, measures: this.piece.measures,
      mode: session.mode, bpm: session.bpm, countIn: session.countIn,
      settings: select(settings, ['sensitivity', 'noisyRoom', 'latencyMs', 'autoLatency', 'metronome', 'repeatBars', 'pianoTone']),
      initial: diagnostic(audio),
    };
    this.unsubscribe = [
      audio.on('detected', n => {
        if (this.active && n.t >= this.active.from) this.heard.push({ at: n.t, ...select(n, ['midi', 'confidence', 'gated', 'delayMs']) });
      }),
      audio.on('noteon', e => {
        if (this.active && e.source !== 'mic') this.events.push({ type: 'input', at: e.time, midi: e.midi, source: e.source });
      }),
      audio.on('health', h => this.event('health', select(h, ['ok', 'context', 'mic', 'reason', 'needsGesture']))),
    ];
  }

  event(type, fields = {}) {
    this.events.push({ at: this.audio.now(), type, ...fields });
  }

  grade(ev) {
    const s = this.session;
    const item = select(ev, ['midi', 'grade', 'errMs', 'bar', 'attempt', 'tries', 'bpm', 'scale', 'beat', 'expected', 'wait', 'octave', 'mode', 'slowed', 'reason']);
    if (ev.note) {
      const n = ev.note;
      const st = s.status.get(n.id);
      // Capture the due time on this pass. Rewinds and tempo changes will
      // overwrite the session's clock before the score screen appears.
      const at = ev.wait ? st?.t : s.timeOfBeat(n.beat);
      this.grades.set(n.id, { status: st, at, dur: n.dur * s.spb });
      item.id = n.id;
      item.midi = n.midi;
      item.due = at;
    }
    this.event(ev.type, item);
  }

  // A stop can finish asynchronously after a resume. Preserve the order in
  // which segments began, rather than the order in which the worker replied.
  resume() {
    if (this.active || this.closed) return;
    const elapsed = this.parts.reduce((sum, part) => sum + part.seconds, 0);
    if (elapsed >= MAX_SECONDS) return this.onEnd('limit');
    const part = { from: this.audio.now(), chunks: [], seconds: 0 };
    let resolve;
    part.done = new Promise(r => { resolve = r; });
    this.parts.push(part);
    this.active = part;
    const end = reason => {
      resolve();
      if (reason === 'error' || reason === 'interrupted') this.interrupted = true;
      if (this.active !== part) return;
      part.seconds = Math.max(0, this.audio.now() - part.from);
      this.active = null;
      if (!this.closed) this.onEnd(reason);
    };
    part.handle = this.audio.startLessonCapture({
      maxSeconds: MAX_SECONDS - elapsed,
      onChunk: ({ samples, startFrame, sampleRate }) => {
        if (this.discarded || sampleRate !== this.sr || !samples.length) return;
        part.chunks.push({ startFrame, data: pcm16(samples) });
      },
      onEnd: end,
    });
    if (!part.handle) return end('error');
    this.event(this.parts.length > 1 ? 'resume' : 'start');
  }

  pause(reason = 'pause') {
    const part = this.active;
    if (!part) return;
    this.active = null;
    part.seconds = Math.max(0, this.audio.now() - part.from);
    this.event(reason);
    part.handle.stop();
  }

  async finish(reason, result) {
    this.closed = true;
    this.discarded = reason === 'discard';
    this.pause(reason);
    for (const off of this.unsubscribe) off();
    if (this.discarded) return null;
    const final = diagnostic(this.audio);
    // A manual stop leaves the exercise playable while the worker flushes.
    const { spb, status } = this.session;
    const statuses = new Map(status);
    await Promise.all(this.parts.map(p => p.done));
    const sr = this.sr;
    const segments = [];
    const data = [];
    let frames = 0;
    for (const part of this.parts) {
      let segment;
      for (const { startFrame, data: bytes } of part.chunks) {
        const n = Math.min(bytes.byteLength / 2, MAX_SECONDS * sr - frames);
        if (n <= 0) break;
        if (!segment || startFrame !== segment.startFrame + segment.frames) {
          segment = { startFrame, fileFrame: frames, frames: 0 };
          segments.push(segment);
        }
        segment.frames += n;
        frames += n;
        data.push(new Uint8Array(bytes, 0, n * 2));
      }
    }
    if (!frames) return null;
    const fileTime = at => {
      if (at == null) return null;
      const frame = Math.round(at * sr);
      const p = segments.find(seg => frame >= seg.startFrame && frame < seg.startFrame + seg.frames);
      return p ? round((p.fileFrame + frame - p.startFrame) / sr) : null;
    };
    const stamp = ({ at, due, ...rest }) => ({
      ...rest, t: fileTime(at), contextTime: round(at), ...(due == null ? {} : { due: fileTime(due) }),
    });
    const expected = this.piece.notes.map(n => {
      const st = statuses.get(n.id);
      const g = this.grades.get(n.id);
      return {
        id: n.id, midi: n.midi, hand: n.hand, beat: n.beat, beats: n.dur,
        t: st && st === g?.status ? fileTime(g.at) : null, dur: round(g?.dur ?? n.dur * spb),
        graded: st?.s ?? 'ungraded', grade: st?.grade, errMs: st?.err == null ? null : Math.round(st.err * 1000),
      };
    });
    const duration = frames / sr;
    const log = {
      schema: 'maestro-lesson-v1', ...this.details, final,
      recording: {
        sampleRate: sr, seconds: round(duration), segments, reason, interrupted: !!this.interrupted,
        timeline: 't is seconds into the WAV. Expected t is due time in tempo mode and matched time in wait mode. Null marks unavailable timing. Segment startFrame uses the AudioContext clock.',
      },
      expected, heard: this.heard.map(stamp).filter(n => n.t != null), events: this.events.map(stamp),
      result: result ? select(result, ['mode', 'score', 'noteAcc', 'hits', 'total', 'extras', 'ignored', 'timing', 'medianErrMs', 'loopCount', 'loops']) : null,
    };
    return {
      id: crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-'),
      createdAt: this.createdAt, title: this.title, duration, log,
      audio: new Blob([wavHeader(frames, sr), ...data], { type: 'audio/wav' }),
    };
  }
}
