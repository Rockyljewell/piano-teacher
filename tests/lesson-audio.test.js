// The same Listener is used on the main thread or behind the worker channel.
// Exercise both delivery orders without depending on a microphone or wall-clock input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine } from '../js/audio/audio.js';
import { Listener } from '../js/audio/listener.js';

const sr = 44100;
const block = (n, value = 0.01) => new Float32Array(n).fill(value);

async function rig(t) {
  const a = new AudioEngine({ worker: false, env: { AudioWorkletNode: null, document: null, window: null } });
  a.ctx = {
    sampleRate: sr, state: 'running', currentTime: 0,
    createGain: () => ({ gain: {}, connect() {} }),
    createScriptProcessor: () => ({ connect() {} }),
  };
  await a._buildPipeline();
  t.after(() => a.dispose());
  a._local.tr.push = () => {}; // isolate the recorder from note recognition
  a._micWanted = true;
  a.track = { readyState: 'live', enabled: true };
  a._gotChunk = true;
  a.st.lastChunkWall = performance.now();
  return a;
}

function take(a, opts = {}) {
  const chunks = [];
  const ends = [];
  const handle = a.startLessonCapture({ onChunk: (part) => chunks.push(part), onEnd: (reason) => ends.push(reason), ...opts });
  assert.ok(handle);
  return { chunks, ends, stop: handle.stop };
}

test('capture needs a live mic, never requests one and has no buffer by default', async (t) => {
  const a = await rig(t);
  let requests = 0;
  a.env.getUserMedia = () => { requests++; };
  const opts = { onChunk() {} };
  a.track.muted = true;
  assert.equal(a.startLessonCapture(opts), null);
  a.track.muted = false;
  a.ctx.state = 'suspended';
  assert.equal(a.startLessonCapture(opts), null);
  a.ctx.state = 'running';
  for (const maxSeconds of [0, -1, NaN, Infinity]) assert.equal(a.startLessonCapture({ ...opts, maxSeconds }), null);
  a.stopMic();
  assert.equal(a.startLessonCapture(opts), null);
  assert.equal(requests, 0);
  assert.equal(a._local.lesson, null);
});

test('one-second PCM chunks are contiguous, even through gates, soft resets and a separate diagnostic recording', async (t) => {
  const a = await rig(t);
  a.ctx.currentTime = 100 / sr;
  const capture = take(a);
  const diagnostic = a.recordMic(0.1);
  const release = a.hold('voice');
  const pcm = Float32Array.from({ length: 2 * sr + 437 }, (_, i) => i / sr - 1);
  for (let i = 0; i < pcm.length; i += 256) {
    if (i === 4096) release();
    a._local.push(pcm.subarray(i, i + 256), i);
  }
  assert.deepEqual((await diagnostic).samples, pcm.slice(0, sr / 10));
  assert.equal(capture.chunks.length, 2);
  capture.stop();
  capture.stop();
  a._local.push(block(1024), pcm.length);
  assert.deepEqual(capture.ends, ['stopped']);
  assert.equal(capture.chunks.length, 3);
  let frame = 100; // exclude queued audio from before the capture began
  for (const { samples, sampleRate, startFrame } of capture.chunks) {
    assert.equal(sampleRate, sr);
    assert.equal(startFrame, frame);
    assert.deepEqual(samples, pcm.slice(frame, frame + sr));
    frame += samples.length;
  }
  assert.equal(frame, pcm.length);
  assert.equal(a._local.lesson, null);
});

test('raw detection log includes gated mic notes without playing or grading them', async (t) => {
  const a = await rig(t);
  const detected = [];
  const graded = [];
  a.on('detected', (e) => detected.push(e));
  a.on('noteon', (e) => graded.push(e.midi));
  a._onListenerMsg({ type: 'noteon', midi: 60, t: 1, vel: 0.5, confidence: 0.83 });
  const release = a.hold('voice');
  a._onListenerMsg({ type: 'noteon', midi: 62, t: 2, vel: 0.5, confidence: 0.91 });
  release();
  assert.deepEqual(detected, a.recentNotes);
  assert.deepEqual(detected.map(({ midi, gated }) => [midi, gated]), [[60, false], [62, true]]);
  assert.deepEqual(graded, [60]);
});

test('sample cap includes only the final partial block and stop can run within onChunk', async (t) => {
  const a = await rig(t);
  const result = take(a, { maxSeconds: 1.25 });
  assert.equal(a.startLessonCapture({ onChunk() {} }), null);
  a._local.push(block(sr * 2), 0);
  result.stop();
  assert.deepEqual(result.chunks.map((c) => c.samples.length), [sr, sr / 4]);
  assert.deepEqual(result.ends, ['limit']);
  let count = 0;
  const next = take(a, { onChunk() { count++; next.stop(); } });
  a._local.push(block(sr * 3), 2 * sr);
  assert.equal(count, 1);
  assert.deepEqual(next.ends, ['stopped']);
});

