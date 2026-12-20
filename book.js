// NARRATOR PRO books: turns a PDF, EPUB, TXT or Markdown file into a title and chapters of plain text.
// Everything happens here in the browser; the file is never uploaded.
// The pure parts (chapters, PDF lines to paragraphs, unzipping) are tested by tests/book.test.js.

export const MAX_BOOK = 300 * 1024 * 1024;     // file size
export const MAX_TEXT = 6 * 1024 * 1024;       // text taken from it: about a million words
const CH_MIN = 60;                             // words: a shorter "chapter" (a contents list, a title page) joins the next one
const CH_MAX = 9000;                           // words: a longer chapter is split into parts, about an hour each
const PART = 3500;                             // words in each part of a book that has no chapters
const words = s => (s.match(/\S+/g) || []).length;

// ---------- plain text and Markdown ----------
export function decode(bytes) {
  let text = new TextDecoder('utf-8').decode(bytes);
  if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(bytes); // older Windows files
  return text.replace(/^\uFEFF/, '');
}

// Project Gutenberg books (the largest free library) start and end with a licence notice: skip it,
// and take the title and author from its header.
export function gutenberg(text) {
  const head = text.slice(0, 6000), info = {};
  const t = head.match(/^\s*Title:\s*(.+)$/m), a = head.match(/^\s*Author:\s*(.+)$/m);
  if (t) info.title = t[1].trim(); if (a) info.author = a[1].trim();
  const s = text.match(/^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG.*$/im), e = text.match(/^\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG.*$/im);
  if (s) text = text.slice(s.index + s[0].length, e && e.index > s.index ? e.index : undefined);
  return { text, ...info };
}

// A chapter heading on a line of its own. "Part", "Book", "Act"... need a number after them, so a
// one-line paragraph like "Part of me wanted to stay." isn't taken for a heading.
const NUM = '(?:\\d{1,4}|[IVXLC]{1,7}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|the\\s+\\w+)';
const HEAD = new RegExp(`^[ \\t]*(?:#{1,2}[ \\t]+\\S[^\\n]{0,80}|chapter\\b[^\\n]{0,70}|(?:part|book|volume|act|letter)[ \\t]+${NUM}\\b[^\\n]{0,60}|(?:prologue|epilogue|preface|introduction|foreword|afterword|interlude|appendix)\\b[^\\n.!?]{0,60}|[IVXLC]{1,7}\\.?|\\d{1,3}\\.?)[ \\t]*$`, 'gim');
const NUMBER_ONLY = /^[ \t]*(?:[IVXLC]{1,7}\.?|\d{1,3}\.?)[ \t]*$/i;

