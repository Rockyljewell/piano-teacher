import test from 'node:test';
import assert from 'node:assert/strict';
import { LessonTake, MAX_SECONDS } from '../js/audio/lesson-take.js';

function fixture() {
  const listeners = new Map();
  const captures = [];
  const ends = [];
  const audio = {
    t: 10, ctx: { sampleRate: 1000 },
    now() { return this.t; },
    on(kind, handler) {
      listeners.set(kind, handler);
      return () => listeners.delete(kind);
    },
    diagnostics() {
      return {
        mic: { track: { label: 'private label', settings: { deviceId: 'private ID', sampleRate: 1000 } } },
        listener: { engine: 'hybrid' }, recentNotes: ['private history'],
      };
    },
    startLessonCapture(options) {
      const part = {
        ...options,
        stop() { this.stopped = true; },
        send(startFrame, length, value = 0) {
          this.onChunk({ startFrame, sampleRate: 1000, samples: new Float32Array(length).fill(value) });
        },
      };
      captures.push(part);
      return part;
    },
  };
  const notes = [60, 62].map((midi, id) => ({ id, midi, beat: id, dur: 1 }));
  const session = {
    piece: { notes }, status: new Map(), startT: 10.25, spb: 0.5, mode: 'tempo',
    timeOfBeat(beat) { return this.startT + beat * this.spb; },
  };
  const take = new LessonTake(audio, session, { level: 1, label: 'My exercise' }, { latencyMs: 5, name: 'private name' }, e => ends.push(e));
  return { audio, session, notes, take, captures, listeners, ends };
}

test('a late worker flush preserves the WAV order, timing, repeat history and privacy', async () => {
  const { audio, session, notes, take, captures, listeners } = fixture();
  take.resume();
  listeners.get('detected')({ midi: 57, t: 9.75 }); // predates the recording
  listeners.get('detected')({ midi: 61, t: 10.1, confidence: 0.4, gated: true });
  audio.t = 10.5;
  session.status.set(0, { s: 'miss' });
  take.grade({ type: 'miss', note: notes[0] });
  take.pause();
  assert.equal(captures[0].stopped, true);
  listeners.get('detected')({ midi: 58, t: 12 });
  audio.t = 20;
  take.resume();
  assert.equal(captures[1].maxSeconds, MAX_SECONDS - 0.5);
  take.grade({ type: 'loop', bar: 1, attempt: 2 });
  session.startT = 20.1;
  audio.t = 20.2;
  session.status.set(0, { s: 'hit', grade: 'great', err: 0.08, t: 20.18 });
  take.grade({ type: 'hit', note: notes[0], grade: 'great', errMs: 80 });
  listeners.get('detected')({ midi: 60, t: 20.18 });
  listeners.get('noteon')({ midi: 60, time: 20.18, source: 'mic' });
  listeners.get('noteon')({ midi: 62, time: 20.25, source: 'touch' });
  session.status.set(1, { s: 'hit', grade: 'perfect', t: 20.25 });
  take.grade({ type: 'hit', wait: true, note: notes[1] });
  session.startT = 90;
  audio.t = 20.4;
  const saved = take.finish('complete', { score: 90, history: 'private history' });
  assert.equal(listeners.size, 0);
  captures[1].send(20000, 400, 1);
  captures[1].onEnd('stopped');
  captures[0].send(10000, 500, -1);
  captures[0].onEnd('stopped');
  const { audio: blob, log, duration } = await saved;
  assert.equal(duration, 0.9);
  const wav = Buffer.from(await blob.arrayBuffer());
  assert.equal(wav.readInt16LE(44), -32768);
  assert.equal(wav.readInt16LE(44 + 2 * 500), 32767);
  assert.deepEqual(log.heard.map(n => n.t), [0.1, 0.68]);
  assert.equal(log.heard[0].gated, true);
  assert.deepEqual(log.events.filter(e => e.type === 'input').map(e => e.source), ['touch']);
  assert.deepEqual(log.events.filter(e => 'due' in e).map(e => e.due), [0.25, 0.6, 0.75]);
  assert.deepEqual(log.expected.map(n => n.t), [0.6, 0.75]);
  assert.equal(log.expected[0].errMs, 80);
  assert.equal(log.result.score, 90);
  assert.doesNotMatch(JSON.stringify(log), /private/);
});

test('a partial take never includes later grades or audio that exceeds its total limit', async () => {
  const { audio, session, take, captures, ends } = fixture();
  take.resume();
  captures[0].send(10000, 3000);
  audio.t += 3;
  captures[0].onEnd('interrupted');
  assert.deepEqual(ends, ['interrupted']);
  take.resume();
  assert.equal(captures[1].maxSeconds, MAX_SECONDS - 3);
  const saved = take.finish('stopped');
  session.status.set(0, { s: 'miss' });
  captures[1].send(13000, MAX_SECONDS * 1000);
  captures[1].onEnd('stopped');
  const { log, duration } = await saved;
  assert.equal(log.expected[0].graded, 'ungraded');
  assert.equal(log.recording.interrupted, true);
  assert.equal(log.recording.reason, 'stopped');
  assert.equal(duration, MAX_SECONDS);
});

test('discard and empty captures free callbacks and never produce an empty file', async () => {
  const { take, captures, listeners } = fixture();
  take.resume();
  assert.equal(await take.finish('discard'), null);
  assert.equal(listeners.size, 0);
  assert.equal(captures[0].stopped, true);
  captures[0].send(10000, 250);
  captures[0].onEnd('stopped');
  assert.equal(take.parts[0].chunks.length, 0);
  const empty = fixture();
  empty.audio.startLessonCapture = () => null;
  empty.take.resume();
  assert.deepEqual(empty.ends, ['error']);
  assert.equal(await empty.take.finish('error'), null);
});
