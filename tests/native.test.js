'use strict';
/* Desktop app shim (js/native.js): with a fake window.__TAURI__ the browser file pickers are replaced by
   native dialogs. The fake records every dialog call and every file write. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

let env;
test.before(async function () { env = await H.setup(); });
test.after(async function () { await env.close(); });

async function openNative(files, withMenu, opened) {
  const ctx = await env.browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', function (e) { page.errors.push(String(e)); });
  await page.addInitScript(function (arg) {
    var seed = arg.files, withMenu = arg.withMenu;
    if (arg.opened) {
      /* the Rust side: paths macOS handed over wait for take_opened; a later file fires 'markdo-opened' */
      window.__opened = arg.opened.slice(); window.__listen = {};
      window.__core = { invoke: function (cmd) { return cmd === 'take_opened' ? Promise.resolve(window.__opened.splice(0)) : Promise.reject(new Error('unknown command ' + cmd)); } };
      window.__event = { listen: function (name, cb) { window.__listen[name] = cb; return Promise.resolve(function () {}); } };
    }
    window.__calls = []; window.__written = {}; window.__files = seed;
    window.__openPath = null; window.__savePath = null;
    window.__TAURI__ = {
      dialog: {
        open: function (o) { window.__calls.push(['open', o]); return Promise.resolve(window.__openPath); },
        save: function (o) { window.__calls.push(['save', o]); return Promise.resolve(window.__savePath); }
      },
      fs: {
        readFile: function (p) { return Promise.resolve(new TextEncoder().encode(window.__files[p])); },
        writeFile: function (p, bytes) { window.__written[p] = { text: new TextDecoder('latin1').decode(bytes), size: bytes.length }; return Promise.resolve(); }
      }
    };
    if (arg.opened) { window.__TAURI__.core = window.__core; window.__TAURI__.event = window.__event; }
    if (withMenu) {
      /* a recording stand-in for the Tauri menu API: items keep their options, setChecked is logged */
      window.__checked = [];
      var mk = function (kind) {
        return { new: function (o) {
          var it = { kind: kind, opts: o, items: o.items, checked: o.checked };
          it.setChecked = function (v) { it.checked = v; window.__checked.push([o.id, v]); return Promise.resolve(); };
          if (kind === 'Menu') { it.setAsAppMenu = function () { window.__menu = it; return Promise.resolve(it); }; }
          return Promise.resolve(it);
        } };
      };
      window.__TAURI__.menu = { Menu: mk('Menu'), Submenu: mk('Submenu'), MenuItem: mk('MenuItem'),
        CheckMenuItem: mk('CheckMenuItem'), PredefinedMenuItem: mk('PredefinedMenuItem') };
    }
  }, { files: files || {}, withMenu: !!withMenu, opened: opened || null });
  await page.goto(env.url);
  await H.waitBooted(page);
  return page;
}

test('n1. native shim: Open reads the chosen path, filters come from the accept types', async function () {
  const page = await openNative({ '/tmp/a.md': '# Native Hello\n\nbody text' });
  await page.evaluate(function () { window.__openPath = '/tmp/a.md'; });
  await page.keyboard.press('Control+o');
  await page.waitForFunction(function () { return document.querySelector('#editor').value.indexOf('Native Hello') >= 0; });
  const call = await page.evaluate(function () { return window.__calls[0]; });
  assert.equal(call[0], 'open');
  assert.deepEqual(call[1].filters, [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }]);
  assert.deepEqual(page.errors, []);
});

test('n2. native shim: Save writes back to the opened path with no download and no second dialog', async function () {
  const page = await openNative({ '/tmp/a.md': '# Native Hello\n\nbody text' });
  await page.evaluate(function () { window.__openPath = '/tmp/a.md'; });
  await page.keyboard.press('Control+o');
  await page.waitForFunction(function () { return document.querySelector('#editor').value.indexOf('Native Hello') >= 0; });
  await page.fill('#editor', '# Native Hello\n\nedited line');
  await page.click('#saveBtn');
  await page.waitForFunction(function () { return !!window.__written['/tmp/a.md']; });
  const w = await page.evaluate(function () { return { text: window.__written['/tmp/a.md'].text, saves: window.__calls.filter(function (c) { return c[0] === 'save'; }).length }; });
  assert.match(w.text, /edited line/);
  assert.equal(w.saves, 0);
});

