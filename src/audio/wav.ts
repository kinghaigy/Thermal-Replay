export function encodeWav(samples: Float32Array, sampleRate: number, bits: 16 | 24 = 16): Blob {
  const bytes = bits / 8;
  const buf = new ArrayBuffer(44 + samples.length * bytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * bytes, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * bytes, true);
  v.setUint16(32, bytes, true); v.setUint16(34, bits, true);
  str(36, 'data'); v.setUint32(40, samples.length * bytes, true);
  let o = 44;
  const max = bits === 16 ? 32767 : 8388607;
  for (let i = 0; i < samples.length; i++) {
    const n = Math.round(Math.max(-1, Math.min(1, samples[i])) * max);
    if (bits === 16) { v.setInt16(o, n, true); o += 2; }
    else { v.setUint8(o, n & 255); v.setUint8(o + 1, (n >> 8) & 255); v.setUint8(o + 2, (n >> 16) & 255); o += 3; }
  }
  return new Blob([buf], { type: 'audio/wav' });
}
