'use strict';
/* One find bar for both panes: the editor searches the source and can replace,
   the preview searches the rendered text. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const DOC = 'The cat sat.\n\nA Cat and a cat and a concatenation.\n\n**bold** cat\n';

const count = function (page) { return page.textContent('#fdCount'); };
const openFind = async function (page) {
  await page.click('#editor');
  await page.keyboard.press(MOD + '+f');
  await page.waitForSelector('#findBar:not([hidden])');
};
const find = async function (page, q) { await page.fill('#fdFind', q); };
const sel = function (page) {
  return page.evaluate(function () {
    const e = document.getElementById('editor');
    return e.value.slice(e.selectionStart, e.selectionEnd);
  });
};
const hitCount = function (page, name) {
  return page.evaluate(function (n) {
    const h = CSS.highlights.get(n);
    return h ? h.size : 0;
  }, name);
};

test('f1. Ctrl/Cmd+F opens the bar on the editor; typing counts the hits and selects the first', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  assert.equal(await page.evaluate(function () { return document.getElementById('findBar').hidden; }), true);
  await openFind(page);
  assert.equal(await page.textContent('#fdScope'), 'Editor');
  await find(page, 'cat');
  assert.equal(await count(page), '1 of 5');          /* cat, Cat, cat, concatenation, and the cat on the last line */
  assert.equal(await sel(page), 'cat');
  await page.press('#fdFind', 'Enter');
  assert.equal(await count(page), '2 of 5');
  assert.equal(await sel(page), 'Cat');
  await page.press('#fdFind', 'Shift+Enter');
  await page.press('#fdFind', 'Shift+Enter');
  assert.equal(await count(page), '5 of 5', 'previous wraps round to the last');
  await page.click('#fdNext');
  assert.equal(await count(page), '1 of 5', 'next wraps round to the first');
});

test('f2. match case and whole word change what is found', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  await openFind(page);
  await find(page, 'cat');
  assert.equal(await count(page), '1 of 5');
  await page.click('#fdCase');
  assert.equal(await count(page), '1 of 4', 'Cat is left out');
  await page.click('#fdWord');
  assert.equal(await count(page), '1 of 3', 'concatenation is left out');
  await find(page, 'zebra');
  assert.equal(await count(page), 'No results');
  assert.equal(await page.evaluate(function () { return document.getElementById('fdNext').disabled; }), true);
});

test('f3. whole word works for Bangla, where a plain word boundary does not', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'বাংলা বাংলাদেশ বাংলা\n');
  await openFind(page);
  await find(page, 'বাংলা');
  assert.equal(await count(page), '1 of 3');
  await page.click('#fdWord');
  assert.equal(await count(page), '1 of 2');
});

test('f4. Replace swaps the current hit and moves on; Undo takes it back', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'one cat two cat three\n');
  await openFind(page);
  await find(page, 'cat');
  await page.fill('#fdRepl', 'dog');
  await page.click('#fdReplOne');
  assert.equal(await page.inputValue('#editor'), 'one dog two cat three\n');
  assert.equal(await count(page), '1 of 1');
  assert.equal(await sel(page), 'cat');
  assert.ok((await page.textContent('#statLeft')).indexOf('unsaved changes') >= 0);
  await page.click('#editor');
  await page.keyboard.press(H.UNDO);
  assert.equal(await page.inputValue('#editor'), 'one cat two cat three\n');
});

test('f5. Replace all is one undo step, and an empty replacement deletes', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'a cat b cat c cat d\n');
  await openFind(page);
  await find(page, 'cat');
  await page.fill('#fdRepl', 'dog');
  await page.click('#fdReplAll');
  assert.equal(await page.inputValue('#editor'), 'a dog b dog c dog d\n');
  await page.click('#editor');
  await page.keyboard.press(H.UNDO);
  assert.equal(await page.inputValue('#editor'), 'a cat b cat c cat d\n', 'one Undo restores every hit');
  await page.fill('#fdRepl', '');
  await page.click('#fdReplAll');
  assert.equal(await page.inputValue('#editor'), 'a  b  c  d\n');
});

