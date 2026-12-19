// Tests for the text rules in text.js. Run from the project folder with:  node --test
// No packages to install: this uses Node's built-in test runner (Node 18 or newer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean, sentences, pauseFor } from '../text.js';

// The sentence texts, grouped by paragraph, e.g. [['First.', 'Second.'], ['New paragraph.']]
const split = text => sentences(text).map(p => p.map(s => s.text));

test('splits plain sentences', () => {
  assert.deepEqual(split('Hello there. How are you? Great!'), [['Hello there.', 'How are you?', 'Great!']]);
  assert.deepEqual(split('No final punctuation'), [['No final punctuation']]);
  assert.deepEqual(split(''), []);
  assert.deepEqual(split('   \n\n  '), []);
});

test('abbreviations do not end a sentence', () => {
  assert.deepEqual(split('Dr. Smith met Mrs. Jones. They talked.'), [['Dr. Smith met Mrs. Jones.', 'They talked.']]);
  assert.deepEqual(split('He arrived at 3 p.m. on Monday.'), [['He arrived at 3 p.m. on Monday.']]);
  assert.deepEqual(split('Bring snacks, e.g. fruit, i.e. something healthy.'), [['Bring snacks, e.g. fruit, i.e. something healthy.']]);
  assert.deepEqual(split('The U.S. economy grew.'), [['The U.S. economy grew.']]);
  assert.deepEqual(split('Ph.D. students arrived.'), [['Ph.D. students arrived.']]);
  assert.deepEqual(split('Meet me on Main St. at noon.'), [['Meet me on Main St. at noon.']]);
});

test('words that are sometimes abbreviations', () => {
  // abbreviation when a number or lowercase word follows...
  assert.deepEqual(split('See No. 5 and fig. 3 here.'), [['See No. 5 and fig. 3 here.']]);
  assert.deepEqual(split('Open Sat. at noon.'), [['Open Sat. at noon.']]);
  assert.deepEqual(split('Apples, pears, etc. are fine.'), [['Apples, pears, etc. are fine.']]);
  // ...but an ordinary sentence end otherwise
  assert.deepEqual(split('I said no. Then I left.'), [['I said no.', 'Then I left.']]);
  assert.deepEqual(split('We sat. Then we ate.'), [['We sat.', 'Then we ate.']]);
  assert.deepEqual(split('Look at the sun. It is bright.'), [['Look at the sun.', 'It is bright.']]);
  assert.deepEqual(split('I work at Acme Inc. It is great.'), [['I work at Acme Inc.', 'It is great.']]);
  assert.deepEqual(split('Bring pens, paper, etc. Then sit down.'), [['Bring pens, paper, etc.', 'Then sit down.']]);
});

test('initials and decimals do not end a sentence', () => {
  assert.deepEqual(split('J. K. Rowling wrote it.'), [['J. K. Rowling wrote it.']]);
  assert.deepEqual(split('It costs $3.50 today. Version 2.1 is out.'), [['It costs $3.50 today.', 'Version 2.1 is out.']]);
});

test('line breaks: single = same sentence, blank line = new paragraph', () => {
  assert.deepEqual(split('This line wraps\nonto the next.\n\nNew paragraph!'), [['This line wraps onto the next.'], ['New paragraph!']]);
  assert.deepEqual(split('Windows line\r\nendings.\r\n\r\nWork too.'), [['Windows line endings.'], ['Work too.']]);
});

test('quotes and brackets stay with their sentence', () => {
  assert.deepEqual(split('She said "Stop." Then she left.'), [['She said "Stop."', 'Then she left.']]);
  assert.deepEqual(split('It was over (finally.) We went home.'), [['It was over (finally.)', 'We went home.']]);
});

test('clean() tidies symbols for speaking', () => {
  assert.equal(clean('Visit https://example.com/a.b now'), 'Visit link now');
  assert.equal(clean('A/B & C'), 'A or B and C');
  assert.equal(clean('Wait...really'), 'Wait… really');
  assert.equal(clean('Yes -- maybe'), 'Yes — maybe');
  assert.equal(clean('Really?! No!!!'), 'Really? No!');
  assert.equal(clean('**Bold** and # heading'), 'Bold and heading');
});