test('n3. native shim: Save of an unsaved document asks for a path (suggested .md name) and writes it', async function () {
  const page = await openNative();
  await page.fill('#editor', '# Fresh Doc\n\ntext');
  await page.evaluate(function () { window.__savePath = '/tmp/fresh.md'; });
  await page.click('#saveBtn');
  await page.waitForFunction(function () { return !!window.__written['/tmp/fresh.md']; });
  const r = await page.evaluate(function () { return { call: window.__calls.filter(function (c) { return c[0] === 'save'; })[0], text: window.__written['/tmp/fresh.md'].text }; });
  assert.match(r.call[1].defaultPath, /\.md$/);
  assert.deepEqual(r.call[1].filters[0].extensions, ['md', 'markdown', 'txt']);
  assert.match(r.text, /# Fresh Doc/);
});

test('n4. native shim: cancelling a dialog changes nothing and raises no error', async function () {
  const page = await openNative();
  const before = await page.inputValue('#editor');
  await page.keyboard.press('Control+o');          /* __openPath stays null: the user cancelled */
  await page.waitForFunction(function () { return window.__calls.length === 1; });
  await page.waitForTimeout(200);
  assert.equal(await page.inputValue('#editor'), before);
  await page.fill('#editor', '# Cancel Save');
  await page.click('#saveBtn');                    /* __savePath is null: cancelled save */
  await page.waitForFunction(function () { return window.__calls.length === 2; });
  assert.equal(await page.evaluate(function () { return Object.keys(window.__written).length; }), 0);
  assert.deepEqual(page.errors, []);
});

test('n5. native shim: DOCX export goes through the save dialog and writes a zip file', async function () {
  const page = await openNative();
  await page.fill('#editor', '# Docx Title\n\nsome text');
  await page.evaluate(function () { window.__savePath = '/tmp/out.docx'; });
  await page.click('#mbExportBtn');
  await page.click('#docxBtn');
  await page.waitForFunction(function () { return !!window.__written['/tmp/out.docx']; }, null, { timeout: 15000 });
  const r = await page.evaluate(function () { return { call: window.__calls.filter(function (c) { return c[0] === 'save'; })[0], w: window.__written['/tmp/out.docx'] }; });
  assert.match(r.call[1].defaultPath, /\.docx$/);
  assert.equal(r.call[1].filters[0].extensions[0], 'docx');
  assert.equal(r.w.text.slice(0, 2), 'PK');
  assert.ok(r.w.size > 1000);
});

test('n6. in a normal browser the pickers are left alone', async function () {
  const { page } = await H.openApp(env);
  assert.equal(await page.evaluate(function () { return typeof window.__TAURI__; }), 'undefined');
  assert.equal(await page.evaluate(function () { return document.body.classList.contains('desktop') || !!document.querySelector('[data-tauri-drag-region]'); }), false);
});

/* ---- native macOS menu bar (js/nativemenu.js), built from the same data as the in-window panels ---- */
async function menuReady(page) {
  await page.waitForFunction(function () { return !!window.__menu; });
}
test('n7. native menu: the macOS menu bar carries every menu, the in-window bar is hidden', async function () {
  const page = await openNative({}, true);
  await menuReady(page);
  const titles = await page.evaluate(function () { return window.__menu.items.map(function (m) { return m.opts.text; }); });
  assert.deepEqual(titles, ['MarkDo', 'File', 'Edit', 'View', 'Format', 'Page Setup', 'Export', 'Window']);
  assert.equal(await page.evaluate(function () { return document.body.classList.contains('native-menu'); }), true);
  assert.equal(await page.evaluate(function () { return getComputedStyle(document.querySelector('.menubar')).display; }), 'none');
  const file = await page.evaluate(function () {
    return window.__menu.items[1].items.map(function (i) { return i.opts.text || i.opts.item; });
  });
  assert.deepEqual(file, ['New', 'Open', 'Save', 'Separator', 'Close']);
  const edit = await page.evaluate(function () {
    return window.__menu.items[2].items.map(function (i) { return i.opts.text || i.opts.item; });
  });
  assert.deepEqual(edit, ['Undo', 'Redo', 'Separator', 'Cut', 'Copy', 'Paste', 'SelectAll', 'Separator', 'Find', 'Find and replace']);
  /* the real Tauri API rejects any predefined item that is not a known plain name, or { About: ... } */
  const bad = await page.evaluate(function () {
    var ok = ['Separator', 'Copy', 'Cut', 'Paste', 'SelectAll', 'Undo', 'Redo', 'Minimize', 'Maximize', 'Fullscreen',
      'Hide', 'HideOthers', 'ShowAll', 'CloseWindow', 'Quit', 'Services', 'BringAllToFront'];
    var out = [];
    (function walk(list) {
      (list || []).forEach(function (it) {
        if (it.kind === 'PredefinedMenuItem') {
          var v = it.opts.item;
          var fine = (typeof v === 'string' && ok.indexOf(v) >= 0) || (v && typeof v === 'object' && Object.keys(v).join() === 'About');
          if (!fine) { out.push(JSON.stringify(v)); }
        }
        walk(it.items);
      });
    })(window.__menu.items);
    return out;
  });
  assert.deepEqual(bad, []);
  assert.deepEqual(page.errors, []);
});

test('n8. native menu: shortcuts are set and an item runs the same action as the in-window one', async function () {
  const page = await openNative({}, true);
  await menuReady(page);
  const acc = await page.evaluate(function () {
    var out = {};
    window.__menu.items.forEach(function (m) { (m.items || []).forEach(function (i) { if (i.opts.accelerator) { out[i.opts.text] = i.opts.accelerator; } }); });
    return out;
  });
  assert.equal(acc['Open'], 'CmdOrCtrl+O');
  assert.equal(acc['Save'], 'CmdOrCtrl+S');
  assert.equal(acc['Find'], 'CmdOrCtrl+F');
  assert.equal(acc['Find and replace'], 'Alt+CmdOrCtrl+F');
  assert.equal(acc['Swap panes'], 'CmdOrCtrl+\\');
  assert.equal(acc['PDF'], 'CmdOrCtrl+P');
  await page.evaluate(function () { window.__openPath = '/tmp/m.md'; window.__files['/tmp/m.md'] = '# From Menu\n\ntext'; });
  await page.evaluate(function () { window.__menu.items[1].items[1].opts.action(); });   /* File > Open */
  await page.waitForFunction(function () { return document.querySelector('#editor').value.indexOf('From Menu') >= 0; });
  assert.equal((await page.evaluate(function () { return window.__calls[0][0]; })), 'open');
  assert.deepEqual(page.errors, []);
});

test('n9. native menu: ticks follow the state (layout, outline) without the menu being rebuilt', async function () {
  const page = await openNative({}, true);
  await menuReady(page);
  const tick = function (text) {
    return page.evaluate(function (text) {
      var view = window.__menu.items[3];
      return view.items.filter(function (i) { return i.opts.text === text; })[0].checked;
    }, text);
  };
  assert.equal(await tick('Vertical split'), true);
  assert.equal(await tick('Editor only'), false);
  assert.equal(await tick('Outline'), false);
  await page.evaluate(function () {
    window.__menu.items[3].items.filter(function (i) { return i.opts.text === 'Editor only'; })[0].opts.action();
  });
  await page.waitForFunction(function () { return window.__checked.length >= 2; });
  assert.equal(await tick('Vertical split'), false);
  assert.equal(await tick('Editor only'), true);
  /* a change made outside the menu (the shortcut Ctrl/Cmd+]) is picked up too */
  await page.keyboard.press('Control+]');
  await page.waitForFunction(function () { return document.body.getAttribute('data-split') !== 'e'; });
  await page.waitForTimeout(400);
  const now = await page.evaluate(function () { return document.body.getAttribute('data-split'); });
  const names = { v: 'Vertical split', h: 'Horizontal split', e: 'Editor only', p: 'Preview only' };
  assert.equal(await tick(names[now]), true);
  assert.deepEqual(page.errors, []);
});

test('n10. native menu: a picker submenu lists the select options, ticks the current one and sets the choice', async function () {
  const page = await openNative({}, true);
  await menuReady(page);
  const info = await page.evaluate(function () {
    var fmt = window.__menu.items[4];
    var style = fmt.items.filter(function (i) { return i.opts.text === 'Style'; })[0];
    var sel = document.getElementById('docStyle');
    var picks = style.items.filter(function (i) { return i.opts.enabled !== false; });   /* the rest are the theme headings */
    return { n: picks.length, heads: style.items.length - picks.length, opts: sel.options.length, cur: style.items.filter(function (i) { return i.checked; }).map(function (i) { return i.opts.text; }),
      selected: sel.options[sel.selectedIndex].textContent };
  });
  assert.equal(info.n, info.opts);
  assert.equal(info.heads, 11, 'one heading per theme');
  assert.deepEqual(info.cur, [info.selected]);
  const target = await page.evaluate(function () {
    var sel = document.getElementById('docStyle');
    var other = Array.prototype.filter.call(sel.options, function (o) { return o.value !== sel.value; })[0];
    var style = window.__menu.items[4].items.filter(function (i) { return i.opts.text === 'Style'; })[0];
    style.items.filter(function (i) { return i.opts.text === other.textContent; })[0].opts.action();
    return other.value;
  });
  assert.equal(await page.evaluate(function () { return document.getElementById('docStyle').value; }), target);
  assert.deepEqual(page.errors, []);
});

test('n11. without the menu API (or in a browser) the in-window menu bar stays', async function () {
  const page = await openNative();               /* fake Tauri without a menu API */
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(function () { return document.body.classList.contains('native-menu'); }), false);
  assert.notEqual(await page.evaluate(function () { return getComputedStyle(document.querySelector('.menubar')).display; }), 'none');
  assert.deepEqual(page.errors, []);
});