// Splits a text into chapters: [{ title, text }]. Headings must stand alone (a blank line or the start
// of the text before them). Bare numbers ("IV", "12") only count when there are several in order.
export function splitChapters(text, fallback = 'Part') {
  text = text.replace(/\r\n?/g, '\n');
  let heads = [...text.matchAll(HEAD)].filter(m => {
    const before = text.slice(Math.max(0, m.index - 2), m.index);
    return m.index === 0 || before === '\n\n' || /\n[ \t]*\n$/.test(text.slice(Math.max(0, m.index - 20), m.index));
  });
  const numbers = heads.filter(m => NUMBER_ONLY.test(m[0]));
  if (numbers.length < 3) heads = heads.filter(m => !NUMBER_ONLY.test(m[0]));
  let chapters = [];
  if (heads.length >= 2) {
    if (words(text.slice(0, heads[0].index)) >= CH_MIN) chapters.push({ title: 'Opening', text: text.slice(0, heads[0].index) });
    heads.forEach((m, i) => {
      // a few words before the first heading (a title line) belong to the first chapter
      const start = i === 0 && !chapters.length ? 0 : m.index, end = i + 1 < heads.length ? heads[i + 1].index : text.length;
      chapters.push({ title: m[0].replace(/^[ \t#]+/, '').trim(), text: text.slice(start, end) });
    });
    // A contents list makes many tiny "chapters": join each into the next.
    const kept = [];
    for (let i = 0; i < chapters.length; i++) {
      const c = chapters[i];
      if (words(c.text) - words(c.title) < CH_MIN && i < chapters.length - 1) { chapters[i + 1].text = c.text + chapters[i + 1].text; continue; }
      kept.push(c);
    }
    chapters = kept;
  }
  if (chapters.length < 2) chapters = bySize(text, PART, fallback);
  return chapters.flatMap(c => words(c.text) > CH_MAX ? bySize(c.text, CH_MAX * 0.6, c.title) : [c])
    .map(c => ({ title: c.title, text: c.text.trim() })).filter(c => c.text);
}

// Cuts text into parts of about n words, at paragraph breaks.
function bySize(text, n, title) {
  const paras = text.split(/(\n[ \t]*\n)/), out = [];
  let cur = '', w = 0;
  for (const p of paras) {
    cur += p; w += words(p);
    if (w >= n) { out.push(cur); cur = ''; w = 0; }
  }
  if (cur.trim()) { if (out.length && words(cur) < n / 4) out[out.length - 1] += cur; else out.push(cur); }
  if (out.length <= 1) return [{ title: title === 'Part' ? 'Whole text' : title, text }];
  return out.map((t, i) => ({ title: `${title} ${title === 'Part' ? i + 1 : `(${i + 1} of ${out.length})`}`, text: t }));
}

// ---------- PDF ----------
// pages: [{ items: [{ str, x, y, w, h }] }], with y measured up from the bottom of the page (as in PDF).
// Rebuilds the lines and paragraphs, joins words broken by a hyphen at the end of a line, and drops
// page numbers and the running header or footer repeated on most pages.
export function pdfText(pages) {
  const lined = pages.map(p => toLines(p.items));
  // Headers and footers: short lines (no bigger than the body text) at the top or bottom of a page that
  // repeat, numbers aside, on many pages or on the pages next to it. Chapter headings are bigger, so they stay.
  const norm = s => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
  const edges = lined.map(ls => {
    const size = median(ls.map(l => l.h));
    return new Set([...ls.slice(0, 2), ...ls.slice(-2)].filter(l => l.text.length <= 70 && l.h <= size * 1.05).map(l => norm(l.text)));
  });
  const seen = new Map();
  for (const e of edges) for (const k of e) seen.set(k, (seen.get(k) || 0) + 1);
  const repeats = (k, i) => (seen.get(k) || 0) >= 3 && (seen.get(k) >= lined.length * 0.3 || edges[i - 1]?.has(k) || edges[i + 1]?.has(k));
  const pageNum = /^\s*(?:page\s+)?(?:\d{1,4}|[ivxlc]{1,7})(?:\s*(?:of|\/)\s*\d{1,4})?\s*$/i;
  let out = '', pageStarts = [];
  lined.forEach((ls, n) => {
    const body = ls.filter((l, i) => !((i < 2 || i >= ls.length - 2) && (pageNum.test(l.text) || (edges[n].has(norm(l.text)) && repeats(norm(l.text), n)))));
    pageStarts.push(out.length);
    const paras = toParagraphs(body);
    paras.forEach((p, i) => {
      // A paragraph cut by the page break continues on the next page.
      const join = i === 0 && out && !/[.!?…:"”’)\]]\s*$/.test(out) && /^[a-z(“"‘]/.test(p);
      if (!join) out += (out ? '\n\n' : '') + p;
      else if (/[A-Za-z]-$/.test(out) && /^[a-z]/.test(p)) out = out.slice(0, -1) + p; // a word broken across pages
      else out += ' ' + p;
    });
  });
  return { text: out, pageStarts };
}

function toLines(items) {
  const parts = items.filter(it => it.str && it.str.trim() || it.str === ' ').map(it => ({ ...it, h: it.h || 10 }));
  parts.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of parts) {
    const l = lines[lines.length - 1];
    if (l && Math.abs(l.y - it.y) < Math.max(l.h, it.h) * 0.5) l.items.push(it), l.h = Math.max(l.h, it.h);
    else lines.push({ y: it.y, h: it.h, items: [it] });
  }
  return lines.map(l => {
    l.items.sort((a, b) => a.x - b.x);
    let text = '', right = -Infinity;
    for (const it of l.items) {
      if (text && it.x - right > it.h * 0.2 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
      text += it.str; right = it.x + it.w;
    }
    return { text: text.replace(/\s+/g, ' ').trim(), x: l.items[0].x, right, y: l.y, h: l.h };
  }).filter(l => l.text);
}

const median = (a, at = 0.5) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * at)]; };
function toParagraphs(lines) {
  if (!lines.length) return [];
  const gaps = lines.slice(1).map((l, i) => lines[i].y - l.y).filter(g => g > 0);
  const left = median(lines.map(l => l.x)), right = Math.max(...lines.map(l => l.right)), size = median(lines.map(l => l.h));
  // the usual space between lines (paragraph gaps are wider); with only a few lines, about 1.2 times the text size
  const gap = gaps.length >= 3 ? median(gaps, 0.2) : Math.min(median(gaps, 0) || Infinity, size * 1.3);
  const paras = []; let cur = null;
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    const breaks = !prev
      || prev.y - l.y > gap * 1.45                                   // a wider gap between lines
      || Math.abs(l.h - prev.h) > size * 0.18                         // a heading (bigger or smaller text)
      || (l.x - left > size * 1.2 && l.x - prev.x > size * 0.8)       // an indented first line
      || (/[.!?…:"”’]$/.test(prev.text) && prev.right < right - size * 4); // the last, shorter line of a paragraph
    if (breaks) { cur = { text: l.text }; paras.push(cur); }
    else if (/[A-Za-z]-$/.test(cur.text) && /^[a-z]/.test(l.text)) cur.text = cur.text.slice(0, -1) + l.text; // hyphen- ated
    else cur.text += ' ' + l.text;
  });
  return paras.map(p => p.text);
}

async function readPdf(bytes, onProgress) {
  const pdfjs = await import('./lib/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./lib/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true }), doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n), tc = await page.getTextContent();
    pages.push({ items: tc.items.map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]) })) });
    page.cleanup();
    onProgress?.(n / doc.numPages);
  }
  const { text, pageStarts } = pdfText(pages);
  let info = {}; try { info = (await doc.getMetadata()).info || {}; } catch (e) {}
  // Chapters from the PDF's own bookmarks, when it has at least two at the top level.
  let chapters = null;
  try {
    const outline = (await doc.getOutline()) || [], marks = [];
    for (const o of outline) {
      const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest;
      if (dest?.[0]) marks.push({ title: o.title.trim(), page: await doc.getPageIndex(dest[0]) });
    }
    marks.sort((a, b) => a.page - b.page);
    if (marks.length >= 2) {
      chapters = marks.map((m, i) => ({ title: m.title, text: text.slice(pageStarts[m.page] ?? text.length, i + 1 < marks.length ? pageStarts[marks[i + 1].page] ?? text.length : text.length) }))
        .filter(c => c.text.trim());
      if (marks[0].page > 0 && words(text.slice(0, pageStarts[marks[0].page])) >= CH_MIN) chapters.unshift({ title: 'Opening', text: text.slice(0, pageStarts[marks[0].page]) });
      chapters = chapters.flatMap(c => words(c.text) > CH_MAX ? splitChapters(c.text, c.title) : [{ title: c.title, text: c.text.trim() }]);
    }
  } catch (e) { chapters = null; }
  await task.destroy();
  return { text, title: info.Title, author: info.Author, chapters };
}

