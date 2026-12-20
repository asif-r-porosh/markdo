'use strict';
/* Export > HTML (BACKLOG_035): one self-contained file, style and fonts inside,
   no script, no network, and it reads like the preview. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

async function setStyle(page, v) {
  await page.evaluate(function (val) {
    const sel = document.getElementById('docStyle');
    sel.value = val;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
  await page.waitForTimeout(400);
}

/* press Export > HTML, return { name, text, file } (file = a copy with a .html name on disk) */
async function exportHtml(page) {
  await page.click('#mbExportBtn');
  const dl = await H.pressAndDownload(page, function () { return page.click('#htmlBtn'); });
  const tmp = path.join(os.tmpdir(), 'markdo-html-' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.html');
  fs.copyFileSync(await dl.path(), tmp);
  return { name: dl.suggestedFilename(), text: fs.readFileSync(tmp, 'utf8'), file: tmp };
}

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const DOC = [
  '# Report Q1 Results', '', 'Intro with `code`, a [link](#details) and **bold** and *italic*.', '',
  '## Details', '', '| a | b |', '|---|---|', '| 1 | 2 |', '',
  '```js', 'const x = 1;', '```', '',
  '> a quote', '',
  '![chart](' + PNG + ')', '', '![web](https://example.com/x.png)', '',
  '<!--pagebreak-->', '', '## Details', '', '- [x] done', '- [ ] open', ''
].join('\n');

test('h1. Export > HTML saves one file named after the title, with no script, link or web address', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  const r = await exportHtml(page);
  assert.equal(r.name, 'Report Q1 Results.html');
  assert.match(r.text, /^<!DOCTYPE html>/);
  assert.doesNotMatch(r.text, /<script/i);
  assert.doesNotMatch(r.text, /<link\b/i);
  assert.doesNotMatch(r.text, /\b(src|href)=["']https?:/i);
  assert.doesNotMatch(r.text, /url\((?!data:)/i);
  assert.match(r.text, /Content-Security-Policy/);
  assert.match(r.text, /<title>Report Q1 Results<\/title>/);
  assert.equal(await page.evaluate(function () { return document.getElementById('htmlBtn').disabled; }), false);
});

test('h2. the file opens from disk with no network request and its fonts are inside', async function () {
  const { page, ctx } = await H.openApp(env);
  await H.setDoc(page, DOC);
  const r = await exportHtml(page);
  const p = await ctx.newPage();
  const reqs = [];
  p.on('request', function (q) { reqs.push(q.url()); });
  await p.goto('file://' + r.file);
  await p.evaluate(function () { return document.fonts.ready; });
  const info = await p.evaluate(function () {
    const loaded = [];
    document.fonts.forEach(function (f) { if (f.status === 'loaded') { loaded.push(f.family.replace(/"/g, '')); } });
    return { loaded: loaded, scripts: document.scripts.length, h1: getComputedStyle(document.querySelector('h1')).fontFamily };
  });
  assert.deepEqual(reqs.filter(function (u) { return !u.startsWith('file:') && !u.startsWith('data:'); }), []);
  assert.equal(info.scripts, 0);
  ['Inter', 'Source Serif 4', 'JetBrains Mono'].forEach(function (f) {
    assert.ok(info.loaded.indexOf(f) >= 0, f + ' is embedded and loaded: ' + info.loaded.join(', '));
  });
  assert.match(info.h1, /Source Serif 4/);
});

test('h3. only the chosen style is inside: its colours, no light/dark switch', async function () {
  const { page, ctx } = await H.openApp(env);
  await H.setDoc(page, DOC);
  await setStyle(page, 'catppuccin-mocha');
  const r = await exportHtml(page);
  assert.match(r.text, /--paper:#1e1e2e/i);
  assert.doesNotMatch(r.text, /prefers-color-scheme/);
  assert.doesNotMatch(r.text, /data-docstyle/);
  const p = await ctx.newPage();
  await p.goto('file://' + r.file);
  const c = await p.evaluate(function () {
    return { bg: getComputedStyle(document.body).backgroundColor, fg: getComputedStyle(document.body).color };
  });
  assert.equal(c.bg, 'rgb(30, 30, 46)');
  assert.equal(c.fg, 'rgb(205, 214, 244)');
});

test('h4. content: anchors, table box, data image kept, web image named, page break marker, no comments', async function () {
  const { page, ctx } = await H.openApp(env);
  await H.setDoc(page, DOC);
  const r = await exportHtml(page);
  const p = await ctx.newPage();
  await p.goto('file://' + r.file);
  const d = await p.evaluate(function () {
    return {
      ids: Array.prototype.map.call(document.querySelectorAll('h1,h2'), function (h) { return h.id; }),
      tbl: !!document.querySelector('.tbl > table'),
      imgs: document.querySelectorAll('img').length,
      noimg: Array.prototype.map.call(document.querySelectorAll('.noimg'), function (n) { return n.textContent; }),
      pgbrk: document.querySelectorAll('.pgbrk').length,
      boxes: document.querySelectorAll('input[type=checkbox]').length
    };
  });
  assert.deepEqual(d.ids, ['report-q1-results', 'details', 'details-1']);
  assert.equal(d.tbl, true);
  assert.equal(d.imgs, 1);
  assert.deepEqual(d.noimg, ['[image: web]']);
  assert.equal(d.pgbrk, 1);
  assert.equal(d.boxes, 2);
  assert.doesNotMatch(r.text, /<!--/);
  /* the internal link lands on the heading */
  await p.click('a[href="#details"]');
  assert.equal(new URL(p.url()).hash, '#details');
});

test('h5. it reads like the preview: same colours and fonts for text, headings, links, code, tables', async function () {
  const { page, ctx } = await H.openApp(env);
  await H.setDoc(page, DOC);
  await setStyle(page, 'flexoki');
  const probe = function () {
    const scope = document.querySelector('.page-content') ? '.page-content ' : '';
    const q = function (s) { return document.querySelector(scope + s); };
    const cs = function (e, k) { return getComputedStyle(e)[k]; };
    return {
      text: cs(q('p'), 'color'), font: cs(q('p'), 'fontFamily'), size: cs(q('p'), 'fontSize'),
      h1c: cs(q('h1'), 'color'), h1f: cs(q('h1'), 'fontFamily'), h1s: cs(q('h1'), 'fontSize'),
      link: cs(q('a'), 'color'), code: cs(q('p code'), 'backgroundColor'), codeFont: cs(q('p code'), 'fontFamily'),
      codeSize: cs(q('p code'), 'fontSize'),
      pre: cs(q('pre'), 'backgroundColor'), th: cs(q('th'), 'backgroundColor'), td: cs(q('td'), 'borderTopColor'),
      quote: cs(q('blockquote'), 'borderLeftColor')
    };
  };
  const inPreview = await page.evaluate(probe);
  const r = await exportHtml(page);
  const p = await ctx.newPage();
  await p.goto('file://' + r.file);
  await p.evaluate(function () { return document.fonts.ready; });
  const inFile = await p.evaluate(probe);
  assert.deepEqual(inFile, inPreview);
});

test('h6. Bangla text brings the Bangla font, plain English text does not', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, '# Hello\n\nplain english only\n');
  const en = await exportHtml(page);
  assert.doesNotMatch(en.text, /font-family:"Noto Sans Bengali"/);
  await page.evaluate(function () {
    const s = document.getElementById('bodyFont'); s.value = 'notobengali';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await H.setDoc(page, '# Hello\n\nএটি একটি বাংলা বাক্য\n');
  await page.waitForTimeout(500);
  const bn = await exportHtml(page);
  assert.match(bn.text, /font-family:"Noto Sans Bengali"/);
  assert.ok(bn.text.length > en.text.length);
});

test('h7. printing the file uses the chosen page size and margins and keeps page breaks', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  const r = await exportHtml(page);
  assert.match(r.text, /@page\{size:210mm 297mm;margin:20mm\}/);
  assert.match(r.text, /\.pgbrk\{break-after:page\}/);
});
