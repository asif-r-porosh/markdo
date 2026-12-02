/* editorview.js - how the editing pane looks: font, size and background.
   These are reader preferences, like the View layout: they live in this
   browser's storage and never travel inside a .md. They change the editor
   only; the document's own fonts, the preview and the PDF stay as they are. */
import { $, editor } from './dom.js';
import { fillEditorFontSelect, fontStack, resolveFont } from './fonts.js';
import { scheduleMeasure } from './scrollsync.js';

var LS_EDVIEW = 'mdpdf.editorview';
var DEFAULTS = { font: 'geistmono', size: '13.5', bg: 'default' };

var fontSel = $('#edFont');
var sizeSel = $('#edSize');
var bgSel = $('#edBg');
fillEditorFontSelect(fontSel);

function valid(sel, v) {
  for (var i = 0; i < sel.options.length; i++) { if (sel.options[i].value === v) { return true; } }
  return false;
}

function read() {
  var o = null;
  try { o = JSON.parse(localStorage.getItem(LS_EDVIEW) || 'null'); } catch (e) { /* ignore */ }
  o = (o && typeof o === 'object') ? o : {};
  var font = resolveFont(o.font);
  return {
    font: valid(fontSel, font) ? font : DEFAULTS.font,
    size: valid(sizeSel, o.size) ? o.size : DEFAULTS.size,
    bg: valid(bgSel, o.bg) ? o.bg : DEFAULTS.bg
  };
}

function apply(cfg) {
  var rs = document.documentElement.style;
  var stack = fontStack(cfg.font) || fontStack(DEFAULTS.font);
  rs.setProperty('--editor-font', stack);
  rs.setProperty('--editor-size', cfg.size + 'px');
  document.body.setAttribute('data-edbg', cfg.bg);
  scheduleMeasure();                    /* wrapping and line heights changed: the scroll map must follow */
  /* a bundled face may still be on its way; measure again when it lands */
  if (document.fonts && document.fonts.load) {
    document.fonts.load('16px ' + stack.split(',')[0].trim()).then(scheduleMeasure).catch(function () { /* ignore */ });
  }
}

function fromControls() { return { font: fontSel.value, size: sizeSel.value, bg: bgSel.value }; }
function save() {
  try { localStorage.setItem(LS_EDVIEW, JSON.stringify(fromControls())); } catch (e) { /* storage unavailable */ }
}

export function initEditorView() {
  var cfg = read();
  fontSel.value = cfg.font;
  sizeSel.value = cfg.size;
  bgSel.value = cfg.bg;
  apply(cfg);
  [fontSel, sizeSel, bgSel].forEach(function (s) {
    s.addEventListener('change', function () { apply(fromControls()); save(); });
  });
}
