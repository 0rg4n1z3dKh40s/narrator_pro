// NARRATOR PRO voice cloning: reads text in the voice recorded on the "Make my voice" page.
// Used by the voice worker (w.js) and tested by tests/clone.test.js (run: node --test).
//
// Kokoro can't copy a voice, so this uses a second open model: Pocket TTS by Kyutai (CC BY 4.0), in the
// ONNX version by KevinAHM. It listens to the recorded sample once, then continues speaking in that
// voice, one 80 ms frame at a time. Everything runs in the browser; the sample never leaves the device.

// Pinned to one exact version of the model, so the files can't change under us.
export const CLONE_URL = 'https://huggingface.co/KevinAHM/pocket-tts-onnx/resolve/58a6d00cf13d239b6748cb0769f35c580a8f606c/onnx/english_2026-04/';
export const CLONE_FILES = {
  'bundle.json': 24381, 'tokenizer.model': 59339, 'bos_before_voice.npy': 4224,
  'mimi_encoder_int8.onnx': 20779616, 'text_conditioner_int8.onnx': 16388384,
  'flow_lm_flow_int8.onnx': 9962530, 'mimi_decoder_int8.onnx': 22684077, 'flow_lm_main_int8.onnx': 76341079
};
export const CLONE_SIZE = Object.values(CLONE_FILES).reduce((a, x) => a + x, 0);
export const RATE = 24000;
const FRAME = 1920, LATENT = 32, DIM = 1024;
export const MAX_TOKENS = 50;       // the most text the model reads well in one go
const TEMP = 0.3, EOS = -4;         // Kyutai's recommended settings for this version
const SAMPLE_SECS = 20;             // how much of the recording the model listens to

// ---------- text to tokens (SentencePiece "unigram", read from the model's own tokenizer file) ----------
export function readTokenizer(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), utf = new TextDecoder();
  let p = 0;
  const int = () => { let x = 0, m = 1, b; do { b = bytes[p++]; x += (b & 127) * m; m *= 128; } while (b & 128); return x; };
  const skip = wire => { if (wire === 0) int(); else if (wire === 1) p += 8; else if (wire === 5) p += 4; else if (wire === 2) { const n = int(); p += n; } else throw new Error('Unreadable tokenizer file'); };
  const pieces = new Map(), raw = new Array(256).fill(0);
  let id = 0, longest = 1, low = 0;
  while (p < bytes.length) {
    const tag = int();
    if (tag !== 10) { skip(tag & 7); continue; } // field 1: one piece { 1: text, 2: score, 3: type }
    const end = int() + p; let text = '', score = 0, type = 1;
    while (p < end) {
      const t = int();
      if (t === 10) { const n = int(); text = utf.decode(bytes.subarray(p, p + n)); p += n; }
      else if (t === 21) { score = v.getFloat32(p, true); p += 4; }
      else if (t === 24) type = int();
      else skip(t & 7);
    }
    if (type === 1 || type === 4) { pieces.set(text, [id, score]); longest = Math.max(longest, text.length); low = Math.min(low, score); }
    if (type === 6) raw[parseInt(text.slice(3, 5), 16)] = id; // "<0xE2>": spells characters it has no piece for
    id++;
  }
  const enc = new TextEncoder();
  // The most likely way to cut the text into pieces.
  return text => {
    const s = '▁' + text.replace(/ /g, '▁'), n = s.length;
    const best = new Float64Array(n + 1).fill(-Infinity), from = new Int32Array(n + 1), tok = new Int32Array(n + 1);
    best[0] = 0;
    for (let i = 0; i < n; i++) {
      if (best[i] === -Infinity) continue;
      for (let k = 1; k <= longest && i + k <= n; k++) {
        const hit = pieces.get(s.slice(i, i + k));
        if (hit && best[i] + hit[1] > best[i + k]) { best[i + k] = best[i] + hit[1]; from[i + k] = i; tok[i + k] = hit[0]; }
      }
      const w = s.codePointAt(i) > 0xffff ? 2 : 1;
      if (best[i] + low - 10 > best[i + w]) { best[i + w] = best[i] + low - 10; from[i + w] = i; tok[i + w] = -1; }
    }
    const out = [];
    for (let i = n; i > 0; i = from[i]) out.push(tok[i] >= 0 ? [tok[i]] : [...enc.encode(s.slice(from[i], i))].map(b => raw[b]));
    return out.reverse().flat();
  };
}

