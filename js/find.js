/* find.js - one find bar for both panes.
   Scope follows where the reader last was: the editor searches the Markdown
   source (and can replace), the preview searches the rendered text. Plain text
   only, with match case and whole word. Nothing here touches the pagination:
   the preview matches are painted with the CSS Custom Highlight API, and the
   editor matches with a coloured copy of the text behind the textarea (the
   same trick as highlight.js). Replace goes through the browser's own text
   insertion, so Undo takes it back in one step. */
import { $, editor, pagesEl, viewport } from './dom.js';
import { revealEditorLine } from './scrollsync.js';

var MAX_HITS = 5000;
var bar = $('#findBar');
var inFind = $('#fdFind');
var inRepl = $('#fdRepl');
var btnScope = $('#fdScope');
var btnCase = $('#fdCase');
var btnWord = $('#fdWord');
var btnPrev = $('#fdPrev');
var btnNext = $('#fdNext');
var btnOne = $('#fdReplOne');
var btnAll = $('#fdReplAll');
var btnClose = $('#fdClose');
var countEl = $('#fdCount');
var replRow = $('#fdReplRow');

var pane = editor.parentNode;
var mirror = document.createElement('pre');
mirror.id = 'editorFind';
mirror.setAttribute('aria-hidden', 'true');
pane.insertBefore(mirror, pane.firstChild);

var isOpen = false;
var lastPane = 'editor';          /* where the reader was last: 'editor' or 'preview' */
var scope = 'editor';
var matchCase = false;
var wholeWord = false;
var hits = [];                     /* editor: {s, e}; preview: Range */
var cur = -1;
var capped = false;

/* ------------------------------------------------------------ helpers ---- */
function visiblePane() {
  var sp = document.body.getAttribute('data-split');
  return sp === 'e' ? 'editor' : (sp === 'p' ? 'preview' : '');
}
function effScope() {
  return visiblePane() || scope;
}
function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function buildRe() {
  var q = inFind.value;
  if (!q) { return null; }
  var src = escRe(q);
  if (wholeWord) { src = '(?<![\\p{L}\\p{N}\\p{M}_])' + src + '(?![\\p{L}\\p{N}\\p{M}_])'; }
  try { return new RegExp(src, matchCase ? 'gu' : 'giu'); } catch (e) { return null; }
}

function allIn(text, re) {
  var out = [];
  var m;
  re.lastIndex = 0;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) { re.lastIndex++; continue; }
    out.push({ s: m.index, e: m.index + m[0].length });
    if (out.length >= MAX_HITS) { capped = true; break; }
  }
  return out;
}

/* ---------------------------------------------------------- editor side ---- */
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function paintMirror() {
  var v = editor.value;
  var out = '';
  var at = 0;
  for (var i = 0; i < hits.length; i++) {
    out += esc(v.slice(at, hits[i].s)) + '<mark' + (i === cur ? ' class="cur"' : '') + '>' + esc(v.slice(hits[i].s, hits[i].e)) + '</mark>';
    at = hits[i].e;
  }
  out += esc(v.slice(at));
  mirror.innerHTML = out + (v.charAt(v.length - 1) === '\n' ? ' ' : '');
  mirror.style.right = Math.max(0, editor.offsetWidth - editor.clientWidth) + 'px';
  mirror.scrollTop = editor.scrollTop;
}
function clearMirror() {
  pane.classList.remove('fd');
  mirror.textContent = '';
}

function lineOf(pos) {
  var n = 0;
  var v = editor.value;
  for (var i = v.indexOf('\n'); i !== -1 && i < pos; i = v.indexOf('\n', i + 1)) { n++; }
  return n;
}

function showEditorHit() {
  if (cur < 0 || !hits[cur]) { return; }
  editor.setSelectionRange(hits[cur].s, hits[cur].e);
  revealEditorLine(lineOf(hits[cur].s));
  mirror.scrollTop = editor.scrollTop;
}

function searchEditor(fromPos) {
  hits = [];
  capped = false;
  var re = buildRe();
  if (re) { hits = allIn(editor.value, re); }
  cur = -1;
  for (var i = 0; i < hits.length; i++) {
    if (hits[i].s >= fromPos) { cur = i; break; }
  }
  if (cur < 0 && hits.length) { cur = 0; }
  pane.classList.toggle('fd', hits.length > 0);
  if (hits.length) { paintMirror(); } else { mirror.textContent = ''; }
}

/* --------------------------------------------------------- preview side ---- */
var BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,figcaption,dt,dd,div';

