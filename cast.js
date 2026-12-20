// NARRATOR PRO character voices: decides who is speaking each part of a text, so the narrator,
// the dialogue and each named character can be read in different voices.
// Used by the voice worker (w.js) and the page (to list the characters it found).
// Tested by tests/cast.test.js (run: node --test).
//
// Two kinds of text are understood:
// - Stories: text in quotation marks is dialogue. When the text says who is talking next to the
//   quote ("said Tom", "Mary asked"), that character's voice is used. In the same paragraph, other
//   quotes without a name are given to the same character (one speaker per paragraph is the usual rule).
// - Scripts: lines that start with a name and a colon ("TOM: Where were you?"). The name isn't read.

const SAY = 'said|says|asked|asks|replied|replies|answered|answers|whispered|whispers|shouted|shouts|cried|cries|called|calls|muttered|mutters|murmured|murmurs|added|adds|continued|continues|exclaimed|yelled|screamed|began|told|tells|snapped|sighed|laughed|growled|demanded|insisted|explained|agreed|suggested|warned|repeated|protested|admitted|declared|interrupted|observed|remarked|returned|retorted|responded|announced|breathed|hissed|groaned|sobbed|stammered|pleaded|wondered|grinned|smiled|nodded';
const TITLE = "(?:(?:Mr|Mrs|Ms|Mx|Dr|Prof|Miss|Lady|Lord|Sir|Madam|Aunt|Uncle|Captain|Professor|King|Queen|Prince|Princess|Father|Mother|Brother|Sister|Master|Mistress)\\.?\\s+)";
const NAME = `(${TITLE}?[A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?)`;
// Capitalized words that are not names (start of a sentence, pronouns).
const NOT = new Set('He She They I We You It His Her Their Its The A An This That These Those Then But And So Or One Someone Everyone Nobody Somebody Everybody There Here Yes No Oh Ah Well Now What Who When Where Why How If As At In On Of For With To From By Not All Some Each Both After Before While Still Just Again Later Finally'.split(' '));
const AFTER = [new RegExp(`^[ \\t]*[,—–-]?[ \\t]*(?:${SAY})[ \\t]+${NAME}`), new RegExp(`^[ \\t]*[,—–-]?[ \\t]*${NAME}[ \\t]+(?:${SAY})\\b`)];
const BEFORE = [new RegExp(`${NAME}[ \\t]+(?:${SAY})(?:[ \\t]+\\w+)?[ \\t]*[,:]?[ \\t]*$`), new RegExp(`(?:${SAY})[ \\t]+${NAME}[ \\t]*[,:]?[ \\t]*$`)];

// "Mr. Darcy" and "Mr Darcy" are the same person.
const tidy = name => name.replace(/\.(?=\s)/g, '').replace(/\s+/g, ' ').trim();
function nameIn(text, list) {
  for (const re of list) {
    const m = text.match(re);
    if (m && !NOT.has(m[1].split(/\s+/)[0].replace(/\.$/, ''))) return tidy(m[1]);
  }
  return null;
}

// Paragraphs: [start, end) ranges separated by blank lines.
function paragraphs(text) {
  const out = []; let pos = 0;
  for (const m of text.matchAll(/\n[ \t]*\n\s*/g)) { if (m.index > pos) out.push([pos, m.index]); pos = m.index + m[0].length; }
  if (pos < text.length) out.push([pos, text.length]);
  return out;
}

// A quote must look like speech: two or more words, or a closing punctuation mark. "Scare quotes"
// around one word ("the so-called “expert”") stay with the narrator.
const speechy = inner => /\S\s+\S/.test(inner.trim()) || /[.,!?…—–-]$/.test(inner.trim());

