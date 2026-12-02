'use strict';
/* Outline side bar: the headings of the document, left of both panes, off by default. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

const box = function (page, sel) {
  return page.evaluate(function (s) {
    const r = document.querySelector(s).getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, w: r.width, h: r.height };
  }, sel);
};
const turnOn = async function (page) {
  await page.click('#mbViewBtn');
  await page.click('#outlineBtn');
};
const items = function (page) {
  return page.evaluate(function () {
    return Array.from(document.querySelectorAll('#outlineList .ol-item')).map(function (b) {
      return { t: b.textContent, depth: b.dataset.depth, line: b.dataset.line, pad: parseInt(b.style.paddingLeft, 10) };
    });
  });
};
const long = function () {
  let s = '# Title\n\n';
  for (let i = 1; i <= 12; i++) { s += '## Section ' + i + '\n\n' + (H.LOREM + '\n\n').repeat(2) + '### Part ' + i + '.1 **bold**\n\n' + H.LOREM + '\n\n'; }
  return s;
};

test('o1. the outline is off by default, the View menu turns it on at 220px on the left of both panes', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, '# One\n\n## Two\n\n### Three\n');
  assert.equal(await page.isVisible('#outline'), false);
  await page.click('#mbViewBtn');
  assert.equal(await page.getAttribute('#outlineBtn', 'aria-checked'), 'false');
  await page.click('#outlineBtn');
  assert.equal(await page.isVisible('#outline'), true);
  const o = await box(page, '#outline'), e = await box(page, '#editorPane');
  assert.equal(Math.round(o.w), 220);
  assert.ok(o.r <= e.l + 1, 'the outline sits left of the editor');
  await page.click('#mbViewBtn');
  assert.equal(await page.getAttribute('#outlineBtn', 'aria-checked'), 'true');
  await page.click('#outlineBtn');
  assert.equal(await page.isVisible('#outline'), false);
});

test('o2. it lists the headings, indented by level, with plain text; it follows edits and shows an empty note', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, '# One\n\n## Two **bold** and [a link](http://x)\n\n### Three\n\n```\n# not a heading\n```\n');
  await turnOn(page);
  let it = await items(page);
  assert.deepEqual(it.map(function (x) { return x.t; }), ['One', 'Two bold and a link', 'Three']);
  assert.deepEqual(it.map(function (x) { return x.line; }), ['1', '3', '5']);
  assert.ok(it[0].pad < it[1].pad && it[1].pad < it[2].pad, 'deeper headings are indented');
  await H.setDoc(page, '# One\n\n## Two\n\n## Added\n');
  await page.waitForFunction(function () { return document.querySelectorAll('#outlineList .ol-item').length === 3; });
  await H.setDoc(page, 'just text\n');
  await page.waitForFunction(function () { return !!document.querySelector('#outlineList .ol-empty'); });
  assert.equal(await page.textContent('#outlineList .ol-empty'), 'No headings yet');
});

test('o3. a click puts the caret on the heading and shows it in the editor and the preview', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, long());
  await turnOn(page);
  const it = await items(page);
  const target = it.filter(function (x) { return x.t === 'Section 6'; })[0];
  await page.click('#outlineList .ol-item[data-line="' + target.line + '"]');
  const where = await page.evaluate(function () {
    const e = document.getElementById('editor');
    const before = e.value.slice(0, e.selectionStart);
    return { line: before.split('\n').length, activeId: document.activeElement.id, top: e.scrollTop };
  });
  assert.equal(String(where.line), target.line);
  assert.equal(where.activeId, 'editor');
  assert.ok(where.top > 0, 'the editor scrolled');
  await page.waitForFunction(function () {
    const hs = Array.from(document.querySelectorAll('#pages h2')).filter(function (h) { return h.textContent === 'Section 6'; });
    if (!hs.length) { return false; }
    const r = hs[0].getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect();
    return r.top >= v.top - 2 && r.bottom <= v.bottom;
  }, null, { timeout: 2000 }).catch(function () { return null; });
  const pv = await page.evaluate(function () {
    const hs = Array.from(document.querySelectorAll('#pages h2')).filter(function (h) { return h.textContent === 'Section 6'; });
    const r = hs[0].getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect();
    return { ok: r.top >= v.top - 2 && r.bottom <= v.bottom, top: Math.round(r.top - v.top), vh: Math.round(v.height), st: document.getElementById('viewport').scrollTop, est: document.getElementById('editor').scrollTop };
  });
  assert.equal(pv.ok, true, 'the heading is in view in the preview (linked scrolling) ' + JSON.stringify(pv));
});

test('o4. with linked scrolling off, or the preview alone, a click still moves the preview', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, long());
  await turnOn(page);
  await page.click('#syncBtn');
  const inView = function () {
    return page.evaluate(function () {
      const hs = Array.from(document.querySelectorAll('#pages h2')).filter(function (h) { return h.textContent === 'Section 10'; });
      const r = hs[0].getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect();
      return r.top >= v.top - 2 && r.bottom <= v.bottom;
    });
  };
  await page.click('#outlineList .ol-item:has-text("Section 10")');
  assert.equal(await inView(), true, 'sync off');
  await page.click('#syncBtn');
  await page.click('#mbViewBtn');
  await page.click('#layout-p');
  await page.click('#outlineList .ol-item:has-text("Section 3")');
  const sec3 = await page.evaluate(function () {
    const hs = Array.from(document.querySelectorAll('#pages h2')).filter(function (h) { return h.textContent === 'Section 3'; });
    const r = hs[0].getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect();
    return r.top >= v.top - 2 && r.bottom <= v.bottom;
  });
  assert.equal(sec3, true, 'preview only');
});

test('o5. the choice is remembered in this browser, never saved in the .md, and pagination and the PDF are unchanged', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, long());
  const pages0 = await H.previewPageCount(page);
  const pdf0 = await H.pdfPageCount(page);
  await turnOn(page);
  assert.equal(await H.previewPageCount(page), pages0);
  assert.equal(await H.pdfPageCount(page), pdf0);
  assert.equal(await page.evaluate(function () { return localStorage.getItem('mdpdf.outline'); }), '1');
  assert.equal(await page.evaluate(function () { return document.getElementById('editor').value.indexOf('outline'); }), -1);
  await page.reload();
  await H.waitBooted(page);
  assert.equal(await page.isVisible('#outline'), true, 'still on after a reload');
});

test('o6. swapping the panes leaves the outline on the far left', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, '# One\n');
  await turnOn(page);
  await page.click('#mbViewBtn');
  await page.click('#swapBtn');
  const o = await box(page, '#outline'), e = await box(page, '#editorPane'), p = await box(page, '#previewPane');
  assert.ok(o.r <= Math.min(e.l, p.l) + 1);
});