// The model was trained on single sentences: a capital first, an end mark last, plain quotes.
// soft: the text stops in the middle of a sentence, so it keeps its comma and gets no end mark.
export function prompt(text, soft = false) {
  let t = text.replace(/[’‘]/g, "'").replace(/[“”«»"]/g, '').replace(/…/g, '...').replace(/\s+/g, ' ').trim();
  t = t.replace(/([.!?])\s*[,;:]/g, '$1').replace(/^[\s,;:.!?—–-]+/, '');
  if (!/[\p{L}\p{N}]/u.test(t)) return '';
  const end = t.match(/['")\]\s]*$/)[0].length, core = t.slice(0, t.length - end), tail = t.slice(t.length - end).trim();
  if (soft) return t;
  if (/[,;:—–-]$/.test(core)) t = core.replace(/[\s,;:—–-]+$/, '') + '.' + tail;
  else if (!/[.!?]$/.test(core)) t += '.';
  return t[0].toUpperCase() + t.slice(1);
}

// The model skips words when it's given too much at once, so a longer text is cut near its middle, at
// a sentence end or a comma if there is one. Returns [[text, soft], ...].
export function pieces(text, count, max = MAX_TOKENS) {
  if (count(text) <= max) return [[text, false]];
  const mid = text.length / 2; let at = -1, top = Infinity;
  for (const m of text.matchAll(/[.!?…]['"”’)\]]*\s|[,;:—]\s|\s/g)) {
    const kind = /^[.!?…]/.test(m[0]) ? 0 : m[0].length > 1 ? 0.3 : 1, end = m.index + m[0].length;
    const cost = Math.abs(end - mid) / mid + kind; if (end < text.length && m.index > 0 && cost < top) { top = cost; at = end; }
  }
  if (at < 0) return [[text, false]];
  const a = text.slice(0, at).trim(), b = text.slice(at).trim(), left = pieces(a, count, max);
  if (!/[.!?…]['"”’)\]]*$/.test(a)) left[left.length - 1][1] = true;
  return [...left, ...pieces(b, count, max)];
}

// ---------- the recorded sample ----------
// Reads a 16-bit mono WAV file (the format voice.html saves).
export function readWav(buf) {
  const v = new DataView(buf), id = o => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (buf.byteLength < 44 || id(0) !== 'RIFF' || id(8) !== 'WAVE') throw new Error('Your voice sample can\'t be read. Please record it again');
  let rate = 0;
  for (let o = 12; o + 8 <= buf.byteLength;) {
    const size = v.getUint32(o + 4, true);
    if (id(o) === 'fmt ') rate = v.getUint32(o + 12, true);
    if (id(o) === 'data') {
      const n = Math.min(size, buf.byteLength - o - 8) >> 1, pcm = new Float32Array(n);
      for (let i = 0; i < n; i++) pcm[i] = v.getInt16(o + 8 + i * 2, true) / 32768;
      return { pcm, rate };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error('Your voice sample can\'t be read. Please record it again');
}

// Changes the sample rate (windowed sinc, so high sounds don't fold back as noise).
export function resample(x, from, to = RATE) {
  if (from === to) return x;
  const step = from / to, cut = Math.min(1, to / from) * 0.95, half = Math.ceil(16 / cut), out = new Float32Array(Math.floor(x.length / step));
  for (let i = 0; i < out.length; i++) {
    const c = i * step, a = Math.max(0, Math.ceil(c - half)), b = Math.min(x.length - 1, Math.floor(c + half));
    let sum = 0, norm = 0;
    for (let j = a; j <= b; j++) {
      const d = j - c, z = Math.PI * d * cut, w = (d === 0 ? 1 : Math.sin(z) / z) * (0.5 + 0.5 * Math.cos(Math.PI * d / (half + 1)));
      sum += x[j] * w; norm += w;
    }
    out[i] = norm ? sum / norm : 0;
  }
  return out;
}

// The part of the sample the model listens to: about 20 seconds, ending at a pause (a sample cut in
// the middle of a word makes the model start by finishing that word).
export function pickPart(x, rate = RATE, secs = SAMPLE_SECS) {
  const win = Math.round(rate * 0.02), max = Math.min(x.length, Math.round(rate * secs));
  if (max === x.length) return x;
  for (let end = max, run = 0; end - win > max / 2; end -= win) {
    let e = 0; for (let i = end - win; i < end; i++) e += x[i] * x[i];
    run = Math.sqrt(e / win) < 0.01 ? run + 1 : 0;
    if (run === 5) return x.subarray(0, end - win + Math.round(rate * 0.1));
  }
  return x.subarray(0, max);
}

// ---------- speed ----------
// Makes speech faster or slower without changing its pitch (the model has no speed setting of its own).
// It overlaps short slices of the sound, each lined up with the previous one (known as WSOLA).
export function stretch(x, speed) {
  if (Math.abs(speed - 1) < 0.01 || x.length < 2400) return x;
  const hop = 360, seek = 240, out = new Float32Array(Math.ceil(x.length / speed));
  let prev = 0; // where the last slice started in x
  for (let o = 0; o < out.length; o += hop) {
    let at = Math.round(o * speed);
    if (o) {
      const want = prev + hop; let top = -Infinity, pick = at;
      for (let c = Math.max(0, at - seek); c <= at + seek; c += 4) {
        let dot = 0, e = 1e-9;
        for (let i = 0; i < hop; i += 4) { const y = x[c + i] || 0; dot += y * (x[want + i] || 0); e += y * y; }
        if (dot / Math.sqrt(e) > top) { top = dot / Math.sqrt(e); pick = c; }
      }
      at = pick;
      for (let i = 0; i < hop && o + i < out.length; i++) { const f = i / hop; out[o + i] = (x[want + i] || 0) * (1 - f) + (x[at + i] || 0) * f; }
    } else out.set(x.subarray(0, hop));
    prev = at;
  }
  return out;
}

// ---------- the model ----------
// The model's working memory has room for 1000 steps (49 MB), and the browser copies all of it in and
// out for every 80 ms of speech. We never need more than ROOM steps, so the size written in the model
// file is changed before it's opened. Both numbers take two bytes, so nothing else in the file moves.
const ROOM = 640;
export function shrink(model) {
  let n = 0;
  for (let i = Math.floor(model.length * 0.99); i < model.length - 4; i++) {
    if (model[i] === 10 && model[i + 1] === 3 && model[i + 2] === 8 && model[i + 3] === 0xe8 && model[i + 4] === 7) { model[i + 3] = (ROOM & 127) | 128; model[i + 4] = ROOM >> 7; n++; }
  }
  return n;
}

const SIZE = { float32: Float32Array, int64: BigInt64Array, bool: Uint8Array };
export class Cloner {
  // get(name) returns the bytes of one of CLONE_FILES.
  static async open(ort, get, { room = true } = {}) {
    const c = new Cloner(), make = async (f, fix) => { const b = await get(f); fix?.(b); return ort.InferenceSession.create(b, { executionProviders: ['wasm'] }); };
    c.ort = ort; c.get = get; c.make = make;
    c.info = JSON.parse(new TextDecoder().decode(await get('bundle.json')));
    c.tokens = readTokenizer(await get('tokenizer.model'));
    c.room = 1000;
    // One after the other: opening them together needs far more memory at once.
    c.main = await make('flow_lm_main_int8.onnx', b => { if (room && shrink(b)) c.room = ROOM; });
    c.flow = await make('flow_lm_flow_int8.onnx');
    c.text = await make('text_conditioner_int8.onnx');
    c.dec = await make('mimi_decoder_int8.onnx');
    return c;
  }
  release() { for (const k of ['main', 'flow', 'text', 'dec']) { try { this[k]?.release(); } catch (e) {} this[k] = null; } this.voice = null; }

  blank(manifest, room = 1000) {
    const s = {};
    for (const e of manifest) {
      const dims = e.shape.map(d => d === 1000 ? room : d), data = new SIZE[e.dtype](dims.reduce((a, x) => a * x, 1));
      if (e.fill === 'nan') data.fill(NaN); else if (e.fill === 'ones') data.fill(1);
      s[e.input_name] = new this.ort.Tensor(e.dtype, data, dims);
    }
    return s;
  }
  // One step of the speaking model: remembers what it was given in state, and returns its outputs.
  async step(state, frame, words) {
    const T = this.ort.Tensor, none = d => new T('float32', new Float32Array(0), [1, 0, d]);
    const r = await this.main.run({ sequence: frame || none(LATENT), text_embeddings: words || none(DIM), ...state });
    for (const e of this.info.flow_lm_state_manifest) state[e.input_name] = r[e.output_name];
    return r;
  }

  // Listens to the sample ({ pcm, rate }) and returns the voice as numbers (DIM for every 80 ms).
  // It goes through the sample 2 seconds at a time, each with the second before it: the result is the
  // same (0.999 alike) as hearing it in one go, which would need over 1 GB of memory, too much for a phone.
  async hear({ pcm, rate }) {
    const x = pickPart(resample(pcm, rate)), n = Math.ceil(x.length / FRAME), T = this.ort.Tensor, step = 25, before = 12;
    const audio = new Float32Array(n * FRAME), out = new Float32Array(n * DIM); audio.set(x);
    const ear = await this.make('mimi_encoder_int8.onnx'); // only needed here, so it's let go right after
    try {
      for (let a = 0; a < n; a += step) {
        const from = Math.max(0, a - before), to = Math.min(n, a + step), part = audio.slice(from * FRAME, to * FRAME);
        const got = Object.values(await ear.run({ audio: new T('float32', part, [1, 1, part.length]) }))[0].data;
        out.set(got.subarray((a - from) * DIM, (to - from) * DIM), a * DIM);
      }
    } finally { ear.release(); }
    return out;
  }
  // Makes the model speak in a voice that hear() returned, until another one is learned.
  async learn(heard) {
    const npy = await this.get('bos_before_voice.npy'), bos = new Float32Array(npy.slice(npy.length - DIM * 4).buffer);
    const all = new Float32Array(DIM + heard.length); all.set(bos); all.set(heard, DIM);
    const state = this.blank(this.info.flow_lm_state_manifest, this.room);
    await this.step(state, null, new this.ort.Tensor('float32', all, [1, all.length / DIM, DIM]));
    this.voice = state; this.used = all.length / DIM;
  }

  // Speaks a piece of text in the learned voice. alive() turning false stops it early (returns null).
  // Returns the sound (24 kHz), which is empty when there is nothing to say.
  async speak(text, soft = false, alive = () => true) {
    const parts = [], list = pieces(text, t => this.tokens(t).length);
    for (const [i, [t, cut]] of list.entries()) {
      const p = prompt(t, cut || (soft && i === list.length - 1)); if (!p) continue;
      // Now and then the model loses its way and never finds the end of the sentence: try once more.
      let r = await this.say(p, alive); if (r && !r.ended) r = await this.say(p, alive);
      if (!r) return null;
      parts.push(r.pcm);
    }
    const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  async say(text, alive) {
    const T = this.ort.Tensor, ids = this.tokens(text), state = { ...this.voice };
    let emb = Object.values(await this.text.run({ token_ids: new T('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]) }))[0];
    await this.step(state, null, new T('float32', emb.data, [1, ids.length, DIM]));
    const extra = text.split(/\s+/).length <= 4 ? 5 : 3; // frames after the last word, so it isn't cut off
    // People say at least 3 tokens a second or so: past that, the model has lost its way.
    const max = Math.min(this.room - this.used - ids.length - 1, Math.ceil((ids.length / 3 + 2) * 12.5));
    const s = new T('float32', new Float32Array([0]), [1, 1]), t = new T('float32', new Float32Array([1]), [1, 1]);
    let frame = new T('float32', new Float32Array(LATENT).fill(NaN), [1, 1, LATENT]), stop = Infinity;
    const got = [];
    for (let i = 0; i < max; i++) {
      const r = await this.step(state, frame);
      if (i % 4 === 3) await new Promise(ok => setTimeout(ok)); // lets a "stop" from the page come through
      if (!alive()) return null;
      if (stop === Infinity && r.eos_logit.data[0] > EOS) stop = i + extra;
      const x = new Float32Array(LATENT);
      for (let k = 0; k < LATENT; k++) x[k] = Math.sqrt(-2 * Math.log(1 - Math.random()) * TEMP) * Math.cos(2 * Math.PI * Math.random());
      const d = (await this.flow.run({ c: r.conditioning, s, t, x: new T('float32', x, [1, LATENT]) })).flow_dir.data;
      const y = x.map((a, k) => a + d[k]);
      got.push(y); frame = new T('float32', y, [1, 1, LATENT]);
      if (i >= stop) break;
    }
    // Frames to sound, a second or so at a time.
    const out = new Float32Array(got.length * FRAME), mem = this.blank(this.info.mimi_state_manifest);
    for (let a = 0; a < got.length; a += 12) {
      const part = got.slice(a, a + 12), z = new Float32Array(part.length * LATENT); part.forEach((p, k) => z.set(p, k * LATENT));
      const r = await this.dec.run({ latent: new T('float32', z, [1, part.length, LATENT]), ...mem });
      for (const e of this.info.mimi_state_manifest) mem[e.input_name] = r[e.output_name];
      out.set(r.audio_frame.data, a * FRAME);
      if (!alive()) return null;
    }
    return { pcm: out, ended: stop < Infinity };
  }
}
