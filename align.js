// NARRATOR PRO "Make my voice": match what the speech recognizer heard against the script.
// Used by voice.html and tested by tests/align.test.js (run: node --test).
// Plain functions with no browser parts, so the rules can be tested without a microphone.

// The script read aloud to record a voice sample. It covers most English sounds, avoids names and
// numbers (the recognizer often spells those differently), and its second line is the consent line.
export const SCRIPT = [
  'Hello! This is my own voice, recorded on my own device.',
  'I agree to let this app learn how my voice sounds.',
  'The quick brown fox jumps over the lazy dog near the river bank.',
  'On sunny mornings, I like warm coffee and a quiet walk.',
  'Could you bring me three red apples from the market?',
  'Every story sounds better when it is read slowly and clearly.',
  'Thank you for listening, and I hope you enjoyed it!'
];

const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
// Words people say that aren't in the script but don't spoil a recording ("um, the quick…").
const FILLER = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'er', 'erm', 'ah', 'hmm', 'hm', 'mm', 'mhm']);
// Words that sound the same; the recognizer can't know which one was meant.
const SAME = [['read', 'red', 'reed'], ['to', 'too', 'two'], ['there', 'their', 'theyre'], ['for', 'four'], ['by', 'buy', 'bye'], ['know', 'no'], ['new', 'knew'], ['hear', 'here'], ['right', 'write'], ['our', 'hour'], ['i', 'eye'], ['ok', 'okay']];
const SOUND = new Map(); SAME.forEach((g, i) => g.forEach(w => SOUND.set(w, i)));

// "Hello," → "hello", "it's" → "its", "3" → "three"
export function norm(w) {
  const s = String(w).toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9']/g, '').replace(/'/g, '');
  return /^\d+$/.test(s) && +s <= 10 ? NUM[+s] : s;
}

// The words a piece of text is made of, as the recognizer would write them.
export const words = text => String(text).split(/[\s\-–—]+/).map(norm).filter(Boolean);

// The script as a list of words, each knowing its sentence, with the text to show on screen.
export function scriptWords(script = SCRIPT) {
  const out = [];
  script.forEach((sentence, s) => {
    for (const show of sentence.split(/\s+/).filter(Boolean)) {
      const n = norm(show);
      if (n) out.push({ show, n, s }); else if (out.length) out[out.length - 1].show += ' ' + show; // a lone "—" stays with its word
    }
  });
  return out;
}

function dist(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// Does a heard word count as the script word? Exact, a sound-alike, or a near miss in spelling for
// longer words ("agreed" for "agree", "mornin" for "morning"). Short words must be exact.
export function same(heard, want) {
  if (heard === want) return true;
  if (SOUND.has(heard) && SOUND.get(heard) === SOUND.get(want)) return true;
  const n = want.length;
  return n >= 4 && dist(heard, want) <= (n >= 7 ? 2 : 1);
}

// Line up what was heard with the script, starting at script word `from`.
// Returns:
//   hit:    script word indexes that were heard, in order
//   missed: script words passed over because the recognizer probably dropped them (up to SKIP in a row)
//   junk:   heard words that fit nowhere (a stumble, a repeat, a cough the recognizer wrote down)
//   end:    the script word to expect next
export const SKIP = 2;
export function align(script, from, heard) {
  const hit = [], missed = []; let pos = from, junk = 0;
  for (const h of heard) {
    if (FILLER.has(h)) continue;
    let k = -1;
    for (let j = 0; j <= SKIP && pos + j < script.length; j++) if (same(h, script[pos + j].n)) { k = j; break; }
    if (k < 0) { junk++; continue; }
    for (let j = 0; j < k; j++) missed.push(pos + j);
    hit.push(pos + k); pos += k + 1;
  }
  return { hit, missed, junk, end: pos };
}

// Is a finished stretch of speech good enough to keep? Everything said must be in the script, except
// one stray word in a long stretch (the recognizer mishears now and then), and no sentence may lose
// more than one word to the recognizer.
export function clean(script, r) {
  if (!r.hit.length) return false;
  if (r.junk > (r.hit.length >= 8 ? 1 : 0)) return false;
  const per = {}; for (const i of r.missed) per[script[i].s] = (per[script[i].s] || 0) + 1;
  return Object.values(per).every(n => n <= 1);
}
