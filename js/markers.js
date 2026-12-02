/* markers.js - insert page-break and line-break markers at the cursor */
import { $, editor } from './dom.js';
import { LB_TEST, PB_TEST } from './constants.js';
import { buildLineMap } from './linemap.js';
import { revealEditorLine } from './scrollsync.js';
import { scheduleRender } from './render.js';

/* ------------------------------- marker insert (shared) ----------------
   Inserts <!--pagebreak--> / <!--linebreak--> at the cursor on a line of
   its own, framed by blank lines. One implementation, two markers. */
function insertMarkerAtCursor(MARK) {
  editor.focus();
  var s = editor.selectionStart;
  var epos = editor.selectionEnd;
  if (epos > s && document.execCommand) {
    document.execCommand('delete');   /* drop the selection */
  }
  var v = editor.value;
  s = editor.selectionStart;
  epos = editor.selectionEnd;

  /* pad so the marker sits on its own line inside a blank-line frame;
     stacked linebreak markers still count one blank line each */
  var padPre = '';
  if (s > 0) {
    if (v.slice(s - 2, s) === '\n\n') { padPre = ''; }
    else if (v.charAt(s - 1) === '\n') { padPre = '\n'; }
    else { padPre = '\n\n'; }
  }
  var padPost = '';
  if (epos < v.length) {
    if (v.slice(epos, epos + 2) === '\n\n') { padPost = ''; }
    else if (v.charAt(epos) === '\n') { padPost = '\n'; }
    else { padPost = '\n\n'; }
  }
  var ins = padPre + MARK + padPost;
  var caret = s + padPre.length + MARK.length;

  /* execCommand keeps the native undo stack; fall back to direct assign */
  var ok = false;
  try { ok = document.execCommand && document.execCommand('insertText', false, ins); } catch (err) { ok = false; }
  if (!ok) {
    editor.value = v.slice(0, s) + ins + v.slice(epos);
  }
  editor.selectionStart = editor.selectionEnd = caret;
  scheduleRender();
}
export function insertPagebreak() { insertMarkerAtCursor('<!--pagebreak-->'); }
export function insertLinebreak() { insertMarkerAtCursor('<!--linebreak-->'); }
/* Undo / Redo for the Edit menu: the browser's own history for the editor,
   so it is the same stack Ctrl/Cmd+Z uses and typing, markers and Tab edits
   are all in it. */
function editorHistory(cmd) {
  editor.focus();
  try { document.execCommand(cmd); } catch (err) { /* nothing to do */ }
  scheduleRender();
}
export function editorUndo() { editorHistory('undo'); }
export function editorRedo() { editorHistory('redo'); }

/* ------------------------------------------------ marker navigation ----
   The status bar has two pairs of arrows, one for page breaks and one for
   line breaks. A marker is an HTML comment block of its own; one inside a
   code block is text, not a marker, so the lexer decides what counts. */
var COMMENT_RE = /<!--([\s\S]*?)-->/g;

export function listMarkers(src, toks) {
  var out = { pb: [], lb: [] };
  toks = toks || buildLineMap(src);
  if (!toks) { return out; }
  (function walk(list) {
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!t || t.space || t.void) { continue; }
      if (t.type === 'html' && typeof t.raw === 'string') {
        COMMENT_RE.lastIndex = 0;
        var m;
        while ((m = COMMENT_RE.exec(t.raw))) {
          var kind = PB_TEST.test(m[1]) ? 'pb' : LB_TEST.test(m[1]) ? 'lb' : null;
          var at = t.c0 + m.index;
          if (kind && src.substr(at, m[0].length) === m[0]) { out[kind].push({ start: at, end: at + m[0].length }); }
        }
      } else if (t.type === 'list' && t.items) { walk(t.items); }
      else if ((t.type === 'list_item' || t.type === 'blockquote') && t.tokens) { walk(t.tokens); }
    }
  })(toks);
  return out;
}

/* from the cursor to the next / previous marker of one kind; wraps around the document */
export function jumpMarker(kind, dir) {
  var list = listMarkers(editor.value)[kind];
  if (!list.length) { return false; }
  var pos = editor.selectionStart, hit = null, i;
  if (dir > 0) {
    for (i = 0; i < list.length && !hit; i++) { if (list[i].start > pos) { hit = list[i]; } }
    hit = hit || list[0];
  } else {
    for (i = list.length - 1; i >= 0 && !hit; i--) { if (list[i].start < pos) { hit = list[i]; } }
    hit = hit || list[list.length - 1];
  }
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(hit.start, hit.end);
  var line = editor.value.slice(0, hit.start).split('\n').length - 1;
  revealEditorLine(line);
  return true;
}

var NAV = { pb: { name: 'page break' }, lb: { name: 'line break' } };
export function updateMarkerNav(toks) {
  var found = listMarkers(editor.value, toks);
  Object.keys(NAV).forEach(function (k) {
    var n = found[k].length, nm = NAV[k].name;
    var prev = $('#' + k + 'Prev'), next = $('#' + k + 'Next'), lab = $('#' + k + 'Count');
    if (!prev || !next || !lab) { return; }
    prev.disabled = next.disabled = (n === 0);
    prev.title = 'Previous ' + nm + (n ? ' (' + n + ' in the document)' : ' (none)');
    next.title = 'Next ' + nm + (n ? ' (' + n + ' in the document)' : ' (none)');
    lab.title = n + (n === 1 ? ' ' + nm : ' ' + nm + 's');
  });
}
export function initMarkerNav() {
  Object.keys(NAV).forEach(function (k) {
    $('#' + k + 'Prev').addEventListener('click', function () { jumpMarker(k, -1); });
    $('#' + k + 'Next').addEventListener('click', function () { jumpMarker(k, 1); });
  });
}
