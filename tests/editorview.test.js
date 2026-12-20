'use strict';
/* View menu: swap the panes, and the editor's own font, size and background. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

const box = function (page, sel) {
  return page.evaluate(function (s) {
    const r = document.querySelector(s).getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
  }, sel);
};
const pickLayout = async function (page, k) {
  await page.click('#mbViewBtn');
  await page.click('#layout-' + k);
};
const viewPick = async function (page, rowText, value) {
  await page.click('#mbViewBtn');
  await page.locator('#mbViewMenu .mrow', { hasText: rowText }).click();
  await page.locator('#mbViewMenu .dd-menu.sub .dd-opt[data-value="' + value + '"]').click();
};
const css = function (page, sel, prop) {
  return page.evaluate(function (a) { return getComputedStyle(document.querySelector(a[0]))[a[1]]; }, [sel, prop]);
};

test('s1. Swap panes in the vertical split puts the editor on the right; the menu ticks it', async function () {
  const { page } = await H.openApp(env);
  let e = await box(page, '#editorPane'), p = await box(page, '#previewPane');
  assert.ok(e.l < p.l, 'editor starts on the left');
  await page.click('#mbViewBtn');
  assert.equal(await page.getAttribute('#swapBtn', 'aria-checked'), 'false');
  await page.click('#swapBtn');
  e = await box(page, '#editorPane'); p = await box(page, '#previewPane');
  assert.ok(e.l > p.l, 'editor now on the right');
  await page.click('#mbViewBtn');
  assert.equal(await page.getAttribute('#swapBtn', 'aria-checked'), 'true');
  await page.keyboard.press('Escape');
  await page.click('#editor');
  await page.keyboard.press('Control+\\');
  e = await box(page, '#editorPane'); p = await box(page, '#previewPane');
  assert.ok(e.l < p.l, 'Ctrl+\\ swaps back');
});

test('s2. Swap panes in the horizontal split puts the editor on top', async function () {
  const { page } = await H.openApp(env);
  await pickLayout(page, 'h');
  let e = await box(page, '#editorPane'), p = await box(page, '#previewPane');
  assert.ok(e.t > p.t, 'editor below the preview to begin with');
  await page.click('#mbViewBtn');
  await page.click('#swapBtn');
  e = await box(page, '#editorPane'); p = await box(page, '#previewPane');
  assert.ok(e.t < p.t, 'editor on top after the swap');
});

test('s3. the splitter still resizes when swapped, and the swap is remembered but never saved in the file', async function () {
  const { page } = await H.openApp(env);
  await page.click('#mbViewBtn');
  await page.click('#swapBtn');
  const before = await box(page, '#editorPane');
  const s = await box(page, '#splitter');
  await page.mouse.move(s.l + s.w / 2, s.t + s.h / 2);
  await page.mouse.down();
  await page.mouse.move(s.l - 150, s.t + s.h / 2, { steps: 6 });
  await page.mouse.up();
  const after = await box(page, '#editorPane');
  assert.ok(after.w > before.w + 80, 'dragging left widens the editor that sits on the right: ' + before.w + ' -> ' + after.w);
  await page.reload();
  await H.waitBooted(page);
  const e = await box(page, '#editorPane'), p = await box(page, '#previewPane');
  assert.ok(e.l > p.l, 'still swapped after a reload');
  const dl = await H.pressAndDownload(page, function () { return page.click('#saveBtn'); });
  const text = fs.readFileSync(await dl.path(), 'utf8');
  assert.doesNotMatch(text, /swap/i);
});

test('s4. editor size, font and background change the editor only', async function () {
  const { page } = await H.openApp(env);
  const docFont = await page.evaluate(function () { return getComputedStyle(document.documentElement).getPropertyValue('--doc-font'); });
  await viewPick(page, 'Editor size', '16');
  assert.equal(await css(page, '#editor', 'fontSize'), '16px');
  await viewPick(page, 'Editor font', 'plexmono');
  assert.match(await css(page, '#editor', 'fontFamily'), /IBM Plex Mono/);
  await viewPick(page, 'Editor background', 'warm');
  assert.equal(await page.evaluate(function () { return document.body.getAttribute('data-edbg'); }), 'warm');
  const bg = await css(page, '#editor', 'backgroundColor');
  assert.ok(bg === 'rgb(251, 246, 234)' || bg === 'rgba(0, 0, 0, 0)', 'warm tone (or the overlay mode, which paints the pane): ' + bg);
  assert.equal(await css(page, '#editorPane', 'backgroundColor'), 'rgb(251, 246, 234)');
  /* the document itself is untouched */
  assert.equal(await page.evaluate(function () { return getComputedStyle(document.documentElement).getPropertyValue('--doc-font'); }), docFont);
  const dl = await H.pressAndDownload(page, function () { return page.click('#saveBtn'); });
  const text = fs.readFileSync(await dl.path(), 'utf8');
  assert.doesNotMatch(text, /edbg|editorview|plexmono|"16"/);
});

test('s5. the editor look is remembered across a reload; a stored value that no longer exists falls back', async function () {
  const { page } = await H.openApp(env);
  await viewPick(page, 'Editor size', '18');
  await viewPick(page, 'Editor background', 'cool');
  await page.reload();
  await H.waitBooted(page);
  assert.equal(await css(page, '#editor', 'fontSize'), '18px');
  assert.equal(await page.evaluate(function () { return document.body.getAttribute('data-edbg'); }), 'cool');
  await page.evaluate(function () { localStorage.setItem('mdpdf.editorview', JSON.stringify({ font: 'nope', size: '99', bg: 'neon' })); });
  await page.reload();
  await H.waitBooted(page);
  assert.equal(await css(page, '#editor', 'fontSize'), '13.5px');
  assert.equal(await page.evaluate(function () { return document.body.getAttribute('data-edbg'); }), 'default');
});

test('s6. linked scrolling still lines up after the font size changes', async function () {
  const { page } = await H.openApp(env);
  let body = '';
  for (let i = 0; i < 120; i++) { body += '## Section ' + i + '\n\n' + H.LOREM + '\n\n'; }
  await H.setDoc(page, body);
  await viewPick(page, 'Editor size', '20');
  await page.waitForTimeout(500);
  const lines = await page.evaluate(function () { return window.__mdeSync.lines().length; });
  const tops = await page.evaluate(function () { const l = window.__mdeSync.lines(); return l[l.length - 1]; });
  assert.ok(lines > 200 && tops > 5000, 'the line map was measured again at the new size: ' + lines + ' lines, last top ' + tops);
});
