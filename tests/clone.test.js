// Tests for the voice cloning helpers (clone.js). The model itself isn't run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTokenizer, prompt, pieces, readWav, resample, pickPart, stretch, shrink, RATE } from '../clone.js';

const tone = (hz, secs, rate = RATE) => Float32Array.from({ length: Math.round(secs * rate) }, (_, i) => 0.5 * Math.sin(2 * Math.PI * hz * i / rate));
// How many times a second the sound crosses zero upwards: its pitch.
const pitch = (x, rate = RATE) => { let n = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) n++; return n / (x.length / rate); };

// A tiny tokenizer file: pieces with scores, plus the raw bytes used for characters it doesn't know.
function tokenizerFile(list) {
  const enc = new TextEncoder(), out = [];
  for (const [text, score, type] of list) {
    const t = enc.encode(text), body = [10, t.length, ...t, 21, ...new Uint8Array(new Float32Array([score]).buffer), 24, type];
    out.push(10, body.length, ...body);
  }
  return new Uint8Array(out);
}

test('tokenizer picks the most likely pieces and spells unknown characters as bytes', () => {
  const bytes = Array.from({ length: 256 }, (_, i) => [`<0x${i.toString(16).toUpperCase().padStart(2, '0')}>`, 0, 6]);
  const tok = readTokenizer(tokenizerFile([['<unk>', 0, 2], ...bytes, ['▁', -3, 1], ['▁hi', -2, 1], ['h', -5, 1], ['i', -5, 1]]));
  assert.deepEqual(tok('hi'), [258]);
  assert.deepEqual(tok('hi hi'), [258, 258]);
  assert.deepEqual(tok('é'), [257, 1 + 0xc3, 1 + 0xa9]);
});

test('text is prepared the way the model expects', () => {
  assert.equal(prompt('hello there'), 'Hello there.');
  assert.equal(prompt('“Is it?” she asked,'), 'Is it? she asked.');
  assert.equal(prompt('It’s fine…'), "It's fine...");
  assert.equal(prompt('and then,', true), 'and then,');
  assert.equal(prompt('— … !'), '');
  assert.equal(prompt('日本'), '日本.');
});

test('long text is cut into pieces that fit, without losing words', () => {
  const count = t => t.split(' ').length, text = 'One two three four, five six seven eight. Nine ten eleven twelve thirteen, fourteen fifteen sixteen seventeen.';
  const list = pieces(text, count, 6);
  assert.ok(list.every(([t]) => count(t) <= 6));
  assert.equal(list.map(([t]) => t).join(' '), text);
  assert.equal(list.at(-1)[1], false);
  assert.ok(list.some(([, soft]) => soft));
  assert.deepEqual(pieces('Short.', count, 6), [['Short.', false]]);
});

test('reads the sample made by the Make my voice page', () => {
  const b = new DataView(new ArrayBuffer(48)), w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint32(24, 48000, true); w(36, 'data'); b.setUint32(40, 4, true); b.setInt16(44, 16384, true); b.setInt16(46, -16384, true);
  const r = readWav(b.buffer);
  assert.equal(r.rate, 48000); assert.deepEqual([...r.pcm], [0.5, -0.5]);
  assert.throws(() => readWav(new ArrayBuffer(100)), /record it again/);
});

test('changing the sample rate keeps length and pitch, and removes sounds too high to keep', () => {
  for (const from of [48000, 44100, 16000]) {
    const y = resample(tone(440, 1, from), from);
    assert.ok(Math.abs(y.length - RATE) < 3); assert.ok(Math.abs(pitch(y) - 440) < 3);
  }
  const high = resample(tone(15000, 0.5, 48000), 48000).slice(500, -500);
  assert.ok(Math.max(...high.map(Math.abs)) < 0.02);
});

test('the part of the sample used ends at a pause', () => {
  const x = tone(200, 5); x.fill(0, 3 * RATE, 3.3 * RATE);
  const end = pickPart(x, RATE, 4).length / RATE;
  assert.ok(end >= 3 && end <= 3.3, String(end));
  assert.equal(pickPart(x, RATE, 10).length, x.length);
});

test('speed changes the length but not the pitch', () => {
  const x = tone(180, 2);
  for (const s of [0.6, 0.75, 1.3, 1.5]) {
    const y = stretch(x, s);
    assert.ok(Math.abs(y.length - x.length / s) < 2); assert.ok(Math.abs(pitch(y) - 180) < 6, `${s}: ${pitch(y)}`);
  }
  assert.equal(stretch(x, 1), x);
});

test('shrinking the model\'s memory only changes the size numbers', () => {
  const m = new Uint8Array(1000), at = 995; m.set([10, 3, 8, 0xe8, 7], at);
  assert.equal(shrink(m), 1);
  assert.equal((m[at + 3] & 127) + (m[at + 4] << 7), 640);
});