/* ---- .md files handed over by macOS (js/nativeopen.js) ---- */
test('n12. a file that launched the app opens at start, and Save writes back to it', async function () {
  const page = await openNative({ '/tmp/launch.md': '# Launched File\n\nbody' }, false, ['/tmp/launch.md']);
  await page.waitForFunction(function () { return document.querySelector('#editor').value.indexOf('Launched File') >= 0; });
  await page.fill('#editor', '# Launched File\n\nchanged');
  await page.click('#saveBtn');
  await page.waitForFunction(function () { return !!window.__written['/tmp/launch.md']; });
  const saves = await page.evaluate(function () { return window.__calls.filter(function (c) { return c[0] === 'save'; }).length; });
  assert.equal(saves, 0);
  assert.deepEqual(page.errors, []);
});

test('n13. a file opened while the app runs arrives by event; unsaved changes are guarded first', async function () {
  const page = await openNative({ '/tmp/second.md': '# Second File\n\nbody' }, false, []);
  await page.fill('#editor', '# My Unsaved Work\n\ntext');
  await page.evaluate(function () { window.__opened.push('/tmp/second.md'); return window.__listen['markdo-opened'](); });
  await page.waitForSelector('#closeDialog:not([hidden])');
  assert.match(await page.inputValue('#editor'), /My Unsaved Work/);       /* nothing replaced yet */
  assert.deepEqual(page.errors, []);
});

test('n14. no file handed over: the start document is left alone', async function () {
  const page = await openNative({}, false, []);
  await page.waitForTimeout(300);
  assert.ok((await page.inputValue('#editor')).length > 20);
  assert.deepEqual(page.errors, []);
});

test('n15. desktop chrome: the toolbar clears the traffic-light buttons and can drag the window', async function () {
  const page = await openNative();
  assert.equal(await page.evaluate(function () { return document.body.classList.contains('desktop'); }), true);
  const r = await page.evaluate(function () {
    var row = document.querySelector('#toolbar .trow');
    return { pad: parseFloat(getComputedStyle(row).paddingLeft), drag: ['#toolbar', '#toolbar .trow', '#toolbar .brand', '#toolbar .spacer'].map(function (q) { return document.querySelector(q).hasAttribute('data-tauri-drag-region'); }) };
  });
  assert.ok(r.pad >= 60);
  assert.deepEqual(r.drag, [true, true, true, true]);
  assert.deepEqual(page.errors, []);
});
