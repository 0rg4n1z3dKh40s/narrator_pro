// NARRATOR PRO voice worker.
// Downloads the official Kokoro-82M model once (cached on this device), then turns text into
// 24 kHz speech with natural pauses. Runs entirely in the browser; text never leaves the device.
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.mjs';
import { phonemize } from './kokoro.web.js';

const HF = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/';
const MODEL_URL = HF + 'onnx/model_quantized.onnx';
const MODEL_SIZE = 92361116;
const CACHE = 'narrator-model-v1';

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
ort.env.wasm.numThreads = 1;

let session = null, vocab = null, loading = null, job = 0;
const voices = {};

async function openCache() { try { return await caches.open(CACHE); } catch (e) { return null; } }

async function fetchModel(onBytes) {
  const cache = await openCache();
  try { const hit = cache && await cache.match(MODEL_URL); if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); if (b.length === MODEL_SIZE) { onBytes(b.length, b.length); return b; } } } catch (e) {}
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error('Could not download the voice model (' + res.status + ')');
  const total = +res.headers.get('Content-Length') || MODEL_SIZE;
  const out = new Uint8Array(total), reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    out.set(value, got); got += value.length; onBytes(got, total);
  }
  const model = got === total ? out : out.slice(0, got);
  try { if (cache) await cache.put(MODEL_URL, new Response(model)); } catch (e) {}
  return model;
}

function load() {
  if (loading) return loading;
  loading = (async () => {
    vocab = await (await fetch(new URL('./vocab.json', import.meta.url))).json();
    let last = 0;
    let model = await fetchModel((got, total) => {
      const now = performance.now();
      if (now - last > 120 || got >= total) { last = now; postMessage({ t: 'progress', done: got, total }); }
    });
    postMessage({ t: 'status', msg: 'Starting the voice engine…' });
    session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    model = null;
    postMessage({ t: 'ready' });
  })().catch(e => { loading = null; postMessage({ t: 'error', msg: String(e && e.message || e) }); throw e; });
  return loading;
}

async function voice(name) {
  if (voices[name]) return voices[name];
  const url = `${HF}voices/${name}.bin`, cache = await openCache();
  let res = null;
  try { res = cache && await cache.match(url); } catch (e) {}
  if (!res) { res = await fetch(url); if (!res.ok) throw new Error('Could not download that voice'); try { if (cache) await cache.put(url, res.clone()); } catch (e) {} }
  return voices[name] = new Float32Array(await res.arrayBuffer());
}

// ---------- Text rules: decide where the voice may pause ----------
const ABBR = /\b(Mr|Mrs|Ms|Mx|Dr|Prof|Sr|Jr|St|Mt|Ft|vs|etc|approx|dept|est|fig|inc|ltd|co|corp|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|mon|tue|tues|wed|thu|thurs|fri|sat|sun|no|vol|ch|pt|ave|blvd|rd)\.(?=\s)/gi;
const DOT = '\uE000'; // stands in for a period that does not end a sentence

