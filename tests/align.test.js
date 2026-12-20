// Tests for the script matching in align.js (the "Make my voice" recording screen).
// Run from the project folder with:  node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCRIPT, norm, words, scriptWords, same, align, clean } from '../align.js';

const script = scriptWords(['The quick brown fox.', 'Could you bring me three red apples?']);
const run = (from, text) => align(script, from, words(text));

test('normalizes words the way the recognizer writes them', () => {
  assert.equal(norm('Hello,'), 'hello');
  assert.equal(norm('It’s'), 'its');
  assert.equal(norm('3'), 'three');
  assert.deepEqual(words('Hello, this is—my own voice.'), ['hello', 'this', 'is', 'my', 'own', 'voice']);
});

test('script words know their sentence and keep their punctuation for display', () => {
  assert.deepEqual(script.slice(3, 5), [{ show: 'fox.', n: 'fox', s: 0 }, { show: 'Could', n: 'could', s: 1 }]);
  assert.equal(scriptWords().length, SCRIPT.join(' ').split(/\s+/).length);
});

test('sound-alikes and near misses count, short words must be exact', () => {
  assert.ok(same('red', 'read'));
  assert.ok(same('agreed', 'agree'));
  assert.ok(same('mornin', 'morning'));
  assert.ok(!same('bitch', 'dog'));
  assert.ok(!same('the', 'thy'));
  assert.ok(!same('cat', 'car'));
});

test('a clean reading lights every word', () => {
  const r = run(0, 'The quick brown fox. Could you');
  assert.deepEqual(r.hit, [0, 1, 2, 3, 4, 5]);
  assert.equal(r.junk, 0); assert.equal(r.end, 6);
  assert.ok(clean(script, r));
});

test('filler words are ignored', () => {
  const r = run(0, 'Um, the quick, uh, brown fox');
  assert.deepEqual(r.hit, [0, 1, 2, 3]); assert.ok(clean(script, r));
});

test('a word the recognizer dropped is passed over, but only one per sentence', () => {
  const one = run(4, 'Could you bring three red apples');
  assert.deepEqual(one.missed, [7]); assert.ok(clean(script, one));
  const two = run(4, 'Could bring three red apples');
  assert.deepEqual(two.missed, [5, 7]); assert.ok(!clean(script, two));
});

test('a stumble or repeat spoils the stretch', () => {
  assert.ok(!clean(script, run(0, 'The quick the quick brown fox')));
  assert.ok(!clean(script, run(0, 'The quick cat jumped')));
  assert.ok(!clean(script, run(0, 'Something else entirely')));
});

test('one stray word is forgiven in a long stretch only', () => {
  assert.ok(clean(script, run(0, 'The quick brown fox could you bring me well three')));
  assert.ok(!clean(script, run(0, 'The quick well brown')));
});

test('matching continues from where the reader is', () => {
  const r = run(4, 'Could you bring me three red apples');
  assert.deepEqual(r.hit, [4, 5, 6, 7, 8, 9, 10]); assert.equal(r.end, 11);
});
