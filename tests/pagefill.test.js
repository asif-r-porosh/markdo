'use strict';
/* BACKLOG_032: lists, tables and code blocks must fill a page until the next
   item, row or line really does not fit. Before the fix the paginator counted
   what it had already placed twice and broke after about half a page. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

async function app() { return (await H.openApp(env)).page; }

/* for every page but the last: free space left under the content, and the
   height of the first piece (li, tr or code line) that went to the next page */
function gaps(page, sel) {
  return page.evaluate(function (sel) {
    var pages = document.querySelectorAll('#pages .page');
    var out = [];
    for (var i = 0; i < pages.length - 1; i++) {
      var c = pages[i].querySelector('.page-content');
      var kids = c.querySelectorAll(':scope > .blk');
      var free = c.getBoundingClientRect().bottom - kids[kids.length - 1].getBoundingClientRect().bottom;
      var nxt = pages[i + 1].querySelector(sel);
      out.push({ free: Math.round(free), next: nxt ? Math.round(nxt.getBoundingClientRect().height) : 0 });
    }
    return out;
  }, sel);
}

function check(list) {
  assert.ok(list.length >= 1, 'the document runs over more than one page');
  list.forEach(function (g) {
    /* the piece that moved on must not have fitted (a little slack for the block gap) */
    assert.ok(g.free < g.next + 20, 'free ' + g.free + 'px but the next piece is only ' + g.next + 'px');
  });
}

test('1. a long bullet list fills each page before it breaks', async function () {
  const page = await app();
  const md = [];
  for (let i = 1; i <= 90; i++) { md.push('- item ' + i + ' with some words to make the line a little longer than it needs to be'); }
  await H.setDoc(page, '# List\n\n' + md.join('\n') + '\n');
  check(await gaps(page, 'li'));
});

test('2. a long numbered list with multi-line items fills each page', async function () {
  const page = await app();
  const md = [];
  for (let i = 1; i <= 40; i++) { md.push(i + '. ' + 'word '.repeat(60 + (i % 5) * 20)); }
  await H.setDoc(page, md.join('\n') + '\n');
  check(await gaps(page, 'li'));
});

test('3. a long table fills each page before it breaks', async function () {
  const page = await app();
  const rows = ['| a | b |', '|---|---|'];
  for (let i = 1; i <= 120; i++) { rows.push('| row ' + i + ' | value ' + i + ' |'); }
  await H.setDoc(page, 'Intro\n\n' + rows.join('\n') + '\n');
  check(await gaps(page, 'tbody tr'));
});

test('4. a long code block fills each page before it breaks', async function () {
  const page = await app();
  const lines = [];
  for (let i = 1; i <= 160; i++) { lines.push('line ' + i + ' of the code block'); }
  await H.setDoc(page, 'Intro\n\n```\n' + lines.join('\n') + '\n```\n');
  check(await gaps(page, '.cl'));
});

test('5. a long code line wraps inside the box instead of being cut off', async function () {
  const page = await app();
  const url = 'https://api.example.com/a2p-proxy-api/api/v1/createdCLI/cli.v3/' + 'segment/'.repeat(20);
  await H.setDoc(page, '```bash\ncurl --location --request POST \'' + url + '\' \\\n  --header \'Content-Type: application/json\'\n```\n');
  const r = await page.evaluate(function () {
    const c = document.querySelector('.page-content pre code');
    return { sw: c.scrollWidth, cw: c.clientWidth, h: c.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(c).lineHeight) };
  });
  assert.ok(r.sw <= r.cw + 1, 'nothing sticks out to the right: ' + r.sw + ' vs ' + r.cw);
  assert.ok(r.h > r.lh * 2.5, 'the long line took more than one visual line');
});