function clean(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\u2029')           // blank line = new paragraph
    .replace(/\n/g, ' ')                     // single line break = wrapped line, not a pause
    .replace(/https?:\/\/\S+/g, 'link')       // don't spell out URLs
    .replace(/\s*\.{3,}\s*/g, '… ')
    .replace(/\s+--\s+|\s+–\s+|\s*—\s*/g, ' — ')
    .replace(/([!?]){2,}/g, '$1')
    .replace(/\s*\/\s*/g, ' or ')
    .replace(/&/g, ' and ')
    .replace(/[*_#~`>|]+/g, ' ')             // markdown symbols
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function protect(p) {
  return p
    .replace(ABBR, m => m.slice(0, -1) + DOT)
    .replace(/\b(e\.g|i\.e|a\.m|p\.m|u\.s|u\.k|d\.c|ph\.d)\./gi, m => m.replace(/\./g, DOT))
    .replace(/\b([A-Z])\.(?=\s*[A-Z][\.a-z])/g, '$1' + DOT)   // initials: J. K. Rowling
    .replace(/(\d)\.(\d)/g, '$1' + DOT + '$2');                // 3.5
}
const unprotect = s => s.split(DOT).join('.');

// Long sentences are only broken at real breath points.
function breakLong(s) {
  const out = [];
  while (s.length > 260) {
    const win = s.slice(0, 260);
    let cut = Math.max(win.lastIndexOf('; '), win.lastIndexOf(': '), win.lastIndexOf(' — '));
    if (cut < 80) cut = win.lastIndexOf(', ');
    if (cut < 80) { const m = win.slice(80).search(/ (and|but|or|so|because|which|while|when|then) /); cut = m >= 0 ? 80 + m : -1; }
    if (cut < 60) cut = win.lastIndexOf(' ');
    if (cut < 20) cut = 260;
    out.push({ text: s.slice(0, cut + 1).trim(), soft: true });
    s = s.slice(cut + 1).trim();
  }
  if (s) out.push({ text: s, soft: false });
  return out;
}

function sentences(text) {
  return clean(text).split('\u2029').map(p => {
    const parts = protect(p).match(/[^.!?…]+(?:[.!?…]+["”’»)\]]*|$)/g) || [];
    return parts.map(x => unprotect(x).trim()).filter(Boolean).flatMap(breakLong);
  }).filter(p => p.length);
}

function pauseFor(text, soft, paraEnd) {
  if (paraEnd) return 0.7;
  if (soft) return 0.12;
  const end = text.replace(/["”’»)\]\s]+$/, '').slice(-1);
  if (end === '?' || end === '!') return 0.38;
  if (end === '…') return 0.5;
  if (end === '.') return 0.32;
  return 0.2;
}

// Trim the model's own silence so our pauses are the only pauses
function trim(w) {
  let a = 0, b = w.length - 1; const th = 0.012;
  while (a < b && Math.abs(w[a]) < th) a++;
  while (b > a && Math.abs(w[b]) < th) b--;
  return w.subarray(Math.max(0, a - 480), Math.min(w.length, b + 1440));
}

const MAXTOK = 440;
async function speak(id, text, vname, speed) {
  await load();
  const v = await voice(vname);
  const lang = vname[0] === 'b' ? 'b' : 'a';
  const paras = sentences(text);
  const total = paras.flat().reduce((a, s) => a + s.text.length, 0) || 1;

  // Pack whole sentences of one paragraph together so the model reads them as a flowing passage.
  const groups = [];
  for (let pi = 0; pi < paras.length; pi++) {
    let cur = null;
    for (const s of paras[pi]) {
      if (id !== job) return;
      const ph = (await phonemize(s.text, lang)).trim();
      const toks = [...ph].map(c => vocab[c]).filter(x => x !== undefined);
      if (!toks.length) continue;
      if (cur && !cur.soft && cur.toks.length + 1 + toks.length <= MAXTOK) {
        cur.toks.push(vocab[' '], ...toks); cur.text += ' ' + s.text; cur.soft = s.soft; cur.chars += s.text.length;
      } else { if (cur) groups.push(cur); cur = { toks: toks.slice(0, 510), text: s.text, soft: s.soft, chars: s.text.length }; }
    }
    if (cur) { cur.paraEnd = pi < paras.length - 1; groups.push(cur); }
  }

  let done = 0;
  for (let i = 0; i < groups.length; i++) {
    if (id !== job) return;
    const g = groups[i], ids = [0, ...g.toks, 0];
    const off = 256 * Math.min(Math.max(ids.length - 2, 0), 509);
    const t0 = performance.now();
    const out = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      style: new ort.Tensor('float32', v.slice(off, off + 256), [1, 256]),
      speed: new ort.Tensor('float32', [speed], [1])
    });
    if (id !== job) return;
    const voiced = trim(out.waveform.data);
    const gap = i === groups.length - 1 ? 0 : Math.round(pauseFor(g.text, g.soft, g.paraEnd) / Math.sqrt(speed) * 24000);
    const wav = new Float32Array(voiced.length + gap); wav.set(voiced);
    done += g.chars;
    postMessage({ t: 'audio', id, wav, ms: performance.now() - t0, frac: done / total }, [wav.buffer]);
  }
  postMessage({ t: 'done', id });
}

onmessage = e => {
  const m = e.data;
  if (m.t === 'load') load().catch(() => {});
  if (m.t === 'speak') { job = m.id; speak(m.id, m.text, m.voice, m.speed).catch(err => postMessage({ t: 'error', msg: String(err && err.message || err) })); }
  if (m.t === 'stop') job = -1;
  if (m.t === 'unload') { job = -1; try { session?.release(); } catch (e) {} session = null; loading = null; for (const k in voices) delete voices[k]; }
};
