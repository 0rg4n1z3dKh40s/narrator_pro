// NARRATOR PRO text rules: clean up text and decide where the voice may pause.
// Used by the voice worker (w.js) and tested by tests/text.test.js (run: node --test).

// Always abbreviations: a period after these never ends a sentence.
const ABBR = /\b(Mr|Mrs|Ms|Mx|Dr|Prof|Sr|Jr|St|Mt|Ft|vs|approx|dept|jan|feb|apr|jun|jul|aug|sep|sept|oct|nov|dec|mon|tue|tues|thu|thurs|fri|blvd|rd)\.(?=\s)/gi;
// These are also ordinary words ("I said no."), or often end a sentence ("Acme Inc."), so they only
// count as abbreviations when a number or a lowercase word follows: "No. 5", "Sat. at noon", "etc. and".
const MAYBE = /\b(no|etc|est|fig|inc|ltd|co|corp|vol|ch|pt|ave|mar|wed|sat|sun)\.(?=\s+(\S))/gi;
const DOT = '\uE000'; // stands in for a period that does not end a sentence

// ---------- Text that remembers where each character came from ----------
// For highlighting, every sentence must know its place in the person's original text, even though
// cleaning changes the text ("&" becomes "and", a URL becomes "link"). So each step below works on
// { s, a, b }: the text s, and for every character the start (a) and end (b) of the original text it
// came from. rep() behaves exactly like String.replace and keeps a and b up to date.
function track(text) { const a = new Array(text.length), b = new Array(text.length); for (let i = 0; i < text.length; i++) { a[i] = i; b[i] = i + 1; } return { s: text, a, b }; }

function rep(t, re, repl) {
  let s = '', pos = 0; const a = [], b = [];
  const keep = (from, to) => { s += t.s.slice(from, to); for (let i = from; i < to; i++) { a.push(t.a[i]); b.push(t.b[i]); } };
  t.s.replace(re, (...args) => {
    const m = args[0], at = args[args.length - 2];
    const out = typeof repl === 'function' ? repl(...args) : repl.replace(/\$(\d)/g, (_, n) => args[+n] ?? '');
    keep(pos, at);
    if (out.length === m.length) { for (let i = 0; i < out.length; i++) { a.push(t.a[at + i]); b.push(t.b[at + i]); } }
    else { const from = m.length ? t.a[at] : (at < t.s.length ? t.a[at] : t.b[at - 1] ?? 0), to = m.length ? t.b[at + m.length - 1] : from; for (let i = 0; i < out.length; i++) { a.push(from); b.push(to); } }
    s += out; pos = at + m.length; return out;
  });
  keep(pos, t.s.length);
  return { s, a, b };
}
const sub = (t, from, to) => ({ s: t.s.slice(from, to), a: t.a.slice(from, to), b: t.b.slice(from, to) });

function cleanTracked(text) {
  let t = track(text);
  for (const [re, r] of [
    [/\r\n?/g, '\n'],
    // Markdown (and pasted lists): headings and list items are read as their own paragraphs,
    // list markers ("-", "*", "1.") are not read, and a link is read as just its text.
    [/\n(?=[ \t]*(?:#{1,6}|[-*+]|\d{1,3}[.)])[ \t])/g, '\n\n'],
    [/^[ \t]*#{1,6}[ \t]+([^\n]*)\n?/gm, '$1\n\n'],
    [/^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+/gm, ''],
    [/!?\[([^\]\n]+)\]\([^)\s]+\)/g, '$1'],
    [/[ \t]+\n/g, '\n'],
    [/\n{2,}/g, '\u2029'],            // blank line = new paragraph
    [/\n/g, ' '],                      // single line break = wrapped line, not a pause
    [/https?:\/\/\S+/g, 'link'],       // don't spell out URLs
    [/\s*\.{3,}\s*/g, '… '],
    [/\s+--\s+|\s+–\s+|\s*—\s*/g, ' — '],
    [/([!?])[!?]+/g, '$1'],            // "?!" keeps the question
    [/\s*\/\s*/g, ' or '],
    [/&/g, ' and '],
    [/[*_#~`>|]+/g, ' '],              // markdown symbols
    [/[ \t]{2,}/g, ' '],
    [/^\s+|\s+$/g, '']                 // trim
  ]) t = rep(t, re, r);
  return t;
}
export const clean = text => cleanTracked(text).s;

function protect(t) {
  t = rep(t, ABBR, m => m.slice(0, -1) + DOT);
  t = rep(t, MAYBE, (m, w, next) => /[a-z\d]/.test(next) ? w + DOT : m);
  t = rep(t, /\b(e\.g|i\.e|a\.m|p\.m|u\.s|u\.k|d\.c|ph\.d)\./gi, m => m.replace(/\./g, DOT));
  t = rep(t, /\b([A-Z])\.(?=\s*[A-Z][\.a-z])/g, '$1' + DOT);   // initials: J. K. Rowling
  return rep(t, /(\d)\.(\d)/g, '$1' + DOT + '$2');             // 3.5
}

// Shrink [i, j) of s so it has no whitespace at either end.
function trimSpan(s, i, j) { while (i < j && /\s/.test(s[i])) i++; while (j > i && /\s/.test(s[j - 1])) j--; return [i, j]; }

// Long sentences are only broken at real breath points. Works on the span [i, j) of s; returns spans.
function breakLong(s, i, j) {
  const out = [];
  while (j - i > 260) {
    const win = s.slice(i, i + 260);
    let cut = Math.max(win.lastIndexOf('; '), win.lastIndexOf(': '), win.lastIndexOf(' — '));
    if (cut < 80) cut = win.lastIndexOf(', ');
    if (cut < 80) { const m = win.slice(80).search(/ (and|but|or|so|because|which|while|when|then) /); cut = m >= 0 ? 80 + m : -1; }
    if (cut < 60) cut = win.lastIndexOf(' ');
    if (cut < 20) cut = 260;
    out.push([...trimSpan(s, i, i + cut + 1), true]);
    [i, j] = trimSpan(s, i + cut + 1, j);
  }
  if (j > i) out.push([i, j, false]);
  return out;
}

// Splits text into paragraphs of sentences: [[{ text, soft, start, end }, ...], ...]
// text is what the voice reads; text.slice(start, end) of the original is where it came from.
export function sentences(text) {
  const t = cleanTracked(text), paras = [];
  let last = 0; // sentences never overlap in the original text, even when one cleanup step joined two of them
  for (let from = 0; from <= t.s.length;) {
    let to = t.s.indexOf('\u2029', from); if (to < 0) to = t.s.length;
    const p = protect(sub(t, from, to)), plain = p.s.split(DOT).join('.'), list = [];
    for (const x of p.s.matchAll(/[^.!?…]+(?:[.!?…]+["”’»)\]]*|$)/g)) {
      const [i, j] = trimSpan(plain, x.index, x.index + x[0].length);
      if (j > i) for (const [u, v, soft] of breakLong(plain, i, j)) if (v > u) {
        let [start, end] = trimSpan(text, Math.max(last, p.a[u]), Math.max(last, p.b[v - 1]));
        if (end <= start) start = end = last;
        list.push({ text: plain.slice(u, v), soft, start, end }); last = end;
      }
    }
    if (list.length) paras.push(list);
    from = to + 1;
  }
  return paras;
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

