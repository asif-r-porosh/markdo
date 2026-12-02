/* hardbreak.js - a hard line break is written as a trailing backslash, never
   as two trailing spaces: the break stays visible in the text.

   convertHardBreaks(src, opts) is the pure rewrite. It only touches the lines
   of real paragraphs (and the text of list items and quotes): code blocks,
   HTML blocks, tables and headings are left alone because trailing spaces
   there are content. A line that ends in two or more spaces and has another
   line after it in the same paragraph gets a backslash instead of the spaces.
   opts.trimEnd: also drop trailing spaces on the last line of a paragraph
   (no break follows, so they do nothing).
   opts.skipLine: 1-based line to leave alone (the line the cursor is on).

   The editor gets the rewrite when a file is opened, when the document is
   saved, and while typing once the cursor has left the line. */
import { editor } from './dom.js';
import { buildLineMap } from './linemap.js';
import { scheduleRender } from './render.js';

var QUICK = /\S {2,}(\n|$)/;           /* cheap test: is there anything to convert at all */

export function convertHardBreaks(src, opts) {
  opts = opts || {};
  if (!src || !QUICK.test(src)) { return src; }
  var toks = buildLineMap(src);
  if (!toks) { return src; }
  var lines = src.split('\n');
  var changed = false;

  function fixText(t) {
    var body = typeof t.text === 'string' ? t.text : t.raw;     /* a list item's raw carries a stray blank line; text does not */
    if (typeof body !== 'string' || !(t.l0 >= 1)) { return; }
    var raw = body.replace(/\n+$/, '').split('\n');
    var base = t.l0 - 1, i;
    /* the token's lines must be the lines it says it is (indent and quote
       prefixes are stripped from raw, so compare the line endings only) */
    for (i = 0; i < raw.length; i++) {
      if (base + i >= lines.length) { return; }
      if (lines[base + i].replace(/\s+$/, '').slice(-raw[i].replace(/\s+$/, '').length) !==
          raw[i].replace(/\s+$/, '')) { return; }
    }
    for (i = 0; i < raw.length; i++) {
      var ln = base + i;
      if (ln + 1 === opts.skipLine) { continue; }
      var m = /^(.*\S)( {2,})$/.exec(lines[ln]);
      if (!m) { continue; }
      if (i < raw.length - 1) {
        if (/\\$/.test(m[1])) { continue; }          /* "\  " is not a break: leave as typed */
        lines[ln] = m[1] + '\\';
        changed = true;
      } else if (opts.trimEnd) {
        lines[ln] = m[1];
        changed = true;
      }
    }
  }

  function walk(list) {
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!t || t.space || t.void) { continue; }
      if (t.type === 'paragraph' || t.type === 'text') { fixText(t); }
      else if (t.type === 'list' && t.items) { walk(t.items); }
      else if ((t.type === 'list_item' || t.type === 'blockquote') && t.tokens) { walk(t.tokens); }
    }
  }
  walk(toks);
  return changed ? lines.join('\n') : src;
}

/* ------------------------------------------------ editor application ---- */
/* Replace only the part of the text that changed, through the browser's own
   edit command where possible, so Undo works and the cursor stays where it was. */
function applyToEditor(out) {
  var v = editor.value;
  var max = Math.min(v.length, out.length);
  var a = 0;
  while (a < max && v.charCodeAt(a) === out.charCodeAt(a)) { a++; }
  var b = 0;
  while (b < max - a && v.charCodeAt(v.length - 1 - b) === out.charCodeAt(out.length - 1 - b)) { b++; }
  var mid = out.slice(a, out.length - b);
  var delta = out.length - v.length;
  var s0 = editor.selectionStart, e0 = editor.selectionEnd;
  function map(p) {
    if (p <= a) { return p; }
    if (p >= v.length - b) { return p + delta; }
    return a + mid.length;
  }
  var ok = false;
  if (document.activeElement === editor && document.execCommand) {
    editor.setSelectionRange(a, v.length - b);
    try { ok = mid ? document.execCommand('insertText', false, mid) : document.execCommand('delete'); }
    catch (err) { ok = false; }
  }
  if (!ok || editor.value !== out) {
    editor.value = out;
    scheduleRender();
  }
  editor.setSelectionRange(map(s0), map(e0));
}

function lineOf(pos) {
  var n = 1, v = editor.value;
  for (var i = v.indexOf('\n'); i >= 0 && i < pos; i = v.indexOf('\n', i + 1)) { n++; }
  return n;
}

/* save: the pane shows exactly what goes into the file */
export function normalizeHardBreaks() {
  var out = convertHardBreaks(editor.value, { trimEnd: true });
  if (out !== editor.value) { applyToEditor(out); }
}

/* typing: convert once the cursor has left the line, after a short pause */
var timer = 0;
var paused = false;          /* after Undo / Redo, wait for the next real edit */
function runLive() {
  var v = editor.value;
  var skip = document.activeElement === editor ? lineOf(editor.selectionStart) : 0;
  var out = convertHardBreaks(v, { skipLine: skip });
  if (out !== v) { applyToEditor(out); }
}
function schedule() {
  clearTimeout(timer);
  if (!paused) { timer = setTimeout(runLive, 300); }
}
export function initHardBreaks() {
  editor.addEventListener('input', function (e) {
    paused = !!(e && typeof e.inputType === 'string' && e.inputType.indexOf('history') === 0);
    schedule();
  });
  ['keyup', 'mouseup', 'blur'].forEach(function (ev) { editor.addEventListener(ev, schedule); });
}