function previewGroups() {
  var groups = [];
  var byBlock = new Map();
  var walker = document.createTreeWalker(pagesEl, NodeFilter.SHOW_TEXT, {
    acceptNode: function (n) {
      if (!n.data) { return NodeFilter.FILTER_REJECT; }
      var p = n.parentElement;
      return (p && p.closest('.rhf')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    }
  });
  var n;
  while ((n = walker.nextNode()) !== null) {
    var b = n.parentElement.closest(BLOCK) || pagesEl;
    var g = byBlock.get(b);
    if (!g) { g = []; byBlock.set(b, g); groups.push(g); }
    g.push(n);
  }
  return groups;
}

function rangeAt(nodes, s, e) {
  var r = document.createRange();
  var pos = 0;
  var gotStart = false;
  for (var i = 0; i < nodes.length; i++) {
    var len = nodes[i].data.length;
    if (!gotStart && s < pos + len) { r.setStart(nodes[i], s - pos); gotStart = true; }
    if (gotStart && e <= pos + len) { r.setEnd(nodes[i], e - pos); return r; }
    pos += len;
  }
  return null;
}

function searchPreview(keepIndex) {
  hits = [];
  capped = false;
  var re = buildRe();
  if (re) {
    var groups = previewGroups();
    for (var g = 0; g < groups.length && hits.length < MAX_HITS; g++) {
      var nodes = groups[g];
      /* line ends in running text count as spaces; the length stays the same */
      var text = nodes.map(function (x) { return x.data; }).join('').replace(/\n/g, ' ');
      var found = allIn(text, re);
      for (var k = 0; k < found.length; k++) {
        var r = rangeAt(nodes, found[k].s, found[k].e);
        if (r) { hits.push(r); }
      }
    }
  }
  if (!hits.length) { cur = -1; }
  else if (keepIndex >= 0) { cur = Math.min(keepIndex, hits.length - 1); }
  else { cur = firstVisibleHit(); }
  paintPreview();
}

/* the first hit at or below the top of the visible preview */
function firstVisibleHit() {
  var top = viewport.getBoundingClientRect().top;
  for (var i = 0; i < hits.length; i++) {
    if (hits[i].getBoundingClientRect().bottom >= top) { return i; }
  }
  return 0;
}

function paintPreview() {
  if (!window.CSS || !CSS.highlights || typeof Highlight !== 'function') { return; }
  CSS.highlights.delete('mdfind');
  CSS.highlights.delete('mdfind-cur');
  if (!hits.length) { return; }
  CSS.highlights.set('mdfind', new Highlight(...hits));
  if (cur >= 0) { CSS.highlights.set('mdfind-cur', new Highlight(hits[cur])); }
}
function clearPreview() {
  if (window.CSS && CSS.highlights) {
    CSS.highlights.delete('mdfind');
    CSS.highlights.delete('mdfind-cur');
  }
}

function showPreviewHit() {
  if (cur < 0 || !hits[cur]) { return; }
  var r = hits[cur].getBoundingClientRect();
  var v = viewport.getBoundingClientRect();
  if (r.top < v.top + 50 || r.bottom > v.bottom - 50) {
    viewport.scrollTop += (r.top + r.bottom) / 2 - (v.top + v.bottom) / 2;
  }
  if (!(window.CSS && CSS.highlights)) {
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(hits[cur]);
  }
}

/* ---------------------------------------------------------------- shared ---- */
function updateUi() {
  var sc = effScope();
  btnScope.textContent = sc === 'editor' ? 'Editor' : 'Preview';
  btnScope.title = visiblePane()
    ? 'Only the ' + sc + ' is showing'
    : 'Searching the ' + sc + '. Click to search the ' + (sc === 'editor' ? 'preview' : 'editor') + ' instead';
  btnScope.disabled = !!visiblePane();
  replRow.hidden = sc !== 'editor';
  var any = hits.length > 0;
  btnPrev.disabled = btnNext.disabled = !any;
  btnOne.disabled = btnAll.disabled = !any;
  if (!inFind.value) { countEl.textContent = ''; }
  else if (!any) { countEl.textContent = 'No results'; }
  else { countEl.textContent = (cur + 1) + ' of ' + hits.length + (capped ? '+' : ''); }
  countEl.classList.toggle('none', !!inFind.value && !any);
}

/* quiet: refresh the hits without moving the editor's selection (typing, clicking) */
function run(fromPos, keepIndex, quiet) {
  if (!isOpen) { return; }
  var sc = effScope();
  if (sc === 'editor') {
    clearPreview();
    searchEditor(fromPos == null ? editor.selectionStart : fromPos);
    if (!quiet) { showEditorHit(); }
  } else {
    clearMirror();
    searchPreview(keepIndex == null ? -1 : keepIndex);
    showPreviewHit();
  }
  updateUi();
}

function step(dir) {
  if (!hits.length) { return; }
  cur = (cur + dir + hits.length) % hits.length;
  if (effScope() === 'editor') { paintMirror(); showEditorHit(); }
  else { paintPreview(); showPreviewHit(); }
  updateUi();
}

/* -------------------------------------------------------------- replace ---- */
function insertAt(s, e, text) {
  editor.focus();
  editor.setSelectionRange(s, e);
  if (text === '') { document.execCommand('delete'); }
  else { document.execCommand('insertText', false, text); }
}

function replaceOne() {
  if (effScope() !== 'editor' || cur < 0 || !hits[cur]) { return; }
  var h = hits[cur];
  var text = inRepl.value;
  insertAt(h.s, h.e, text);
  /* the editor's input event re-ran the search quietly; now go on to the next hit */
  run(editor.selectionEnd);
  inFind.focus();
}

function replaceAll() {
  if (effScope() !== 'editor' || !hits.length) { return; }
  var re = buildRe();
  if (!re) { return; }
  var first = hits[0].s;
  var last = hits[hits.length - 1].e;
  var text = inRepl.value;
  var span = editor.value.slice(first, last).replace(re, function () { return text; });
  insertAt(first, last, span);
  inFind.focus();
}

/* ----------------------------------------------------------- open/close ---- */
export function openFind(focusReplace) {
  isOpen = true;
  scope = visiblePane() || lastPane;
  bar.hidden = false;
  var sel = '';
  if (scope === 'editor' && editor.selectionEnd > editor.selectionStart) {
    sel = editor.value.slice(editor.selectionStart, editor.selectionEnd);
  } else if (scope === 'preview') {
    sel = String(window.getSelection() || '');
  }
  if (sel && sel.indexOf('\n') < 0 && sel.length <= 200) { inFind.value = sel; }
  run();
  var target = focusReplace && effScope() === 'editor' ? inRepl : inFind;
  target.focus();
  target.select();
}

export function closeFind() {
  if (!isOpen) { return; }
  isOpen = false;
  bar.hidden = true;
  clearMirror();
  clearPreview();
  hits = [];
  cur = -1;
  if (effScope() === 'editor') {
    editor.focus();            /* the caret stays on the last match */
  }
}

export function findStep(dir) {
  if (!isOpen) { openFind(false); return; }
  step(dir);
}

export function isFindOpen() { return isOpen; }

/* called after every render: the preview was rebuilt, so its ranges are stale */
export function onRendered() {
  if (isOpen && effScope() === 'preview') {
    var keep = cur;
    searchPreview(keep);
    updateUi();
  }
}

/* ---------------------------------------------------------------- wiring ---- */
export function initFind() {
  editor.addEventListener('focus', function () {
    lastPane = 'editor';
    if (isOpen && !visiblePane() && scope !== 'editor') { scope = 'editor'; run(null, -1, true); }
  });
  viewport.addEventListener('pointerdown', function () {
    lastPane = 'preview';
    if (isOpen && !visiblePane() && scope !== 'preview') { scope = 'preview'; run(); }
  });
  editor.addEventListener('input', function () {
    if (isOpen && effScope() === 'editor') { run(editor.selectionEnd, -1, true); }
  });
  editor.addEventListener('scroll', function () { mirror.scrollTop = editor.scrollTop; }, { passive: true });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(function () { if (isOpen && effScope() === 'editor' && hits.length) { paintMirror(); } }).observe(editor);
  }

  inFind.addEventListener('input', function () { run(editor.selectionStart); });
  btnCase.addEventListener('click', function () {
    matchCase = !matchCase;
    btnCase.setAttribute('aria-pressed', String(matchCase));
    run(editor.selectionStart);
  });
  btnWord.addEventListener('click', function () {
    wholeWord = !wholeWord;
    btnWord.setAttribute('aria-pressed', String(wholeWord));
    run(editor.selectionStart);
  });
  btnScope.addEventListener('click', function () {
    scope = scope === 'editor' ? 'preview' : 'editor';
    lastPane = scope;
    run(editor.selectionStart);
  });
  btnPrev.addEventListener('click', function () { step(-1); });
  btnNext.addEventListener('click', function () { step(1); });
  btnOne.addEventListener('click', replaceOne);
  btnAll.addEventListener('click', replaceAll);
  btnClose.addEventListener('click', closeFind);

  bar.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); closeFind(); return; }
    if (e.key === 'Enter' && e.target === inFind) { e.preventDefault(); step(e.shiftKey ? -1 : 1); return; }
    if (e.key === 'Enter' && e.target === inRepl) { e.preventDefault(); replaceOne(); return; }
    if (e.key === 'F3') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  });
  /* printing or exporting must never carry the find colours */
  window.addEventListener('beforeprint', clearPreview);
  window.addEventListener('afterprint', function () { if (isOpen && effScope() === 'preview') { paintPreview(); } });
}
