// NARRATOR PRO voice worker.
// Downloads the official Kokoro-82M model once (cached on this device), then turns text into
// 24 kHz speech with natural pauses. Runs entirely in the browser; text never leaves the device.
// The person's own voice ("me") is read by a second model instead, Pocket TTS (see clone.js), which is
// only downloaded when they use that voice.
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.mjs';
import { phonemize } from './kokoro.web.js';
import { sentences, pauseFor } from './text.js';
import { castRuns } from './cast.js';
import { Cloner, CLONE_URL, CLONE_FILES, CLONE_SIZE, MAX_TOKENS, prompt, readWav, stretch } from './clone.js';

const HF = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/';
const MODEL_URL = HF + 'onnx/model_quantized.onnx';
const MODEL_SIZE = 92361116;
const CACHE = 'narrator-model-v1';

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
ort.env.wasm.numThreads = 1;

const ME = 'me', SAMPLE_CACHE = 'narrator-myvoice-v1', SAMPLE_URL = new URL('./myvoice/sample.wav', import.meta.url).href, HEARD_URL = new URL('./myvoice/heard.bin', import.meta.url).href;

let session = null, vocab = null, loading = null, job = 0, abort = null, generation = 0;
let cloner = null, cloning = null, learned = 0; // learned: which recording the cloner knows (its date)
const voices = {};
const cancelled = () => { const e = new Error('Cancelled'); e.name = 'AbortError'; return e; };

async function openCache() { try { return await caches.open(CACHE); } catch (e) { return null; } }
const cacheQueues = new Map();
async function putIfCurrent(cache, url, response, g) {
  if (!cache || g !== generation) return false;
  const prior = cacheQueues.get(url) || Promise.resolve();
  const write = prior.catch(() => {}).then(async () => {
    if (g !== generation) return false;
    try {
      await cache.put(url, response);
      if (g !== generation) { try { await cache.delete(url); } catch (_) {} return false; }
      return true;
    } catch (_) { return false; }
  });
  cacheQueues.set(url, write);
  try { return await write; } finally { if (cacheQueues.get(url) === write) cacheQueues.delete(url); }
}

async function fetchModel(onBytes, g = generation) {
  const cache = await openCache();
  if (g !== generation) throw cancelled();
  try { const hit = cache && await cache.match(MODEL_URL); if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); if (g !== generation) throw cancelled(); if (b.length === MODEL_SIZE) { onBytes(b.length, b.length); return b; } } } catch (e) { if (e?.name === 'AbortError') throw e; }
  if (g !== generation) throw cancelled();
  abort = new AbortController(); // the page can stop the download ('cancel')
  const res = await fetch(MODEL_URL, { signal: abort.signal });
  if (g !== generation) throw cancelled();
  if (!res.ok) throw new Error('Could not download the voice model (' + res.status + ')');
  const total = +res.headers.get('Content-Length') || MODEL_SIZE;
  const out = new Uint8Array(total), reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    if (g !== generation) throw cancelled();
    out.set(value, got); got += value.length; onBytes(got, total);
  }
  if (g !== generation) throw cancelled();
  const model = got === total ? out : out.slice(0, got);
  abort = null;
  await putIfCurrent(cache, MODEL_URL, new Response(model), g);
  return model;
}

// Tells the page how far a download is, a few times a second.
function reporter(engine) {
  let last = 0;
  return (done, total) => { const now = performance.now(); if (now - last > 120 || done >= total) { last = now; postMessage({ t: 'progress', engine, done, total }); } };
}
const failed = (e, engine) => { if (e?.name !== 'AbortError') postMessage({ t: 'error', engine, own: !!e?.own, msg: String(e && e.message || e) }); };

function load() {
  if (loading) return loading;
  const g = generation;
  const promise = (async () => {
    vocab = await (await fetch(new URL('./vocab.json', import.meta.url))).json();
    if (g !== generation) throw cancelled();
    let model = await fetchModel(reporter('kokoro'), g);
    if (g !== generation) throw cancelled();
    postMessage({ t: 'status', msg: 'Starting the voice engine…' });
    const opened = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    if (g !== generation) { try { opened.release(); } catch (e) {} throw cancelled(); }
    session = opened;
    model = null;
    postMessage({ t: 'ready', engine: 'kokoro' });
  })();
  loading = promise;
  promise.catch(e => { if (loading === promise) loading = null; if (g === generation) failed(e, 'kokoro'); e.told = true; });
  return loading;
}