// ---------- EPUB (a zip of web pages) ----------
// Reads a zip file's list of files. Returns Map(name -> async () => Uint8Array).
export function unzip(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = new Map();
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (d.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip file');
  let p = d.getUint32(end + 16, true);
  const count = d.getUint16(end + 10, true), names = new TextDecoder();
  for (let k = 0; k < count && d.getUint32(p, true) === 0x02014b50; k++) {
    const method = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true);
    const nl = d.getUint16(p + 28, true), el = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true), at = d.getUint32(p + 42, true);
    const name = names.decode(bytes.subarray(p + 46, p + 46 + nl));
    files.set(name, async () => {
      const start = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true), raw = bytes.subarray(start, start + size);
      if (method === 0) return raw;
      if (method !== 8) throw new Error('unsupported zip compression');
      return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    });
    p += 46 + nl + el + cl;
  }
  return files;
}

const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'TR', 'SECTION', 'ARTICLE', 'PRE', 'DT', 'DD', 'FIGCAPTION', 'HR', 'TABLE', 'UL', 'OL', 'HEADER', 'FOOTER', 'ASIDE']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'SVG', 'MATH', 'NAV', 'RT', 'RP', 'SUP']);
// The readable text of a web page: one paragraph per block (headings included), separated by blank lines.
function pageText(doc) {
  let out = '', line = '';
  const flush = () => { const t = line.replace(/\s+/g, ' ').trim(); if (t) out += (out ? '\n\n' : '') + t; line = ''; };
  const walk = n => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) line += c.nodeValue;
      else if (c.nodeType === 1) {
        const tag = c.localName.toUpperCase();
        if (SKIP.has(tag)) continue;
        if (tag === 'BR') { line += ' '; continue; }
        if (tag === 'IMG') { const alt = c.getAttribute('alt'); if (alt && alt.length > 3) line += ' ' + alt + ' '; continue; }
        if (BLOCK.has(tag)) { flush(); walk(c); flush(); } else walk(c);
      }
    }
  };
  walk(doc.body || doc.documentElement);
  flush();
  return out;
}

