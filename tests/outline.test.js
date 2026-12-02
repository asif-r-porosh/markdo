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

const drag = async function (page, toX) {
  const g = await box(page, '#outlineGrip');
  const y = g.t + 60;
  const x0 = g.l + g.w / 2;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  await page.mouse.move((x0 + toX) / 2, y);
  await page.mouse.move(toX, y);
  await page.mouse.up();
};

test('o7. the bar is resized by dragging its right edge, within limits, and the choice is remembered', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, '# One\n\n## Two\n');
  await turnOn(page);
  assert.equal(Math.round((await box(page, '#outline')).w), 220);
  const o0 = await box(page, '#outline');
  await drag(page, o0.l + 320);
  assert.ok(Math.abs((await box(page, '#outline')).w - 320) <= 3, 'wider after a drag to the right');
  assert.equal(await page.evaluate(function () { return localStorage.getItem('mdpdf.outlinew'); }), String(Math.round((await box(page, '#outline')).w)));
  await drag(page, o0.l + 20);
  assert.equal(Math.round((await box(page, '#outline')).w), 140, 'never narrower than 140px');
  await drag(page, (await page.evaluate(function () { return window.innerWidth; })) - 10);
  const w = await page.evaluate(function () { return window.innerWidth; });
  assert.ok((await box(page, '#outline')).w <= w / 2 + 1, 'never wider than half the window');
  await drag(page, o0.l + 300);
  await page.reload();
  await H.waitBooted(page);
  assert.ok(Math.abs((await box(page, '#outline')).w - 300) <= 3, 'the width is back after a reload');
});

test('o8. double-click on the edge resets the width; the arrow keys on the handle resize too', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, '# One\n');
  await turnOn(page);
  const o0 = await box(page, '#outline');
  await drag(page, o0.l + 300);
  await page.dblclick('#outlineGrip');
  assert.equal(Math.round((await box(page, '#outline')).w), 220);
  assert.equal(await page.evaluate(function () { return localStorage.getItem('mdpdf.outlinew'); }), null);
  await page.focus('#outlineGrip');
  await page.keyboard.press('ArrowRight');
  assert.equal(Math.round((await box(page, '#outline')).w), 236);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert.equal(Math.round((await box(page, '#outline')).w), 204);
});

test('o9. a long heading scrolls sideways, many headings scroll down, and a short list shows no bars', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, '# One\n\n## Two\n');
  await turnOn(page);
  const bars = function () {
    return page.evaluate(function () {
      const l = document.getElementById('outlineList');
      return { h: l.scrollWidth > l.clientWidth + 1, v: l.scrollHeight > l.clientHeight + 1 };
    });
  };
  assert.deepEqual(await bars(), { h: false, v: false });
  let md = '# A heading that is much longer than a narrow side bar can hold on one line without scrolling sideways\n\n';
  for (let i = 0; i < 80; i++) { md += '## Heading number ' + i + '\n\n'; }
  await H.setDoc(page, md);
  await page.waitForFunction(function () { return document.querySelectorAll('#outlineList .ol-item').length > 60; });
  assert.deepEqual(await bars(), { h: true, v: true });
  const cut = await page.evaluate(function () {
    const b = document.querySelector('#outlineList .ol-item');
    return getComputedStyle(b).textOverflow;
  });
  assert.equal(cut, 'clip', 'the text is not cut with an ellipsis');
  await page.evaluate(function () { document.getElementById('outlineList').scrollLeft = 80; });
  await page.click('#outlineList .ol-item:has-text("Heading number 5")');
  assert.equal(await page.evaluate(function () { return document.activeElement.id; }), 'editor', 'a click still jumps while scrolled');
});