// ---------- the person's own voice ----------
// The cloning model is several files. Each is saved as soon as it's complete, the biggest one last, so
// the page can tell from that one whether the whole model is here.
async function loadCloner() {
  if (cloning) return cloning;
  const g = generation;
  const promise = (async () => {
    const cache = await openCache(), loose = new Map(), report = reporter('clone');
    const saved = async f => { try { const r = cache && await cache.match(CLONE_URL + f); if (r) { const b = new Uint8Array(await r.arrayBuffer()); if (b.length === CLONE_FILES[f]) return b; } } catch (e) {} return null; };
    const grab = async (f, onBytes) => {
      if (g !== generation) throw cancelled();
      abort = new AbortController();
      const res = await fetch(CLONE_URL + f, { signal: abort.signal });
      if (g !== generation) throw cancelled();
      if (!res.ok) throw new Error('Could not download the voice cloning model (' + res.status + ')');
      const out = new Uint8Array(CLONE_FILES[f]), reader = res.body.getReader(); let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; if (g !== generation) throw cancelled(); if (got + value.length > out.length) throw new Error('The voice cloning model download was damaged'); out.set(value, got); got += value.length; onBytes?.(got); }
      if (g !== generation) throw cancelled();
      abort = null;
      if (got !== out.length) throw new Error('The voice cloning model download was cut off');
      return out;
    };
    let done = 0;
    for (const f in CLONE_FILES) {
      if (g !== generation) throw cancelled();
      if (!await saved(f)) {
        const b = await grab(f, got => report(done + got, CLONE_SIZE));
        if (!await putIfCurrent(cache, CLONE_URL + f, new Response(b), g)) loose.set(f, b); // no room or no storage: keep it in memory
      }
      done += CLONE_FILES[f]; report(done, CLONE_SIZE);
    }
    if (g !== generation) throw cancelled();
    postMessage({ t: 'status', msg: 'Starting the voice cloning engine…' });
    // Files that couldn't be saved are handed over once, then let go to free the memory.
    const opened = await Cloner.open(ort, async f => { if (g !== generation) throw cancelled(); const b = loose.get(f); loose.delete(f); return b || await saved(f) || await grab(f, null); });
    if (g !== generation) { opened.release(); throw cancelled(); }
    cloner = opened;
    learned = 0;
    postMessage({ t: 'ready', engine: 'clone' });
  })();
  cloning = promise;
  promise.catch(e => { if (cloning === promise) cloning = null; if (g === generation) failed(e, 'clone'); e.told = true; });
  return promise;
}
// Listens to the recording from the "Make my voice" page (once, until it's recorded again).
async function learnMe(date) {
  const g = generation;
  if (learned === date && cloner.voice) return;
  let cache = null, hit = null; try { cache = await caches.open(SAMPLE_CACHE); hit = await cache.match(SAMPLE_URL); } catch (e) {}
  if (g !== generation) throw cancelled();
  if (!hit) throw Object.assign(new Error('Your voice recording isn\'t on this device anymore. Record it again on the Voices tab.'), { own: true });
  postMessage({ t: 'status', msg: 'Listening to your recording…' });
  // What it hears is saved next to the recording (and deleted with it), so this is quick next time.
  let heard = null;
  try { const r = await cache.match(HEARD_URL); if (r && r.headers.get('X-Recorded') === String(date)) heard = new Float32Array(await r.arrayBuffer()); } catch (e) {}
  if (!heard?.length) {
    heard = await cloner.hear(readWav(await hit.arrayBuffer()));
    await putIfCurrent(cache, HEARD_URL, new Response(heard, { headers: { 'X-Recorded': String(date) } }), g);
  }
  if (g !== generation) throw cancelled();
  await cloner.learn(heard);
  if (g !== generation) throw cancelled();
  learned = date;
}