async function readEpub(bytes, onProgress) {
  const zip = unzip(bytes), xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const get = async name => { const f = zip.get(name) || zip.get(decodeURIComponent(name)); if (!f) throw new Error('missing ' + name); return new TextDecoder().decode(await f()); };
  const rel = (base, href) => { const parts = (base.replace(/[^/]*$/, '') + href.split('#')[0]).split('/'), out = []; for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); } return out.join('/'); };
  const opfPath = xml(await get('META-INF/container.xml')).querySelector('rootfile')?.getAttribute('full-path');
  if (!opfPath) throw new Error('not an EPUB book');
  const opf = xml(await get(opfPath)), meta = tag => opf.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim();
  const items = new Map([...opf.getElementsByTagNameNS('*', 'item')].map(i => [i.getAttribute('id'), { href: rel(opfPath, i.getAttribute('href')), type: i.getAttribute('media-type'), props: i.getAttribute('properties') || '' }]));
  const spine = [...opf.getElementsByTagNameNS('*', 'itemref')].map(r => items.get(r.getAttribute('idref'))).filter(i => i && /html/.test(i.type));
  // Chapter names from the book's table of contents (EPUB 3 nav page, or EPUB 2 toc.ncx).
  const toc = new Map();
  try {
    const nav = [...items.values()].find(i => /\bnav\b/.test(i.props));
    if (nav) {
      const d = new DOMParser().parseFromString(await get(nav.href), 'application/xhtml+xml');
      const list = [...d.getElementsByTagName('nav')].find(n => /toc/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || 'toc')) || d;
      for (const a of list.getElementsByTagName('a')) { const h = rel(nav.href, a.getAttribute('href') || ''); if (!toc.has(h) && a.textContent.trim()) toc.set(h, a.textContent.replace(/\s+/g, ' ').trim()); }
    } else {
      const ncx = [...items.values()].find(i => /ncx/.test(i.type));
      if (ncx) for (const p of xml(await get(ncx.href)).getElementsByTagNameNS('*', 'navPoint')) {
        const h = rel(ncx.href, p.getElementsByTagNameNS('*', 'content')[0]?.getAttribute('src') || ''), t = p.getElementsByTagNameNS('*', 'text')[0]?.textContent.trim();
        if (t && !toc.has(h)) toc.set(h, t);
      }
    }
  } catch (e) {}
  const chapters = []; let n = 0;
  for (const it of spine) {
    let d; const src = await get(it.href);
    d = new DOMParser().parseFromString(src, 'application/xhtml+xml');
    if (d.getElementsByTagName('parsererror').length) d = new DOMParser().parseFromString(src, 'text/html');
    const text = pageText(d);
    onProgress?.(++n / spine.length);
    if (!text.trim()) continue;
    const named = toc.get(it.href), head = d.querySelector?.('h1,h2,h3')?.textContent.replace(/\s+/g, ' ').trim();
    // A file that isn't in the contents continues the chapter before it (books are often split into several files).
    if (!named && chapters.length && toc.size) { chapters[chapters.length - 1].text += '\n\n' + text; continue; }
    chapters.push({ title: named || head || `Section ${chapters.length + 1}`, text });
  }
  const merged = [];
  for (const c of chapters) { if (words(c.text) < CH_MIN && merged.length) merged[merged.length - 1].text += '\n\n' + c.text; else merged.push(c); }
  return { title: meta('title'), author: meta('creator'), chapters: merged.flatMap(c => words(c.text) > CH_MAX ? splitChapters(c.text, c.title) : [c]) };
}

