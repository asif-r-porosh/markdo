/* nativemenu.js - inside the MarkDo desktop app (Tauri), show the menubar in the macOS menu bar.
   The menus are built from MB_MENUS (menubar.js), the same data the in-window panels use, so
   there is one list of actions: File, Edit, View, Format, Page Setup, Export, plus the app
   and Window menus macOS expects. Pickers become submenus with a tick on the current value.
   Ticks are re-read after any click, key, change or menu action (settings files and shortcuts
   change state without telling the menu). Once the menu is up, body.native-menu hides the
   in-window bar (css). In a browser window.__TAURI__ is absent and installNativeMenu() does nothing. main.js calls it
   once everything else is set up (the pickers' options must exist). */
import { MB_MENUS } from './menubar.js';
import { splitDir } from './layout.js';

/* the app cannot show a console, so a failed menu says why in a line under the toolbar */
function showError(e) {
  var bar = document.createElement('div');
  bar.id = 'nativeMenuError';
  bar.setAttribute('role', 'alert');
  bar.textContent = 'macOS menu bar could not start (the in-window menus are used instead): ' + (e && e.message ? e.message : String(e));
  var tb = document.getElementById('toolbar');
  if (tb && tb.parentNode) { tb.parentNode.insertBefore(bar, tb.nextSibling); }
}

export function installNativeMenu(T) {
  var M = T && T.menu;
  if (!M || !M.Menu || !M.Submenu || !M.MenuItem || !M.CheckMenuItem || !M.PredefinedMenuItem) {
    return Promise.resolve(false);
  }
  var checks = [];        /* { item, get, last } */
  var syncTimer = 0;
  var nid = 0;

  /* Tauri takes plain names ('Copy'); About carries data, so it is the object { About: null } */
  function predef(name) { return M.PredefinedMenuItem.new({ item: name }); }
  function sep() { return predef('Separator'); }

  function runAction(fn) {
    return function () {
      try { fn(); } finally { scheduleSync(); }
    };
  }

  /* one plain action, a ticked action (radio / checkbox) or a standard macOS item */
  function actionItem(a) {
    if (a.sep) { return sep(); }
    if (a.pre) { return predef(a.pre); }
    var id = a.id || ('mb' + (nid++));
    var opts = { id: id, text: a.lab, action: runAction(a.fn) };
    if (a.acc) { opts.accelerator = a.acc; }
    if (a.radio !== undefined || a.on) {
      var get = a.radio !== undefined ? function () { return splitDir === a.radio; } : function () { return !!a.on(); };
      opts.checked = get();
      return M.CheckMenuItem.new(opts).then(function (item) {
        checks.push({ item: item, get: get, last: opts.checked });
        return item;
      });
    }
    return M.MenuItem.new(opts);
  }

  /* a picker (font, size, page ...) = a submenu over the options of its hidden <select> */
  function pickerSubmenu(p) {
    var sel = document.getElementById(p.sel);
    if (!sel) { return null; }
    var opts = Array.prototype.slice.call(sel.options);
    var grouped = opts.some(function (o) { return o.dataset.group; });
    var seen = {};
    var jobs = [];
    opts.forEach(function (o) {
      var g = o.dataset.group || 'system';
      if (grouped && !seen[g]) {
        seen[g] = true;
        jobs.push(M.MenuItem.new({ id: 'mbg' + (nid++), text: g.charAt(0).toUpperCase() + g.slice(1), enabled: false }));
      }
      var get = function () { return sel.value === o.value; };
      var co = {
        id: 'mbp' + (nid++), text: o.textContent, checked: get(),
        action: runAction(function () {
          if (sel.value !== o.value) {
            sel.value = o.value;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
          }
        })
      };
      jobs.push(M.CheckMenuItem.new(co).then(function (item) {
        checks.push({ item: item, get: get, last: co.checked });
        return item;
      }));
    });
    return Promise.all(jobs).then(function (items) {
      return M.Submenu.new({ text: p.label, items: items });
    });
  }

  function buildMenu(def) {
    var jobs = [];
    var acts = def.actions || [];
    function addActions(list) { list.forEach(function (a) { jobs.push(actionItem(a)); }); }
    function addPickers() {
      (def.pickers || []).forEach(function (p) {
        var s = pickerSubmenu(p);
        if (s) { jobs.push(s); }
      });
    }
    if (!def.pickersLast) { addPickers(); }
    addActions(acts);
    if (def.pickersLast) { jobs.push(sep()); addPickers(); }
    if (def.title === 'Edit') {
      /* clipboard items are standard macOS ones: they act on whatever field has focus */
      var at = 2;                       /* after Undo, Redo */
      return Promise.all(jobs).then(function (items) {
        return Promise.all([sep(), predef('Cut'), predef('Copy'), predef('Paste'), predef('SelectAll')]).then(function (clip) {
          var all = items.slice(0, at).concat(clip, items.slice(at));
          return M.Submenu.new({ text: def.title, items: all });
        });
      });
    }
    return Promise.all(jobs).then(function (items) {
      return M.Submenu.new({ text: def.title, items: items });
    });
  }

  function syncChecks() {
    checks.forEach(function (c) {
      var v = !!c.get();
      if (v !== c.last) {
        c.last = v;
        c.item.setChecked(v);
      }
    });
  }
  function scheduleSync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncChecks, 120);
  }

  /* the first submenu is the application menu on macOS, whatever its label */
  var appMenu = Promise.all([
    predef({ About: null }), sep(), predef('Services'), sep(),
    predef('Hide'), predef('HideOthers'), predef('ShowAll'), sep(), predef('Quit')
  ]).then(function (items) { return M.Submenu.new({ text: 'MarkDo', items: items }); });
  var windowMenu = Promise.all([predef('Minimize'), predef('Maximize'), predef('Fullscreen')])
    .then(function (items) { return M.Submenu.new({ text: 'Window', items: items }); });

  return Promise.all([appMenu, Promise.all(MB_MENUS.map(buildMenu)), windowMenu]).then(function (r) {
    var items = [r[0]].concat(r[1], [r[2]]);
    return M.Menu.new({ items: items });
  }).then(function (menu) {
    return menu.setAsAppMenu();
  }).then(function () {
    document.body.classList.add('native-menu');
    ['click', 'keyup', 'change'].forEach(function (ev) { document.addEventListener(ev, scheduleSync, true); });
    window.addEventListener('focus', scheduleSync);
    syncChecks();
    return true;
  }).catch(function (e) {
    /* no native menu: the in-window bar simply stays */
    if (window.console) { console.error('native menu failed', e); }
    showError(e);
    return false;
  });
}
