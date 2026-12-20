'use strict';
/* Document styles (BACKLOG_030, BUS_RULE_002): every theme has a light and a dark
   version, light ones are print friendly, every style reads well, and the inline
   marks never make a line taller. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

/* read every style's colours from the real CSS, in the page, and measure them */
async function measureAll(page) {
  return page.evaluate(async function () {
    const m = await import('/js/constants.js');
    function rgb(s) { const x = s.match(/\d+(\.\d+)?/g).map(Number); return x.slice(0, 3); }
    function lum(c) {
      const f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    }
    function cr(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
    const probe = document.createElement('div');
    document.body.appendChild(probe);
    const out = [];
    for (const d of m.DOC_STYLES) {
      document.documentElement.setAttribute('data-docstyle', d.v);
      const cs = getComputedStyle(document.documentElement);
      const v = function (n) { probe.style.color = cs.getPropertyValue(n).trim(); return rgb(getComputedStyle(probe).color); };
      const paper = v('--paper');
      out.push({
        v: d.v, mode: d.mode, group: d.group, paperLum: lum(paper),
        text: cr(v('--doc-text'), paper), heading: cr(v('--doc-heading'), paper), link: cr(v('--doc-link'), paper),
        muted: cr(v('--doc-muted'), paper), quote: cr(v('--doc-quote-text'), paper),
        textOnCode: cr(v('--doc-text'), v('--doc-code-bg')), textOnPre: cr(v('--doc-text'), v('--doc-pre-bg')),
        textOnHead: cr(v('--doc-text'), v('--doc-table-head-bg')), mark: cr(v('--doc-mark-text'), v('--doc-mark-bg'))
      });
    }
    probe.remove();
    document.documentElement.setAttribute('data-docstyle', 'default');
    return out;
  });
}

test('d1. the list has 22 styles, every theme as a light and a dark pair', async function () {
  const { page } = await H.openApp(env);
  const rows = await measureAll(page);
  assert.equal(rows.length, 22);
  const by = {};
  rows.forEach(function (r) { (by[r.group] = by[r.group] || []).push(r.mode); });
  Object.keys(by).forEach(function (g) {
    assert.deepEqual(by[g].slice().sort(), ['dark', 'light'], g + ' needs one light and one dark version');
  });
  assert.equal(Object.keys(by).length, 11);
});

test('d2. light styles are print friendly: light paper, body text 7+, other text 4.5+', async function () {
  const { page } = await H.openApp(env);
  const rows = (await measureAll(page)).filter(function (r) { return r.mode === 'light'; });
  assert.equal(rows.length, 11);
  rows.forEach(function (r) {
    assert.ok(r.paperLum >= 0.93, r.v + ' paper brightness ' + r.paperLum.toFixed(2));
    assert.ok(r.text >= 7, r.v + ' body text ' + r.text.toFixed(1));
    ['heading', 'link', 'muted', 'quote', 'textOnCode', 'textOnPre', 'textOnHead'].forEach(function (k) {
      assert.ok(r[k] >= 4.5, r.v + ' ' + k + ' ' + r[k].toFixed(1));
    });
    assert.ok(r.mark >= 7, r.v + ' marked text ' + r.mark.toFixed(1));
  });
});

test('d3. dark styles read well too: every text colour 4.5+', async function () {
  const { page } = await H.openApp(env);
  const rows = (await measureAll(page)).filter(function (r) { return r.mode === 'dark'; });
  assert.equal(rows.length, 11);
  rows.forEach(function (r) {
    ['text', 'heading', 'link', 'muted', 'quote', 'textOnCode', 'textOnPre', 'textOnHead', 'mark'].forEach(function (k) {
      assert.ok(r[k] >= 4.5, r.v + ' ' + k + ' ' + r[k].toFixed(1));
    });
  });
});

test('d4. the Style dropdown is grouped by theme and every style can be picked', async function () {
  const { page } = await H.openApp(env);
  const info = await page.evaluate(function () {
    const sel = document.getElementById('docStyle');
    const groups = {};
    Array.prototype.forEach.call(sel.options, function (o) { groups[o.dataset.group] = (groups[o.dataset.group] || 0) + 1; });
    return { n: sel.options.length, groups: groups };
  });
  assert.equal(info.n, 22);
  assert.deepEqual(Object.values(info.groups).sort(), [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]);
  for (const v of ['catppuccin-mocha', 'gruvbox-light', 'flexoki', 'alucard', 'atom-light', 'nord-light']) {
    await page.evaluate(function (val) {
      const sel = document.getElementById('docStyle');
      sel.value = val;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, v);
    assert.equal(await page.evaluate(function () { return document.documentElement.getAttribute('data-docstyle'); }), v);
  }
});

test('d5. inline marks do not make a line taller, and inline code has the body x-height', async function () {
  const { page } = await H.openApp(env);
  const plain = 'Plain words make one short line of text.';
  const marked = 'Plain `words` make <kbd>one</kbd> <mark>short</mark> ~~line~~ of H<sub>2</sub>O x<sup>2</sup>.';
  const height = async function (md) {
    await H.setDoc(page, md + '\n');
    return page.evaluate(function () { return document.querySelector('.page-content p').getBoundingClientRect().height; });
  };
  const hPlain = await height(plain);
  const hMarked = await height(marked);
  assert.ok(Math.abs(hMarked - hPlain) < 0.6, 'marks changed the paragraph height: ' + hPlain + ' vs ' + hMarked);
  const scale = await page.evaluate(function () { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--code-scale')); });
  assert.ok(scale >= 0.78 && scale <= 1.08, 'code scale ' + scale);
});