async function voice(name, mixes) {
  const g = generation;
  if (voices[name]) return voices[name];
  // A mixed voice ("mix:..."), made on the page from two or more built-in voices: [[voice, weight], ...].
  // Kokoro's voices are lists of numbers describing a voice's style, so a weighted average of them
  // sounds like a blend of the voices.
  const mix = name.startsWith('mix:') && mixes?.[name];
  if (name.startsWith('mix:')) {
    if (!mix?.length) throw new Error('That custom voice was deleted. Pick another voice');
    const parts = await Promise.all(mix.map(([v]) => voice(v))), sum = mix.reduce((a, [, w]) => a + w, 0) || 1;
    const out = new Float32Array(parts[0].length);
    parts.forEach((p, k) => { const w = mix[k][1] / sum; for (let i = 0; i < out.length; i++) out[i] += p[i] * w; });
    return voices[name] = out;
  }
  const url = `${HF}voices/${name}.bin`, cache = await openCache();
  let res = null;
  try { res = cache && await cache.match(url); } catch (e) {}
  if (g !== generation) throw cancelled();
  if (!res) { res = await fetch(url); if (!res.ok) throw new Error('Could not download that voice'); if (g !== generation) throw cancelled(); await putIfCurrent(cache, url, res.clone(), g); }
  const bytes = await res.arrayBuffer();
  if (g !== generation) throw cancelled();
  return voices[name] = new Float32Array(bytes);
}
// American or British pronunciation: from the voice's name (af_..., bm_...), or a mix's main voice.
const langOf = (name, mixes) => ((name.startsWith('mix:') ? mixes?.[name]?.[0]?.[0] : name) || 'a')[0] === 'b' ? 'b' : 'a';

// Trim the model's own silence so our pauses are the only pauses
function trim(w) {
  let a = 0, b = w.length - 1; const th = 0.012;
  while (a < b && Math.abs(w[a]) < th) a++;
  while (b > a && Math.abs(w[b]) < th) b--;
  return w.subarray(Math.max(0, a - 480), Math.min(w.length, b + 1440));
}