test('long sentences break only at breath points', () => {
  const long = 'This sentence keeps going, ' + 'and going, '.repeat(40) + 'until it ends.';
  const parts = sentences(long)[0];
  assert.ok(parts.length > 1, 'should be broken up');
  for (const p of parts) assert.ok(p.text.length <= 261, 'each part is short enough: ' + p.text.length);
  assert.ok(parts.slice(0, -1).every(p => p.soft && p.text.endsWith(',')), 'breaks fall after commas and are marked soft');
  assert.equal(parts.at(-1).soft, false);
  assert.equal(parts.map(p => p.text).join(' '), long, 'no words lost');
});

test('pause lengths follow punctuation', () => {
  assert.equal(pauseFor('Hello.', false, true), 0.7);      // end of paragraph
  assert.equal(pauseFor('and going,', true, false), 0.12); // soft break inside a long sentence
  assert.equal(pauseFor('Really?', false, false), 0.38);
  assert.equal(pauseFor('Wow!"', false, false), 0.38);     // closing quote ignored
  assert.equal(pauseFor('Well…', false, false), 0.5);
  assert.equal(pauseFor('Done.', false, false), 0.32);
  assert.equal(pauseFor('No punctuation', false, false), 0.2);
});

// Known limitation: an abbreviation that ends a sentence ("the U.S." before a new sentence) can't be
// told apart from one in the middle ("the U.S. Navy"), so the voice reads on without a pause.
test('abbreviation at the end of a sentence', { todo: 'not solvable with simple rules' }, () => {
  assert.deepEqual(split('I live in the U.S. Do you?'), [['I live in the U.S.', 'Do you?']]);
});

test('Markdown: headings and list items are read on their own, links as their text', () => {
  assert.deepEqual(split('# My Notes\nSome intro here.'), [['My Notes'], ['Some intro here.']]);
  assert.deepEqual(split('Shopping:\n- milk\n- bread\n* eggs'), [['Shopping:'], ['milk'], ['bread'], ['eggs']]);
  assert.deepEqual(split('1. Step one\n2) Step two. Then rest.'), [['Step one'], ['Step two.', 'Then rest.']]);
  assert.deepEqual(split('See [the docs](https://x.io/d) and ![a cat](cat.png) now.'), [['See the docs and a cat now.']]);
  // ordinary text is not mistaken for Markdown
  assert.deepEqual(split('It was #1 - by far.\nMore text.'), [['It was 1 - by far.', 'More text.']]);
});

// For highlighting: each sentence knows where it came from in the original text.
const sources = text => sentences(text).flat().map(s => text.slice(s.start, s.end));

test('sentences point back to the original text', () => {
  assert.deepEqual(sources('Dr. Smith met Mrs. Jones. They talked.'), ['Dr. Smith met Mrs. Jones.', 'They talked.']);
  assert.deepEqual(sources('Visit https://example.com/a.b now. Ok & done.'), ['Visit https://example.com/a.b now.', 'Ok & done.']);
  assert.deepEqual(sources('  Wraps\r\nhere.\n\n\nNew   para?! Yes...'), ['Wraps\r\nhere.', 'New   para?!', 'Yes...']);
  // Markdown symbols at the very start are dropped when cleaning, so the highlight starts at the word.
  assert.deepEqual(sources('**Bold** text. 😀 Emoji first.'), ['Bold** text.', '😀 Emoji first.']);
});

test('sentence positions are in order and never overlap', () => {
  const text = 'One... -- two?! Three.\n\n' + 'A long part, '.repeat(40) + 'end.';
  let last = 0;
  for (const s of sentences(text).flat()) {
    assert.ok(s.start >= last && s.end >= s.start && s.end <= text.length, JSON.stringify(s));
    last = s.end;
  }
});
