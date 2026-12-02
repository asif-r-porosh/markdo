'use strict';
/* Hard line breaks (two trailing spaces become a backslash) and the status bar
   arrows that jump to the previous / next page break and line break. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

const value = function (page) { return page.evaluate(function () { return document.querySelector('#editor').value; }); };
const pause = function (page, ms) { return page.waitForTimeout(ms); };
const brCount = function (page) {
  return page.evaluate(function () { return document.querySelectorAll('#pages .page br').length; });
};
const selected = function (page) {
  return page.evaluate(function () {
    const e = document.querySelector('#editor');
    return e.value.slice(e.selectionStart, e.selectionEnd);
  });
};
const caretLine = function (page) {
  return page.evaluate(function () {
    const e = document.querySelector('#editor');
    return e.value.slice(0, e.selectionStart).split('\n').length;
  });
};

test('b1. typing: two trailing spaces become a backslash once the text goes on; the preview keeps its break', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'one  \ntwo\n\nthree  \nfour');
  await pause(page, 600);
  assert.equal(await value(page), 'one\\\ntwo\n\nthree\\\nfour');
  assert.equal(await brCount(page), 2, 'both breaks still render');
});

test('b2. the line the cursor is on is left alone until the cursor leaves it', async function () {
  const { page } = await H.openApp(env);
  /* text and caret are set in one step: a live pass that fires between the two (a slow machine) would convert line 1 first */
  await page.evaluate(function () {
    const e = document.querySelector('#editor');
    e.focus();
    e.value = 'one  \ntwo\n\nthree  \nfour';
    e.setSelectionRange(3, 3);                 /* end of line 1, before its spaces */
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await pause(page, 600);
  assert.equal(await value(page), 'one  \ntwo\n\nthree\\\nfour', 'line 1 waits, line 4 converts');
  await page.evaluate(function () {
    const e = document.querySelector('#editor');
    e.setSelectionRange(e.value.length, e.value.length);
  });
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await pause(page, 600);
  assert.equal(await value(page), 'one\\\ntwo\n\nthree\\\nfour');
});

test('b3. a break just typed at the end of a paragraph is kept while text may still follow', async function () {
  const { page } = await H.openApp(env);
  await page.fill('#editor', '');
  await page.keyboard.type('first line  ');
  await page.keyboard.press('Enter');
  await pause(page, 700);
  assert.equal(await value(page), 'first line  \n', 'nothing follows yet: left as typed');
  await page.keyboard.type('second');
  await pause(page, 700);
  assert.equal(await value(page), 'first line\\\nsecond');
});

test('b4. code, HTML and tables keep their trailing spaces; list items and quotes convert', async function () {
  const { page } = await H.openApp(env);
  const doc = '```\ncode  \nmore\n```\n\n    indented  \n    again\n\n<div>\nraw  \nhtml\n</div>\n\n- item  \n  cont\n\n> quote  \n> more\n\nlast';
  await H.setDoc(page, doc);
  await pause(page, 700);
  assert.equal(await value(page),
    '```\ncode  \nmore\n```\n\n    indented  \n    again\n\n<div>\nraw  \nhtml\n</div>\n\n- item\\\n  cont\n\n> quote\\\n> more\n\nlast');
});

test('b5. already a backslash, three or more spaces, and a backslash followed by spaces', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'a\\\nb   \nc\\  \nd\n\ne');
  await pause(page, 700);
  assert.equal(await value(page), 'a\\\nb\\\nc\\  \nd\n\ne');
});

test('b6. Undo puts the spaces back and the conversion does not fight it', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'one  \ntwo');
  await pause(page, 700);
  assert.equal(await value(page), 'one\\\ntwo');
  await page.click('#editor');
  await page.keyboard.press(H.UNDO);
  await pause(page, 900);
  assert.equal(await value(page), 'one  \ntwo');
});

test('b7. saving writes a backslash and drops the spaces after the last line of a paragraph', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, 'one  \ntwo  \n\nthree');
  await pause(page, 600);
  const dl = await H.pressAndDownload(page, function () { return page.click('#saveBtn'); });
  const text = fs.readFileSync(await dl.path(), 'utf8');
  assert.ok(text.endsWith('one\\\ntwo\n\nthree'), 'saved text: ' + JSON.stringify(text));
  assert.equal(await value(page), 'one\\\ntwo\n\nthree', 'the pane shows what was saved');
});