const MAXTOK = 440, FIRST = 150;
const PAUSE = 8; // a sentence end's pause lasts about as long as 8 pronunciation symbols
const PAUSE_ME = 2; // the same for the person's own voice, in that model's (longer) text pieces
async function speak(id, text, vname, speed, from = 0, cast = null, mixes = {}, mine = 1) {
  // Which voice reads which part (one run for the whole text unless character voices are on).
  const runs = castRuns(text, cast, vname);
  const vs = {}, mineToo = runs.some(r => r.voice === ME);
  if (runs.some(r => r.voice !== ME)) await load();
  if (id !== job) return;
  if (mineToo) { await loadCloner(); if (id !== job) return; await learnMe(mine); }
  for (const r of runs) if (r.voice !== ME) if (!vs[r.voice]) vs[r.voice] = await voice(r.voice, mixes);
  if (id !== job) return;
  // Every sentence, in order, with its voice. from: start at the sentence the person tapped (a
  // position in text); earlier sentences are skipped.
  let list = [];
  runs.forEach((r, ri) => {
    const paras = sentences(text.slice(r.start, r.end));
    paras.forEach((p, pi) => p.forEach((s, si) => {
      const lastOfRun = pi === paras.length - 1 && si === p.length - 1;
      list.push({ ...s, start: s.start + r.start, end: s.end + r.start, voice: r.voice, paraEnd: si === p.length - 1 && !lastOfRun, runEnd: lastOfRun && ri < runs.length - 1 });
    }));
  });
  // A blank line between two sentences of different runs also ends a paragraph.
  list.forEach((s, k) => { if (s.runEnd && list[k + 1] && /\n[ \t]*\n/.test(text.slice(s.end, list[k + 1].start))) s.paraEnd = true; });
  list = list.filter(s => s.start >= from);
  const total = list.reduce((a, s) => a + s.text.length, 0) || 1;

  // Pack whole sentences of one paragraph and one voice together so the model reads them as a flowing
  // passage. Groups are made as they're needed, so a long chapter starts speaking right away.
  async function* packs() {
    let cur = null, first = true;
    for (const s of list) {
      if (id !== job) return;
      const me = s.voice === ME;
      let toks;
      if (me) { const p = prompt(s.text, s.soft); toks = p ? cloner.tokens(p) : []; }
      else toks = [...(await phonemize(s.text, langOf(s.voice, mixes))).trim()].map(c => vocab[c]).filter(x => x !== undefined);
      if (!toks.length) { if (cur) { cur.paraEnd ||= s.paraEnd; cur.runEnd ||= s.runEnd; } continue; }
      // The first group is kept short so the voice starts speaking sooner.
      if (cur && !cur.soft && !cur.paraEnd && !cur.runEnd && cur.voice === s.voice && cur.toks.length + 1 + toks.length <= (me ? (first ? MAX_TOKENS / 2 : MAX_TOKENS) : first ? FIRST : MAXTOK)) {
        cur.toks.push(me ? 0 : vocab[' '], ...toks); cur.text += ' ' + s.text; cur.soft = s.soft; cur.chars += s.text.length;
        cur.paraEnd = s.paraEnd; cur.runEnd = s.runEnd;
        cur.spans.push({ start: s.start, end: s.end, n: toks.length + 1 });
      } else {
        if (cur) { first = false; yield cur; }
        cur = { toks: me ? toks : toks.slice(0, 510), text: s.text, soft: s.soft, chars: s.text.length, voice: s.voice, paraEnd: s.paraEnd, runEnd: s.runEnd, spans: [{ start: s.start, end: s.end, n: Math.min(toks.length, 510) }] };
      }
    }
    if (cur) { cur.last = true; yield cur; }
  }

  let done = 0;
  for await (const g of packs()) {
    if (id !== job) return;
    const t0 = performance.now();
    let voiced;
    if (g.voice === ME) {
      const w = await cloner.speak(g.text, g.soft, () => id === job);
      if (id !== job || !w) return;
      voiced = stretch(trim(w), speed);
    } else {
      const ids = [0, ...g.toks, 0], v = vs[g.voice];
      const off = 256 * Math.min(Math.max(ids.length - 2, 0), 509);
      const out = await session.run({
        input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        style: new ort.Tensor('float32', v.slice(off, off + 256), [1, 256]),
        speed: new ort.Tensor('float32', [speed], [1])
      });
      if (id !== job) return;
      voiced = trim(out.waveform.data);
    }
    // A change of voice in the middle of a sentence ("Hello," said Tom) only gets a short breath.
    const mid = g.runEnd && !g.paraEnd && !/[.!?…,;:]["”’»)\]]*$/.test(g.text);
    const gap = g.last ? 0 : Math.round((mid ? 0.08 : pauseFor(g.text, g.soft, g.paraEnd)) / Math.sqrt(speed) * 24000);
    const wav = new Float32Array(voiced.length + gap); wav.set(voiced);
    done += g.chars;
    // For highlighting: where each sentence starts in this audio, as [start, end, sample]. The model
    // reads a whole group at once, so times inside a group are estimated from each sentence's share
    // of the pronunciation symbols, plus PAUSE symbols for the pause the model makes at each sentence
    // end. Measured against the model's true timings: typically within 0.15 s (was 0.2 to 0.3 s).
    const w = g.spans.map((x, k) => x.n + (k < g.spans.length - 1 ? (g.voice === ME ? PAUSE_ME : PAUSE) : 0)), n = w.reduce((a, x) => a + x, 0);
    let seen = 0; const marks = g.spans.map((x, k) => { const at = Math.round(seen / n * voiced.length); seen += w[k]; return [x.start, x.end, at]; });
    postMessage({ t: 'audio', id, wav, marks, ms: performance.now() - t0, frac: done / total }, [wav.buffer]);
  }
  postMessage({ t: 'done', id });
}

onmessage = e => {
  const m = e.data;
  if (m.t === 'load') { (async () => { for (const k of m.engines) await (k === 'clone' ? loadCloner() : load()); })().catch(() => {}); } // one at a time
  if (m.t === 'speak') { job = m.id; speak(m.id, m.text, m.voice, m.speed, m.from || 0, m.cast || null, m.mixes || {}, m.mine || 1).catch(err => { if (!err?.told && m.id === job) failed(err); }); }
  if (m.t === 'stop') job = -1;
  if (m.t === 'cancel') { job = -1; abort?.abort(); } // stop the model download; a half-finished file isn't kept
  if (m.t === 'unload') { generation++; job = -1; abort?.abort(); abort = null; try { session?.release(); } catch (e) {} session = null; loading = null; cloner?.release(); cloner = cloning = null; learned = 0; for (const k in voices) delete voices[k]; }
};