test('ScriptProcessor callback jitter does not split a continuous recording', async (t) => {
  const a = await rig(t);
  const c = take(a);
  for (let i = 0; i < 45; i++) a._local.push(block(1024), 512 + i * 1024 + (i % 2) * 128);
  c.stop();
  assert.deepEqual(c.chunks.map(p => [p.startFrame, p.samples.length]), [[512, sr], [512 + sr, 45 * 1024 - sr]]);
});

test('track loss, frame gaps, hard reset and disposal end capture once and clear the buffer', async (t) => {
  for (const stop of [
    (a) => a.stopMic(),
    (a) => { a.track.readyState = 'ended'; a._check('track-ended'); },
    (a) => a._local.push(block(300), sr),
    (a) => a.tr.reset({ hard: true, epoch: 1 }),
    (a) => a.dispose(),
  ]) {
    const a = await rig(t);
    const c = take(a);
    a._local.push(block(129), 0);
    stop(a);
    c.stop();
    assert.deepEqual(c.ends, ['interrupted']);
    assert.deepEqual(c.chunks.map((part) => part.samples.length), [129]);
    assert.equal(a._local.lesson, null);
  }
});

test('queued worker flushes remain tied to their own take, clipped at the stop frame', async (t) => {
  const a = await rig(t);
  const replies = [];
  const worker = new Listener(sr, { engine: 'dsp' }, (m, transfer) => replies.push(structuredClone(m, { transfer })));
  worker.tr.push = () => {};
  a.mode = 'worker';
  a.worker = { postMessage: (m) => worker.command(m), terminate() {} };
  const first = take(a);
  worker.push(block(375, 0.5), 0);
  a.ctx.currentTime = 351 / sr;
  first.stop();
  const next = take(a);
  first.stop();
  worker.push(block(64, 0.75), 375);
  a.ctx.currentTime = 439 / sr;
  next.stop();
  assert.equal(first.ends.length, 0);
  for (const msg of replies) a._onListenerMsg(msg);
  for (const msg of replies) a._onListenerMsg(msg); // late stale messages
  assert.deepEqual(first.ends, ['stopped']);
  assert.deepEqual(first.chunks[0].samples, block(351, 0.5));
  assert.deepEqual(next.ends, ['stopped']);
  assert.deepEqual(next.chunks.map((part) => part.startFrame), [375]);
  assert.deepEqual(next.chunks[0].samples, block(64, 0.75));
});

test('a worker restart invalidates pending stops and active sessions before replacing the worker', async (t) => {
  const a = await rig(t);
  const commands = [];
  a.mode = 'worker';
  a.worker = { postMessage: m => commands.push(m), terminate() {} };
  a._startWorker = async () => false;
  const first = take(a);
  first.stop();
  const second = take(a);
  await a._restartWorker('test');
  for (const { id } of commands) a._onListenerMsg({ type: 'lessonEnd', id, reason: 'stopped' });
  assert.deepEqual(first.ends, ['interrupted']);
  assert.deepEqual(second.ends, ['interrupted']);
  assert.equal(a._captures.size, 0);
  assert.equal(a._local.epoch, a._epoch, 'replacement listener uses the current microphone epoch');
});

test('a nonresponding worker and a failed consumer terminate without affecting transcription', async (t) => {
  const a = await rig(t);
  const bad = take(a, { onChunk() { throw new Error('storage unavailable'); } });
  a._local.push(block(sr), 0);
  assert.deepEqual(bad.ends, ['error']);
  assert.equal(a._local.lesson, null);
  assert.equal(a.micWanted, true);
  a.worker = { postMessage() {}, terminate() {} };
  a.mode = 'worker';
  a.hc.workerStaleMs = 10;
  const stalled = take(a);
  stalled.stop();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(stalled.ends, ['error']);
  assert.equal(a._captures.size, 0);
});

test('an unresponsive main thread cannot accumulate unbounded raw audio in the worker queue', () => {
  const events = [];
  const l = new Listener(sr, { engine: 'dsp' }, (m) => events.push(m.type === 'lessonEnd' ? m.reason : m.type));
  l.tr.push = () => {};
  l.command({ type: 'lessonStart', id: 1, epoch: 0, fromFrame: 0, maxFrames: sr * 60 });
  for (let i = 0; i < 10; i++) l.push(block(sr), sr * i);
  assert.deepEqual(events, ['lessonChunk', 'lessonChunk', 'lessonChunk', 'lessonChunk', 'error']);
  assert.equal(l.lesson, null);
});
