/* Classic worker: lamejs is loaded with importScripts so it never touches the ESM bundle. */
self.onmessage = function (e) {
  try {
    importScripts('lame.min.js');
    var d = e.data, pcm = d.pcm;
    var enc = new lamejs.Mp3Encoder(1, d.sampleRate, d.kbps);
    var chunks = [], size = 1152 * 20;
    for (var i = 0; i < pcm.length; i += size) {
      var out = enc.encodeBuffer(pcm.subarray(i, i + size));
      if (out.length) chunks.push(new Uint8Array(out));
      self.postMessage({ type: 'progress', value: Math.min(1, i / pcm.length) });
    }
    var end = enc.flush();
    if (end.length) chunks.push(new Uint8Array(end));
    var total = 0;
    chunks.forEach(function (c) { total += c.length; });
    if (!total) throw new Error('Encoder produced no data');
    var buf = new Uint8Array(total), o = 0;
    chunks.forEach(function (c) { buf.set(c, o); o += c.length; });
    self.postMessage({ type: 'done', buffer: buf.buffer }, [buf.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