test('f6. a click in the preview moves the scope there: matches span inline formatting, pagination is untouched', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'plain cat here\n\nthe **bold** cat and bold\n');
  const pagesBefore = await H.previewPageCount(page);
  await openFind(page);
  await page.click('#pages');
  assert.equal(await page.textContent('#fdScope'), 'Preview');
  assert.equal(await page.evaluate(function () { return document.getElementById('fdReplRow').hidden; }), true, 'no replace in the preview');
  await find(page, 'bold cat');
  assert.equal(await count(page), '1 of 1', 'a hit across the bold run');
  assert.equal(await hitCount(page, 'mdfind'), 1);
  await find(page, 'cat');
  assert.equal(await count(page), '1 of 2');
  assert.equal(await hitCount(page, 'mdfind'), 2);
  assert.equal(await hitCount(page, 'mdfind-cur'), 1);
  assert.equal(await H.previewPageCount(page), pagesBefore);
  assert.equal(await page.inputValue('#editor'), 'plain cat here\n\nthe **bold** cat and bold\n', 'the source is not touched');
});

test('f7. the preview search follows an edit and jumps to a later page', async function () {
  const { page } = await H.openApp(env);
  const filler = (H.LOREM + '\n\n').repeat(30);
  await H.setDoc(page, filler + 'needle at the end\n');
  assert.ok((await H.previewPageCount(page)) > 1);
  await openFind(page);
  await page.click('#pages');
  await find(page, 'needle');
  assert.equal(await count(page), '1 of 1');
  const visible = await page.evaluate(function () {
    const h = CSS.highlights.get('mdfind-cur');
    const r = Array.from(h)[0].getBoundingClientRect();
    const v = document.getElementById('viewport').getBoundingClientRect();
    return r.top >= v.top && r.bottom <= v.bottom;
  });
  assert.equal(visible, true, 'the preview scrolled to the hit');
  await page.evaluate(function () {
    const e = document.getElementById('editor');
    e.value = e.value + '\nneedle again\n';
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(function () { return document.getElementById('fdCount').textContent === '1 of 2'; });
});

test('f8. Esc closes the bar, clears the colours and gives the editor back', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  await openFind(page);
  await find(page, 'cat');
  assert.equal(await page.evaluate(function () { return document.getElementById('editorPane').classList.contains('fd'); }), true);
  await page.press('#fdFind', 'Escape');
  assert.equal(await page.evaluate(function () { return document.getElementById('findBar').hidden; }), true);
  assert.equal(await page.evaluate(function () { return document.getElementById('editorPane').classList.contains('fd'); }), false);
  assert.equal(await page.evaluate(function () { return document.activeElement.id; }), 'editor');
  assert.equal(await hitCount(page, 'mdfind'), 0);
});

test('f9. with one pane showing, the scope is that pane and cannot be switched', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  await page.click('#mbViewBtn');
  await page.click('#layout-p');
  await page.keyboard.press(MOD + '+f');
  await page.waitForSelector('#findBar:not([hidden])');
  assert.equal(await page.textContent('#fdScope'), 'Preview');
  assert.equal(await page.evaluate(function () { return document.getElementById('fdScope').disabled; }), true);
  await find(page, 'cat');
  assert.equal(await count(page), '1 of 5', 'the rendered text holds the same five');
  await page.press('#fdFind', 'Escape');
  await page.click('#mbViewBtn');
  await page.click('#layout-e');
  await page.click('#editor');
  await page.keyboard.press(MOD + '+f');
  assert.equal(await page.textContent('#fdScope'), 'Editor');
});

test('f10. Edit > Find and replace opens the bar with the cursor in the Replace box', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  await page.click('#mbEditBtn');
  await page.click('#replBtn');
  await page.waitForSelector('#findBar:not([hidden])');
  assert.equal(await page.evaluate(function () { return document.activeElement.id; }), 'fdRepl');
});
