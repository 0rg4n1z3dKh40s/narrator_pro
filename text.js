// NARRATOR PRO text rules: clean up text and decide where the voice may pause.
// Used by the voice worker (w.js) and tested by tests/text.test.js (run: node --test).

// Always abbreviations: a period after these never ends a sentence.
const ABBR = /\b(Mr|Mrs|Ms|Mx|Dr|Prof|Sr|Jr|St|Mt|Ft|vs|approx|dept|jan|feb|apr|jun|jul|aug|sep|sept|oct|nov|dec|mon|tue|tues|thu|thurs|fri|blvd|rd)\.(?=\s)/gi;
// These are also ordinary words ("I said no."), or often end a sentence ("Acme Inc."), so they only
// count as abbreviations when a number or a lowercase word follows: "No. 5", "Sat. at noon", "etc. and".
const MAYBE = /\b(no|etc|est|fig|inc|ltd|co|corp|vol|ch|pt|ave|mar|wed|sat|sun)\.(?=\s+(\S))/gi;
const DOT = '\uE000'; // stands in for a period that does not end a sentence

export function clean(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\u2029')           // blank line = new paragraph
    .replace(/\n/g, ' ')                     // single line break = wrapped line, not a pause
    .replace(/https?:\/\/\S+/g, 'link')       // don't spell out URLs
    .replace(/\s*\.{3,}\s*/g, '… ')
    .replace(/\s+--\s+|\s+–\s+|\s*—\s*/g, ' — ')
    .replace(/([!?])[!?]+/g, '$1')   // "?!" keeps the question
    .replace(/\s*\/\s*/g, ' or ')
    .replace(/&/g, ' and ')
    .replace(/[*_#~`>|]+/g, ' ')             // markdown symbols
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function protect(p) {
  return p
    .replace(ABBR, m => m.slice(0, -1) + DOT)
    .replace(MAYBE, (m, w, next) => /[a-z\d]/.test(next) ? w + DOT : m)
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

export function sentences(text) {
  return clean(text).split('\u2029').map(p => {
    const parts = protect(p).match(/[^.!?…]+(?:[.!?…]+["”’»)\]]*|$)/g) || [];
    return parts.map(x => unprotect(x).trim()).filter(Boolean).flatMap(breakLong);
  }).filter(p => p.length);
}

export function pauseFor(text, soft, paraEnd) {
  if (paraEnd) return 0.7;
  if (soft) return 0.12;
  const end = text.replace(/["”’»)\]\s]+$/, '').slice(-1);
  if (end === '?' || end === '!') return 0.38;
  if (end === '…') return 0.5;
  if (end === '.') return 0.32;
  return 0.2;
}

