// Checks that every script in the site has no syntax errors, including the scripts written
// inside index.html and studio.html. One typo there stops the whole page from working.
// It only checks syntax (node --check); it does not run anything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');

function check(code, name, module) {
  const dir = mkdtempSync(join(tmpdir(), 'np-check-'));
  const file = join(dir, name.replace(/\W+/g, '-') + (module ? '.mjs' : '.cjs'));
  try {
    writeFileSync(file, code);
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (e) {
    assert.fail(`${name} has a syntax error:\n${String(e.stderr || e.message).replace(file, name)}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

for (const page of ['index.html', 'studio.html', 'voice.html']) {
  test(`scripts inside ${page}`, () => {
    const html = read(page);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m => !/\bsrc=/.test(m[1]));
    assert.ok(scripts.length > 0, `no scripts found in ${page}`);
    scripts.forEach((m, i) => {
      // Blank lines in front keep the line numbers in error messages the same as in the page.
      const line = html.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1;
      check('\n'.repeat(line) + m[2], `${page} (script ${i + 1})`, /type=["']?module/.test(m[1]));
    });
  });
}

for (const [file, module] of [['w.js', true], ['text.js', true], ['cast.js', true], ['clone.js', true], ['book.js', true], ['ui.js', true], ['align.js', true], ['listen.js', true], ['capture.js', false], ['sw.js', false]]) {
  test(`${file}`, () => check(read(file), file, module));
}
