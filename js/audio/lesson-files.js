// Graded lesson recordings stay on this device. Only buildLessonBundle makes
// a shareable file. No uploads, external codecs or ZIP library are needed.
const DB = 'maestro-lessons:' + new URL('../../', import.meta.url).pathname;
const STORE = 'takes';
export const MAX_LESSON_TAKES = 2;

// Queue operations from this tab so clearing during a pending Blob read can't
// leave a recording behind. An unsuccessful write mustn't block the next clear.
let pending = Promise.resolve();
function enqueue(action) {
  const result = pending.then(action);
  // Keep only the completion signal here, never the loaded WAVs or logs.
  pending = result.then(() => {}, () => {});
  return result;
}

async function transact(mode, operation) {
  try {
    return await new Promise((resolve, reject) => {
      const open = indexedDB.open(DB, 1);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction(STORE, mode);
          const request = operation(tx.objectStore(STORE));
          // A successful request can still be rolled back at commit (e.g. quota).
          tx.oncomplete = () => resolve(request.result);
          tx.onabort = () => reject(tx.error);
        } catch (error) {
          reject(error);
        } finally {
          // An open transaction is allowed to finish before the connection closes.
          db.close();
        }
      };
    });
  } catch (cause) {
    const full = cause?.name === 'QuotaExceededError';
    throw new Error(full ? 'There is not enough space to save this recording.' : 'Cannot access lesson recordings on this device.', { cause });
  }
}

function metadata(take) {
  const { id, title, createdAt, duration, audio, log } = take || {};
  const valid = typeof id === 'string' && id && typeof title === 'string' &&
    typeof createdAt === 'string' && Number.isFinite(Date.parse(createdAt)) &&
    Number.isFinite(duration) && duration >= 0 && audio instanceof Blob && audio.size &&
    log && typeof log === 'object';
  if (!valid) throw new Error('This lesson recording is incomplete.');
  return { id, title, createdAt, duration };
}

export async function saveLessonTake(take) {
  const info = metadata(take);
  return enqueue(async () => {
    // Store bytes for Safari. Read the Blob before opening the transaction so
    // the browser won't auto-commit while we're waiting for the audio.
    const audio = await take.audio.arrayBuffer();
    // Two tabs can arm at once. Check keys and write in one transaction so
    // a concurrent save can't create a collection too large to export.
    let full = false;
    await transact('readwrite', (store) => {
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        full = keys.result.length >= MAX_LESSON_TAKES && !keys.result.includes(info.id);
        if (!full) store.put({ ...info, audio, log: take.log });
      };
      return keys;
    });
    if (full) throw new Error('Two recordings are already saved in this browser.');
  });
}

export async function loadLessonTakes() {
  return enqueue(async () => {
    const takes = await transact('readonly', (store) => store.getAll());
    for (const take of takes) take.audio = new Blob([take.audio], { type: 'audio/wav' });
    return takes.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  });
}

export async function clearLessonTakes() {
  return enqueue(() => transact('readwrite', (store) => store.clear()));
}

// ZIP's IEEE CRC-32. Scan in bounded chunks so a long WAV doesn't need a
// second full-size copy in JS memory. File can reference the original Blobs.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});
async function crc32(blob) {
  let crc = 0xffffffff;
  const chunk = 512 * 1024;
  for (let start = 0; start < blob.size; start += chunk) {
    const data = new Uint8Array(await blob.slice(start, start + chunk).arrayBuffer());
    for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ data[i]) & 255];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// All entries use STORE (method 0), with identical sizes and no extra fields.
// The central directory repeats the local header's metadata at byte 6.
async function zip(entries, now) {
  const encoder = new TextEncoder();
  const files = entries.map(([name, data]) => ({ name: encoder.encode(name), data }));
  const size = files.reduce((sum, { name, data }) => sum + 30 + 46 + 2 * name.length + data.size, 22);
  if (size >= 0xffffffff) throw new Error('These recordings are too large for one ZIP file.');

  const parts = [], directory = [];
  let offset = 0;
  for (const { name, data } of files) {
    const local = new Uint8Array(30 + name.length);
    const header = new DataView(local.buffer);
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true); // ZIP 2.0
    header.setUint16(6, 0x800, true); // UTF-8
    header.setUint16(10, (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), true);
    header.setUint16(12, ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), true);
    header.setUint32(14, await crc32(data), true);
    header.setUint32(18, data.size, true);
    header.setUint32(22, data.size, true);
    header.setUint16(26, name.length, true);
    local.set(name, 30);
    parts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const record = new DataView(central.buffer);
    record.setUint32(0, 0x02014b50, true);
    record.setUint16(4, 20, true);
    central.set(local.subarray(4, 30), 6);
    record.setUint32(42, offset, true);
    central.set(name, 46);
    directory.push(central);
    offset += local.length + data.size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size - offset - end.byteLength, true);
  end.setUint32(16, offset, true);
  const stamp = now.toISOString().slice(0, 19).replaceAll(':', '-');
  return new File([...parts, ...directory, end.buffer], `maestro-lessons-${stamp}.zip`, { type: 'application/zip' });
}

const json = (value) => new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' });

export async function buildLessonBundle(takes) {
  if (!Array.isArray(takes) || takes.length < 1 || takes.length > MAX_LESSON_TAKES) throw new Error('Choose one or two lesson recordings.');
  const now = new Date();
  const entries = [];
  const lessons = takes.map((take, i) => {
    // Never use a title, MIDI filename or other user input as a ZIP path.
    const base = `lesson-0${i + 1}`;
    const info = { ...metadata(take), audioFile: base + '.wav', logFile: base + '.json' };
    const recording = { ...take.log.recording, file: info.audioFile };
    entries.push([info.audioFile, take.audio], [info.logFile, json({ ...take.log, ...info, recording })]);
    return info;
  });
  const manifest = { format: 'maestro-lessons', version: 1, exportedAt: now.toISOString(), lessons };
  return zip([['manifest.json', json(manifest)], ...entries], now);
}