test('b8. opening a file converts its hard breaks and leaves the document clean', async function () {
  const { page } = await H.openApp(env);
  await page.setInputFiles('#fileInput', { name: 'a.md', mimeType: 'text/markdown', buffer: Buffer.from('a  \nb  \n\nc\n') });
  await page.waitForFunction(function () { return document.querySelector('#editor').value.indexOf('a') === 0; });
  assert.equal(await value(page), 'a\\\nb\n\nc\n');
  assert.equal(await brCount(page), 1);
  assert.doesNotMatch(await page.textContent('#statLeft'), /unsaved/i);
});

/* ------------------------------------------------------- navigation ---- */
const DOC = '# Top\n\ntext\n\n<!--pagebreak-->\n\nmid\n\n<!--linebreak-->\n\n```\n<!--pagebreak-->\n```\n\nmore\n\n<!--pagebreak-->\n\nend\n\n<!--linebreak-->\n';

test('n1. the status bar holds the two pairs, in the order arrow, label, arrow', async function () {
  const { page } = await H.openApp(env);
  const rows = await page.evaluate(function () {
    return Array.from(document.querySelectorAll('#statusbar .mnav')).map(function (g) { return g.textContent.trim(); });
  });
  assert.deepEqual(rows, ['←P ↵→', '←L ↵→']);
});

test('n2. next and previous visit each page break, skip the one inside code, and wrap around', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  await page.click('#editor');
  await page.evaluate(function () { document.querySelector('#editor').setSelectionRange(0, 0); });
  const at = async function () { return caretLine(page); };
  await page.click('#pbNext');
  assert.equal(await selected(page), '<!--pagebreak-->');
  assert.equal(await at(), 5);
  await page.click('#pbNext');
  assert.equal(await at(), 17, 'the marker in the code block (line 12) is skipped');
  await page.click('#pbNext');
  assert.equal(await at(), 5, 'wraps to the first');
  await page.click('#pbPrev');
  assert.equal(await at(), 17, 'previous from the first wraps to the last');
  await page.click('#pbPrev');
  assert.equal(await at(), 5);
});

test('n3. the line break pair is separate from the page break pair', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, DOC);
  await page.click('#editor');
  await page.evaluate(function () { document.querySelector('#editor').setSelectionRange(0, 0); });
  await page.click('#lbNext');
  assert.equal(await selected(page), '<!--linebreak-->');
  assert.equal(await caretLine(page), 9);
  await page.click('#lbNext');
  assert.equal(await caretLine(page), 21);
  await page.click('#lbPrev');
  assert.equal(await caretLine(page), 9);
});

test('n4. a document without markers disables the arrows; the tooltip carries the count', async function () {
  const { page } = await H.openApp(env);
  await H.setDoc(page, '# Plain\n\ntext\n');
  await page.waitForFunction(function () { return document.querySelector('#pbNext').disabled; });
  assert.equal(await page.isDisabled('#lbNext'), true);
  await H.setDoc(page, DOC);
  await page.waitForFunction(function () { return !document.querySelector('#pbNext').disabled; });
  assert.match(await page.getAttribute('#pbNext', 'title'), /2 in the document/);
  assert.match(await page.getAttribute('#lbNext', 'title'), /2 in the document/);
});

test('n5. jumping to a marker far down scrolls the editor to it', async function () {
  const { page } = await H.openApp(env);
  let body = '';
  for (let i = 0; i < 200; i++) { body += 'line ' + i + '\n\n'; }
  await H.setDoc(page, body + '<!--pagebreak-->\n\nafter\n');
  await page.click('#editor');
  await page.evaluate(function () { document.querySelector('#editor').setSelectionRange(0, 0); });
  await page.click('#pbNext');
  const top = await page.evaluate(function () { return document.querySelector('#editor').scrollTop; });
  assert.ok(top > 500, 'editor scrolled: ' + top);
});
