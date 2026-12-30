import { encodeWav } from './wav';

export interface ExportResult { blob: Blob; format: 'mp3' | 'wav'; note?: string }

/** Encode MP3 in a Web Worker (lamejs is loaded there via importScripts, keeping it out of the ESM bundle). */
export function encodeMp3(samples: Float32Array, sampleRate: number, kbps: number, onProgress: (f: number) => void): Promise<Blob> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL(import.meta.env.BASE_URL + 'mp3-worker.js', document.baseURI));
    } catch (e) { reject(e); return; }
    const timeout = window.setTimeout(() => { worker.terminate(); reject(new Error('MP3 encoder timed out')); }, 120000);
    const done = () => { clearTimeout(timeout); worker.terminate(); };
    worker.onmessage = (m) => {
      const d = m.data;
      if (d.type === 'progress') onProgress(d.value);
      else if (d.type === 'done') { done(); resolve(new Blob([d.buffer as ArrayBuffer], { type: 'audio/mpeg' })); }
      else if (d.type === 'error') { done(); reject(new Error(d.message)); }
    };
    worker.onerror = (e) => { done(); reject(new Error(e.message || 'MP3 worker failed to load')); };
    const pcm = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767);
    worker.postMessage({ pcm, sampleRate, kbps }, [pcm.buffer]);
  });
}

export async function exportAudio(
  samples: Float32Array, sampleRate: number,
  opts: { format: 'mp3' | 'wav'; kbps: number; wavBits: 16 | 24; onProgress: (f: number) => void },
): Promise<ExportResult> {
  if (opts.format === 'wav') return { blob: encodeWav(samples, sampleRate, opts.wavBits), format: 'wav' };
  try {
    return { blob: await encodeMp3(samples, sampleRate, opts.kbps, opts.onProgress), format: 'mp3' };
  } catch (e) {
    return {
      blob: encodeWav(samples, sampleRate, opts.wavBits), format: 'wav',
      note: `MP3 encoding failed (${(e as Error).message}); exported WAV instead.`,
    };
  }
}
