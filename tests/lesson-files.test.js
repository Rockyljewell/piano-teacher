import assert from 'node:assert/strict';
import test from 'node:test';
import { unzip } from './read-lesson-zip.js';
import { buildLessonBundle, clearLessonTakes, loadLessonTakes, saveLessonTake } from '../js/audio/lesson-files.js';
import { encodeWav } from '../js/audio/wav.js';

function take(n, seconds = 1) {
  const samples = new Float32Array(48000 * seconds);
  samples[0] = 0.125;
  samples[samples.length - 1] = -0.125 * n;
  return {
    id: 'take-' + n, title: '../Étude ♯ ' + n, createdAt: '2026-12-16T04:30:00Z', duration: seconds,
    audio: new Blob([encodeWav(samples, 48000)], { type: 'audio/wav' }),
    log: { recording: { sampleRate: 48000, file: 'old.wav' }, expected: [{ midi: 60 + n, t: 0.25 }], result: { score: 90 + n } },
  };
}

async function extract(file) {
  assert.ok(file instanceof File);
  assert.equal(file.type, 'application/zip');
  assert.match(file.name, /^maestro-lessons-.*\.zip$/);
  const zip = Buffer.from(await file.arrayBuffer());
  return unzip(zip);
}

test('a single lesson ZIP keeps user titles out of paths and updates only the exported log', async () => {
  const one = take(1);
  const entries = await extract(await buildLessonBundle([one]));
  assert.deepEqual([...entries.keys()], ['manifest.json', 'lesson-01.wav', 'lesson-01.json']);
  const log = JSON.parse(entries.get('lesson-01.json'));
  assert.equal(log.title, one.title);
  assert.equal(log.audioFile, 'lesson-01.wav');
  assert.deepEqual(log.recording, { file: log.audioFile, sampleRate: 48000 });
  assert.equal(one.log.recording.file, 'old.wav');
});

test('two lessons retain their order, grading data and exact WAV bytes across CRC chunks', async () => {
  const takes = [take(2, 13), take(1)];
  const entries = await extract(await buildLessonBundle(takes));
  const manifest = JSON.parse(entries.get('manifest.json'));
  assert.equal(entries.size, 5);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.lessons.length, 2);
  manifest.lessons.forEach(({ id, logFile, audioFile, duration }, i) => {
    assert.equal(id, takes[i].id);
    assert.equal(duration, takes[i].duration);
    assert.equal(audioFile, `lesson-0${i + 1}.wav`);
    const log = JSON.parse(entries.get(logFile));
    assert.equal(log.recording.file, audioFile);
    assert.deepEqual(log.expected, takes[i].log.expected);
    assert.deepEqual(log.result, takes[i].log.result);
  });
  for (const [i, entry] of manifest.lessons.entries()) {
    assert.deepEqual(entries.get(entry.audioFile), Buffer.from(await takes[i].audio.arrayBuffer()));
  }
});

test('empty, incomplete or oversized selections fail before publishing a file', async () => {
  const one = take(1);
  await assert.rejects(buildLessonBundle([]), /one or two/);
  await assert.rejects(buildLessonBundle([one, one, one]), /one or two/);
  await assert.rejects(buildLessonBundle([{ ...one, audio: new Blob() }]), /incomplete/);
  const huge = new Blob();
  Object.defineProperty(huge, 'size', { value: 2 ** 32 });
  await assert.rejects(buildLessonBundle([{ ...one, audio: huge }]), /too large/);
});

test('without IndexedDB each operation reports failure, and in-memory export still works', async () => {
  const one = take(1);
  await assert.rejects(saveLessonTake(one), /Cannot access/);
  await assert.rejects(loadLessonTakes(), /Cannot access/);
  await assert.rejects(clearLessonTakes(), /Cannot access/);
  assert.ok(await buildLessonBundle([one]));
});
