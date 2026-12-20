// Tests for the character voice rules in cast.js. Run from the project folder with:  node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quotes, scriptLines, characters, castRuns } from '../cast.js';

const said = text => quotes(text).map(q => [text.slice(q.start, q.end), q.who]);

test('finds who is talking next to a quote', () => {
  assert.deepEqual(said('"Good morning," said Tom. "Hi," Mary replied.'), [['"Good morning,"', 'Tom'], ['"Hi,"', 'Mary']]);
  assert.deepEqual(said('“Come here,” Mary whispered.\n\n“Why?” asked Mr. Darcy.'), [['“Come here,”', 'Mary'], ['“Why?”', 'Mr Darcy']]);
  assert.deepEqual(said('Tom said, "We should go now."'), [['"We should go now."', 'Tom']]);
  assert.deepEqual(said('"Is it far?" he asked.'), [['"Is it far?"', null]]);
});

test('one speaker per paragraph', () => {
  assert.deepEqual(said('"Stop," said Anna. She looked around. "Someone is here."'), [['"Stop,"', 'Anna'], ['"Someone is here."', 'Anna']]);
});

test('scare quotes stay with the narrator', () => {
  assert.deepEqual(said('He called it a "plan" and left.'), []);
  assert.deepEqual(said('She said "no".'), []); // one word, no punctuation inside
});

test('an unclosed quote ends with its paragraph', () => {
  assert.deepEqual(said('"This goes on and on\n\n"and on," said Jo.'), [['"This goes on and on', null], ['"and on,"', 'Jo']]);
});

test('British single quotes, but not apostrophes', () => {
  assert.deepEqual(said('‘I don’t know,’ said Harry.'), [['‘I don’t know,’', 'Harry']]);
});

test('script lines', () => {
  const s = 'TOM: Where were you?\nMARY: Out.\nTOM: All night?\n(She leaves.)';
  assert.deepEqual(scriptLines(s).map(l => [l.who, s.slice(l.start, l.end)]), [['TOM', 'Where were you?'], ['MARY', 'Out.'], ['TOM', 'All night?']]);
  assert.deepEqual(scriptLines('Note: bring snacks.\nTip: arrive early.\nNote: be kind.'), []);
  assert.deepEqual(scriptLines('Tom: hi.\nTom: hello.\nTom: hey.'), []); // one name isn't a script
});

test('lists the characters it found', () => {
  const c = characters('"Hi," said Tom.\n\n"Hello," said Mary.\n\n"Again," said Tom.');
  assert.equal(c.mode, 'story');
  assert.deepEqual(c.names, [['Tom', 2], ['Mary', 1]]);
  assert.equal(characters('Just a plain sentence.').mode, null);
});

test('voices for each part of the text', () => {
  const text = '"Hi," said Tom. "Bye," said Mary.';
  const runs = t => castRuns(t, { on: true, dialogue: 'D', people: { tom: 'T' } }, 'N').map(r => [t.slice(r.start, r.end), r.voice]);
  assert.deepEqual(runs(text), [['"Hi,"', 'T'], [' said Tom. ', 'N'], ['"Bye,"', 'D'], [' said Mary.', 'N']]);
  assert.deepEqual(runs('"Go," said Mary.'), [['"Go,"', 'D'], [' said Mary.', 'N']]);
  // script: the names are not read
  assert.deepEqual(runs('TOM: Hi.\nANN: Hello.\nTOM: Bye.'), [['Hi.', 'T'], ['\n', 'N'], ['Hello.', 'D'], ['\n', 'N'], ['Bye.', 'T']]);
  // off: one voice for everything
  assert.deepEqual(castRuns(text, { on: false }, 'N'), [{ start: 0, end: text.length, voice: 'N' }]);
});
