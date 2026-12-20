// NARRATOR PRO listening worker, for the "Make my voice" screen.
// Turns short stretches of the person's speech into text with Moonshine Tiny, a small open speech
// recognition model (MIT license) that runs here in the browser. Audio never leaves the device.
// The model (about 28 MB, plus a 5 MB engine from jsDelivr) is downloaded once from Hugging Face and kept by transformers.js in the
// browser's Cache Storage ('transformers-cache'), which the main page's Delete button clears.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

const MODEL = 'onnx-community/moonshine-tiny-ONNX';
env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1; // GitHub Pages can't turn on the browser's multi-threading

let asr = null, loading = null;

function load() {
  if (loading) return loading;
  const files = {}; let last = 0;
  loading = pipeline('automatic-speech-recognition', MODEL, {
    dtype: 'q8', device: 'wasm',
    progress_callback: p => {
      if (p.status !== 'progress' || !p.total) return;
      files[p.file] = [p.loaded, p.total];
      const now = performance.now(); if (now - last < 120 && p.loaded < p.total) return; last = now;
      let done = 0, total = 0; for (const k in files) { done += files[k][0]; total += files[k][1]; }
      postMessage({ t: 'progress', done, total });
    }
  }).then(p => { asr = p; postMessage({ t: 'ready' }); return p; })
    .catch(e => { loading = null; postMessage({ t: 'error', msg: String(e && e.message || e) }); throw e; });
  return loading;
}

onmessage = async e => {
  const m = e.data;
  if (m.t === 'load') load().catch(() => {});
  if (m.t === 'hear') {
    // m.pcm: 16 kHz mono audio. m.final: the stretch of speech has ended (else it is still going).
    try {
      await load();
      const t0 = performance.now();
      const out = await asr(m.pcm);
      postMessage({ t: 'heard', id: m.id, final: m.final, text: out.text || '', ms: performance.now() - t0 });
    } catch (err) { postMessage({ t: 'heard', id: m.id, final: m.final, text: '', error: String(err && err.message || err) }); }
  }
};
