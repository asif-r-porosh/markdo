/* outline.js - the outline side bar: a list of the document's headings.
   It sits on the left of the work area, is off by default, and is shown or
   hidden from the View menu. A click puts the caret on the heading and shows
   the heading in both panes. Like the other view choices, the on/off state
   is kept in this browser only, never in the .md. */
import { $, editor } from './dom.js';
import { buildLineMap } from './linemap.js';
import { measureEditorLines, reanchorPreview, revealEditorLine, revealPreviewLine, syncOn } from './scrollsync.js';
import { scheduleZoom, updateZoom } from './zoom.js';

var LS_OUTLINE = 'mdpdf.outline';
var LS_WIDTH = 'mdpdf.outlinew';
var W_MIN = 140;
var listEl = $('#outlineList');
var closeBtn = $('#outlineClose');
var panel = $('#outline');
var grip = $('#outlineGrip');
var shown = false;
var lastToks = null;

export function isOutlineOn() { return shown; }

function readSaved() {
  try { return localStorage.getItem(LS_OUTLINE) === '1'; } catch (e) { return false; }
}

/* plain text of a heading's Markdown: no emphasis marks, link targets or comments */
function plain(s) {
  return String(s || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function headingsOf(toks) {
  var out = [];
  for (var i = 0; i < toks.length; i++) {
    var t = toks[i];
    if (t && t.type === 'heading' && t.l0 >= 1) {
      out.push({ depth: t.depth, text: plain(t.text) || '(empty heading)', line: t.l0 });
    }
  }
  return out;
}

function paint(toks) {
  var hs = headingsOf(toks || []);
  listEl.textContent = '';
  if (!hs.length) {
    var p = document.createElement('p');
    p.className = 'ol-empty';
    p.textContent = 'No headings yet';
    listEl.appendChild(p);
    return;
  }
  var base = Math.min.apply(null, hs.map(function (h) { return h.depth; }));
  hs.forEach(function (h) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ol-item';
    b.dataset.line = String(h.line);
    b.dataset.depth = String(h.depth);
    b.style.paddingLeft = (8 + (h.depth - base) * 12) + 'px';
    b.textContent = h.text;
    b.title = h.text;
    listEl.appendChild(b);
  });
}

/* called after every render with the freshly built token list */
export function updateOutline(toks) {
  lastToks = toks;
  if (shown) { paint(toks); }
}

function lineStart(line0) {
  var v = editor.value;
  var pos = 0;
  for (var i = 0; i < line0; i++) {
    var nl = v.indexOf('\n', pos);
    if (nl < 0) { return v.length; }
    pos = nl + 1;
  }
  return pos;
}

function jump(line, settle) {
  var pos = lineStart(line - 1);
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(pos, pos);
  /* linked scrolling carries the preview along from the editor, so the heading
     goes to the editor's top and the preview lines up with it; without linking
     (or with the editor hidden) each pane is moved on its own */
  var linked = syncOn && document.body.getAttribute('data-split') !== 'p';
  measureEditorLines();           /* the bar may have just changed the editor's width: measure the lines again first */
  revealEditorLine(line - 1, linked);
  if (!linked) { revealPreviewLine(line); }
  else if (settle) { reanchorPreview(); }   /* the editor may not have moved this time, so the preview is lined up by hand */
}

var lastLayout = 0;               /* when the bar last opened or changed width */
function go(line) {
  jump(line);
  /* right after the bar opens or is resized, zoom and line measuring are still settling
     (timers in zoom.js and scrollsync.js); once they have, put the heading in place again */
  if (Date.now() - lastLayout < 800) { setTimeout(function () { jump(line, true); }, 250); }
}

export function setOutline(on, persist) {
  shown = !!on;
  lastLayout = Date.now();
  document.body.classList.toggle('outline-on', shown);
  updateZoom();                   /* the preview pane just got narrower or wider; the scroll map follows at once */
  if (shown) { paint(lastToks || buildLineMap(editor.value)); }
  if (persist !== false) {
    try { localStorage.setItem(LS_OUTLINE, shown ? '1' : '0'); } catch (e) { /* storage unavailable */ }
  }
}

export function toggleOutline() { setOutline(!shown); }

/* ---- width: drag the right edge, arrow keys on the handle, double-click resets ---- */
function clampW(w) {
  return Math.round(Math.min(Math.max(W_MIN, w), Math.max(W_MIN, window.innerWidth / 2)));
}
function setWidth(w, persist) {
  var v = clampW(w);
  lastLayout = Date.now();
  document.documentElement.style.setProperty('--outline-w', v + 'px');
  if (persist) {
    try { localStorage.setItem(LS_WIDTH, String(v)); } catch (e) { /* storage unavailable */ }
  }
  return v;
}
function resetWidth() {
  document.documentElement.style.removeProperty('--outline-w');
  try { localStorage.removeItem(LS_WIDTH); } catch (e) { /* storage unavailable */ }
  updateZoom();
}
function initWidth() {
  var saved = null;
  try { saved = parseInt(localStorage.getItem(LS_WIDTH), 10); } catch (e) { /* ignore */ }
  if (saved >= W_MIN) { setWidth(saved, false); }
  var dragging = false;
  grip.addEventListener('pointerdown', function (e) {
    dragging = true;
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add('dragging');
    e.preventDefault();
  });
  grip.addEventListener('pointermove', function (e) {
    if (!dragging) { return; }
    setWidth(e.clientX - panel.getBoundingClientRect().left, false);
    scheduleZoom();
  });
  function end() {
    if (!dragging) { return; }
    dragging = false;
    document.body.classList.remove('dragging');
    setWidth(panel.getBoundingClientRect().width, true);
    updateZoom();
  }
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  grip.addEventListener('dblclick', resetWidth);
  grip.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') { return; }
    e.preventDefault();
    var w = panel.getBoundingClientRect().width + (e.key === 'ArrowRight' ? 16 : -16);
    setWidth(w, true);
    scheduleZoom();
  });
}

export function initOutline() {
  listEl.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.ol-item') : null;
    if (b) { go(parseInt(b.dataset.line, 10)); }
  });
  closeBtn.addEventListener('click', function () { setOutline(false); });
  initWidth();
  setOutline(readSaved(), false);
}
