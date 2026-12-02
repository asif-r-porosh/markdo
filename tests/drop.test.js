'use strict';
/* Drag a Markdown file onto the window: opens it through the same unsaved-changes guard as File > Open. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

const value = function (page) { return page.evaluate(function () { return document.querySelector('#editor').value; }); };

/* fire the same events a real drag makes: enter, over, drop */
function dragOver(page, name, text, type) {
  return page.evaluate(function (a) {
    const dt = new DataTransfer();
    dt.items.add(new File([a.text], a.name, { type: a.type }));
    const t = document.querySelector('#main');
    ['dragenter', 'dragover'].forEach(function (n) {
      t.dispatchEvent(new DragEvent(n, { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    window.__dt = dt;
  }, { name: name, text: text, type: type || '' });
}
function drop(page) {
  return page.evaluate(function () {
    const t = document.querySelector('#main');
    t.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__dt }));
  });
}

test('d1. dropping a .md file on a clean document opens it', async function () {
  const { page } = await H.openApp(env);
  await page.click('#mbFileBtn');
  await page.click('#mbFileMenu .dd-opt:has-text("New")');       /* clean, empty document */
  await page.waitForFunction(function () { return document.querySelector('#editor').value === ''; });
  await dragOver(page, 'notes.md', '# Dropped\n\nbody text\n', 'text/markdown');
  assert.equal(await page.evaluate(function () { return document.body.classList.contains('dropping'); }), true, 'the drop frame shows');
  await drop(page);
  await page.waitForFunction(function () { return document.querySelector('#editor').value.indexOf('# Dropped') === 0; });
  assert.equal(await value(page), '# Dropped\n\nbody text\n');
  assert.equal(await page.evaluate(function () { return document.body.classList.contains('dropping'); }), false, 'the frame is gone');
  assert.equal(await page.isHidden('#closeDialog'), true, 'no question on a clean document');
});

test('d2. a file that is not text is ignored', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'keep me');
  await dragOver(page, 'photo.png', 'not really an image', 'image/png');
  await drop(page);
  await page.waitForTimeout(300);
  assert.equal(await value(page), 'keep me');
  assert.equal(await page.isHidden('#closeDialog'), true);
});

test('d3. a document with unsaved changes asks first; Cancel keeps it, Discard opens the file', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'my unsaved words');
  await dragOver(page, 'other.md', '# Other\n', 'text/markdown');
  await drop(page);
  await page.waitForSelector('#closeDialog:not([hidden])');
  assert.match(await page.textContent('#cdMsg'), /dropped file/);
  assert.equal(await value(page), 'my unsaved words', 'nothing replaced yet');
  await page.click('#closeCancel');
  assert.equal(await value(page), 'my unsaved words');
  await dragOver(page, 'other.md', '# Other\n', 'text/markdown');
  await drop(page);
  await page.waitForSelector('#closeDialog:not([hidden])');
  await page.click('#closeDiscard');
  await page.waitForFunction(function () { return document.querySelector('#editor').value === '# Other\n'; });
});

test('d4. the drop frame goes away when the drag leaves the window', async function () {
  const { page } = await H.openApp(env);
  await dragOver(page, 'a.md', 'x', 'text/markdown');
  await page.evaluate(function () {
    window.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true, dataTransfer: window.__dt }));
  });
  assert.equal(await page.evaluate(function () { return document.body.classList.contains('dropping'); }), false);
});
