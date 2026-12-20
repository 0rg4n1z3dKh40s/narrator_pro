// Tests for opening books in book.js. Run from the project folder with:  node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { splitChapters, gutenberg, pdfText, unzip, readBook } from '../book.js';

const para = (n, word = 'word') => Array.from({ length: n }, () => word).join(' ') + '.';

test('finds chapter headings', () => {
  const text = `My Book\n\nChapter 1\n\n${para(80)}\n\nCHAPTER II. The Storm\n\n${para(80)}\n\n# Epilogue\n\n${para(80)}`;
  assert.deepEqual(splitChapters(text).map(c => c.title), ['Chapter 1', 'CHAPTER II. The Storm', 'Epilogue']);
  assert.ok(splitChapters(text)[0].text.startsWith('My Book')); // the title line joins the first chapter
});

test('a short one-line paragraph is not a heading', () => {
  const text = `Chapter 1\n\n${para(80)}\n\nPart of me wanted to stay.\n\n${para(80)}\n\nChapter 2\n\n${para(80)}`;
  assert.deepEqual(splitChapters(text).map(c => c.title), ['Chapter 1', 'Chapter 2']);
});

test('a contents list joins the first chapter', () => {
  const text = `Contents\n\nChapter 1\n\nChapter 2\n\nChapter 1\n\n${para(80)}\n\nChapter 2\n\n${para(80)}`;
  const ch = splitChapters(text);
  assert.equal(ch.length, 2);
  assert.ok(ch[0].text.includes('Contents'));
});

test('a text without chapters is cut into parts at paragraph breaks', () => {
  const text = Array.from({ length: 10 }, () => para(1000)).join('\n\n');
  const ch = splitChapters(text);
  assert.ok(ch.length >= 2 && ch.length <= 4, `got ${ch.length} parts`);
  assert.equal(ch[0].title, 'Part 1');
  assert.ok(ch.every(c => c.text.endsWith('.')));
  assert.deepEqual(splitChapters('Just a short note.'), [{ title: 'Whole text', text: 'Just a short note.' }]);
});

test('skips the Project Gutenberg licence and finds title and author', () => {
  const g = gutenberg('Title: Emma\nAuthor: Jane Austen\n\n*** START OF THE PROJECT GUTENBERG EBOOK EMMA ***\nThe story.\n*** END OF THE PROJECT GUTENBERG EBOOK EMMA ***\nLicence text');
  assert.equal(g.title, 'Emma'); assert.equal(g.author, 'Jane Austen'); assert.equal(g.text.trim(), 'The story.');
});

test('PDF lines become paragraphs', () => {
  const line = (str, y, x = 50, h = 10) => ({ str, x, y, w: str.length * 5, h });
  const page = (n, lines) => ({ items: [line('RUNNING HEADER', 780, 50, 8), ...lines, line(String(n), 20, 300, 8)] });
  const { text } = pdfText([
    page(1, [line('The first line of a para-', 700), line('graph goes on here and ends.', 688), line('Second paragraph, cut by the', 660)]),
    page(2, [line('page break, ends here.', 700)]),
    page(3, [line('Third page.', 700)])
  ]);
  assert.equal(text, 'The first line of a paragraph goes on here and ends.\n\nSecond paragraph, cut by the page break, ends here.\n\nThird page.');
});

test('opens a real PDF, with its bookmarks as chapters', async () => {
  const file = new File([readFileSync(new URL('./fixtures/tiny.pdf', import.meta.url))], 'tiny.pdf', { type: 'application/pdf' });
  const book = await readBook(file);
  assert.equal(book.title, 'A Tiny Test Book');
  assert.equal(book.author, 'Test Author');
  assert.deepEqual(book.chapters.map(c => c.title), ['Chapter One', 'Chapter Two']);
  assert.equal(book.chapters[0].text, 'Chapter One\n\nThe first paragraph starts here and runs across two lines of the page.\n\nA second paragraph with a broken word, which goes on to the next page without a break.\n\nThe end of chapter one.');
  assert.ok(!book.chapters[1].text.includes('TINY TEST BOOK')); // running header removed
});

test('unzips stored and compressed files (EPUB books are zip files)', async () => {
  const files = [['mimetype', 'application/epub+zip', 0], ['OEBPS/a.xhtml', '<p>Hello there, hello there.</p>'.repeat(20), 8]];
  const local = [], central = []; let off = 0;
  for (const [name, body, method] of files) {
    const n = Buffer.from(name), raw = Buffer.from(body), data = method ? deflateRawSync(raw) : raw;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(method, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(method, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    local.push(h, n, data); central.push(c, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const zip = unzip(new Uint8Array(Buffer.concat([...local, cd, end])));
  assert.deepEqual([...zip.keys()], ['mimetype', 'OEBPS/a.xhtml']);
  assert.equal(new TextDecoder().decode(await zip.get('mimetype')()), 'application/epub+zip');
  assert.equal(new TextDecoder().decode(await zip.get('OEBPS/a.xhtml')()), files[1][1]);
});