// ---------- open any supported file ----------
export const KINDS = /\.(pdf|epub|txt|text|md|markdown)$/i;
const pretty = name => { const s = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };

// Returns { title, author, chapters: [{ title, text }], words } or throws an Error with a friendly message.
export async function readBook(file, onProgress) {
  const kind = (file.name.match(KINDS) || [])[1]?.toLowerCase() || (/pdf/.test(file.type) ? 'pdf' : /epub/.test(file.type) ? 'epub' : /^text\//.test(file.type) ? 'txt' : '');
  if (!kind) throw new Error(`“${file.name}” isn't a book file NARRATOR PRO can open. Try a PDF, EPUB, TXT or Markdown (.md) file.`);
  if (file.size > MAX_BOOK) throw new Error(`“${file.name}” is too big (the limit is 300 MB).`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let book;
  if (kind === 'pdf') {
    let r; try { r = await readPdf(bytes, onProgress); } catch (e) { throw new Error(/password/i.test(e?.name + e?.message) ? `“${file.name}” is locked with a password, so it can't be opened.` : `“${file.name}” couldn't be opened as a PDF.`); }
    if (words(r.text) < 20) throw new Error(`“${file.name}” has no text to read. It's probably scanned pages (pictures of text), which NARRATOR PRO can't read yet.`);
    book = { title: r.title, author: r.author, chapters: r.chapters || splitChapters(r.text) };
  } else if (kind === 'epub') {
    try { book = await readEpub(bytes, onProgress); } catch (e) { throw new Error(`“${file.name}” couldn't be opened as an EPUB book. (Books with copy protection, DRM, can't be opened.)`); }
  } else {
    let text = decode(bytes);
    if (text.includes('\u0000')) throw new Error(`“${file.name}” doesn't look like a text file.`);
    const g = gutenberg(text);
    book = { title: g.title, author: g.author, chapters: splitChapters(g.text) };
    onProgress?.(1);
  }
  const chapters = book.chapters.map(c => ({ title: c.title.slice(0, 120), text: c.text })).filter(c => c.text.trim());
  const total = chapters.reduce((a, c) => a + c.text.length, 0);
  if (!total) throw new Error(`“${file.name}” has no text to read.`);
  if (total > MAX_TEXT) throw new Error(`“${file.name}” has more text than NARRATOR PRO can hold (about a million words).`);
  const title = (book.title && !/^(untitled|microsoft word|document\d*)\b/i.test(book.title) ? book.title : pretty(file.name)).slice(0, 140);
  return { title, author: (book.author || '').slice(0, 100), chapters, words: chapters.reduce((a, c) => a + words(c.text), 0) };
}