// The quotes of a text: [{ start, end, who }] where text.slice(start, end) includes the quote marks.
// A quote that isn't closed ends at the end of its paragraph (long speeches often leave it open).
export function quotes(text) {
  const curly = /[“”]/.test(text), straight = /"/.test(text);
  const single = !curly && !straight; // British books often use ‘…’ for speech
  const out = [];
  for (const [ps, pe] of paragraphs(text)) {
    const para = text.slice(ps, pe), found = [];
    let open = -1;
    for (let i = 0; i < para.length; i++) {
      const c = para[i], prev = para[i - 1] || ' ', next = para[i + 1] || ' ';
      let opens = false, closes = false;
      if (c === '“') opens = true;
      else if (c === '”') closes = true;
      else if (c === '"') { if (open < 0) opens = true; else closes = true; }
      else if (single && c === '‘' && !/[A-Za-z]/.test(prev)) opens = true;
      else if (single && c === '’' && open >= 0 && !/[A-Za-z]/.test(next)) closes = true; // not "don’t"
      if (opens && open < 0) open = i;
      else if (closes && open >= 0) { found.push([open, i + 1]); open = -1; }
    }
    if (open >= 0) found.push([open, para.length]);
    const kept = found.filter(([a, b]) => speechy(para.slice(a + 1, b - 1)));
    let who = null;
    const named = kept.map(([a, b], k) => {
      const after = para.slice(b, (kept[k + 1] || [para.length])[0]).slice(0, 80);
      const before = para.slice(k ? kept[k - 1][1] : 0, a).slice(-80);
      const n = nameIn(after, AFTER) || nameIn(before, BEFORE);
      if (n && !who) who = n;
      return n;
    });
    kept.forEach(([a, b], k) => out.push({ start: ps + a, end: ps + b, who: named[k] || who }));
  }
  return out;
}

// Script lines: "NAME: what they say". Only counts as a script when at least three lines and two
// different names look like that, so a stray "Note: ..." isn't taken for a character.
const LABEL = /^[ \t]*([A-Z][A-Za-z'’.\-]*(?:[ \t]+[A-Z][A-Za-z'’.\-]*){0,2})[ \t]*:[ \t]+(?=\S)/gm;
const NOT_LABEL = /^(note|notes|warning|tip|step|example|chapter|part|scene|act|summary|source|update|edit|ps|p\.s|re|subject|from|to|date|time|title|author|q|a)$/i;
export function scriptLines(text) {
  const hits = [...text.matchAll(LABEL)].filter(m => !NOT_LABEL.test(m[1]) && m[1].length <= 30);
  const names = new Set(hits.map(m => tidy(m[1]).toLowerCase()));
  if (hits.length < 3 || names.size < 2) return [];
  return hits.map(m => {
    const from = m.index + m[0].length, nl = text.indexOf('\n', from);
    return { label: m.index, start: from, end: nl < 0 ? text.length : nl, who: tidy(m[1]) };
  });
}

// Who speaks in a text, for the page: { mode: 'script' | 'story' | null, names: [[name, lines]], lines }
export function characters(text) {
  const script = scriptLines(text), list = script.length ? script : quotes(text);
  const count = new Map();
  for (const q of list) if (q.who) {
    const key = [...count.keys()].find(k => k.toLowerCase() === q.who.toLowerCase()) || q.who;
    count.set(key, (count.get(key) || 0) + 1);
  }
  return { mode: script.length ? 'script' : list.length ? 'story' : null, names: [...count].sort((a, b) => b[1] - a[1]), lines: list.length };
}

// Which voice reads each part of the text: [{ start, end, voice }], in order, covering the whole text
// except script names. cast: { on, dialogue, people: { name: voice } }; narrator is the chosen voice.
export function castRuns(text, cast, narrator) {
  if (!cast?.on) return [{ start: 0, end: text.length, voice: narrator }];
  const people = new Map(Object.entries(cast.people || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const voiceOf = who => (who && people.get(who.toLowerCase())) || cast.dialogue || narrator;
  const script = scriptLines(text), runs = [];
  let pos = 0;
  const add = (start, end, voice) => {
    if (end <= start) return;
    const last = runs[runs.length - 1];
    if (last && last.voice === voice && last.end === start) last.end = end; else runs.push({ start, end, voice });
  };
  if (script.length) for (const s of script) { add(pos, s.label, narrator); add(s.start, s.end, voiceOf(s.who)); pos = s.end; }
  else for (const q of quotes(text)) { add(pos, q.start, narrator); add(q.start, q.end, voiceOf(q.who)); pos = q.end; }
  add(pos, text.length, narrator);
  return runs.length ? runs : [{ start: 0, end: text.length, voice: narrator }];
}
