// WAV encoding for troubleshooting recordings (no dependencies: safe to import on the main thread).

// A lesson can consist of several audio segments, with pauses omitted. Encode
// each chunk as it arrives so export doesn't require a second full-size buffer.
export function wavHeader(n, sampleRate) {
  const buf = new ArrayBuffer(44);
  const v = new DataView(buf);
  const str = (o, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  return buf;
}

export function pcm16(samples, output = new ArrayBuffer(samples.length * 2), offset = 0) {
  const v = new DataView(output, offset);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(i * 2, x < 0 ? Math.round(x * 0x8000) : Math.round(x * 0x7fff), true);
  }
  return output;
}

// 16-bit PCM mono WAV as an ArrayBuffer.
export function encodeWav(samples, sampleRate) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  new Uint8Array(buf).set(new Uint8Array(wavHeader(samples.length, sampleRate)));
  return pcm16(samples, buf, 44);
}
