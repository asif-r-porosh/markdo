/* htmlexport.js - Export > HTML (BACKLOG_035).
   One .html file, nothing else needed to read it: the style (colours and type
   settings of the style chosen right now, no light/dark switching), the fonts
   (base64, only the families the document uses and only the pieces of them that
   hold characters the text needs) and the images (data: images only; an image
   with a web address becomes a text placeholder, as in DOCX). No script and no
   network: a Content-Security-Policy inside the file blocks both. The page
   flows to the window width; printing it uses the chosen page size and margins
   and honours the page-break markers. */
import { $, editor, marginSel, pageSizeSel } from './dom.js';
import { docTitle, esc } from './util.js';
import { sanitizeHtml } from './sanitize.js';
import { LB_TEST, MARGIN_PRESETS, MD, PAGE_SIZES, PB_TEST } from './constants.js';
import { fontStack } from './fonts.js';
import { pickAndSaveFile } from './export.js';

var FONTS_CSS = 'css/fonts.css';
var HTML_ACCEPT_TYPES = [{ description: 'Web page', accept: { 'text/html': ['.html'] } }];

/* the tokens the preview sets on <html>; the file gets the current values of exactly these */
var VARS = ['--paper', '--doc-text', '--doc-heading', '--doc-link', '--doc-muted',
  '--doc-quote-border', '--doc-quote-text', '--doc-code-bg', '--doc-code-border',
  '--doc-pre-bg', '--doc-pre-border', '--doc-table-border', '--doc-table-head-bg', '--doc-hr',
  '--doc-mark-bg', '--doc-mark-text',
  '--head-font', '--doc-font', '--doc-code-font', '--doc-size', '--doc-lh', '--code-scale'];

/* the document rules: the same look as the preview, written for a flowing page */
var BASE_CSS = [
  'html{background:var(--paper);-webkit-text-size-adjust:100%}',
  'body{margin:0;background:var(--paper);color:var(--doc-text);font-family:var(--doc-font);font-size:var(--doc-size);line-height:var(--doc-lh);font-weight:400;font-feature-settings:"liga" 0;overflow-wrap:break-word}',
  '.doc{max-width:46rem;margin:0 auto;padding:2.5rem 1.5rem 4rem}',
  '.doc>*{margin:0 0 var(--gap)}',
  '.doc>:last-child{margin-bottom:0}',
  'h1,h2,h3,h4,h5,h6{font-family:var(--head-font);font-weight:700;color:var(--doc-heading);line-height:1.25;letter-spacing:.012em}',
  'h1{font-size:1.85em}h2{font-size:1.45em}h3{font-size:1.22em}h4{font-size:1.08em}h5,h6{font-size:1em}',
  '.doc>h1{margin-top:.5em}.doc>h2{margin-top:.6em}.doc>h3{margin-top:.55em}.doc>h4,.doc>h5,.doc>h6{margin-top:.5em}',
  '.doc>:first-child{margin-top:0}',
  'p{orphans:2;widows:2}',
  'a{color:var(--doc-link)}',
  'ul,ol{padding-left:1.5em}li{margin:.18em 0}li>p{margin:.25em 0}',
  'blockquote{margin:0 0 var(--gap);padding:.1em 0 .1em 1em;border-left:3px solid var(--doc-quote-border);color:var(--doc-quote-text)}',
  'blockquote>*{margin:0 0 var(--gap)}blockquote>:last-child{margin-bottom:0}',
  'code{font-family:var(--doc-code-font);font-size:calc(1em * var(--code-scale,.88));line-height:1;background:var(--doc-code-bg);border:1px solid var(--doc-code-border);border-radius:.25em;padding:.05em .3em;-webkit-box-decoration-break:clone;box-decoration-break:clone}',
  'pre{background:var(--doc-pre-bg);border:1px solid var(--doc-pre-border);border-radius:6px;padding:10px 12px;overflow:auto}',
  'pre code{display:block;background:none;border:0;padding:0;font-size:calc(.95em * var(--code-scale,.88));line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}',
  '.tbl{overflow-x:auto}',
  'table{border-collapse:collapse;width:auto;max-width:100%}',
  'th,td{border:1px solid var(--doc-table-border);padding:4px 9px;text-align:left;vertical-align:top}',
  'th{background:var(--doc-table-head-bg);font-weight:600}',
  'img{max-width:100%;height:auto}',
  '.noimg{color:var(--doc-muted)}',
  'hr{border:0;border-top:1px solid var(--doc-hr)}',
  'kbd{font-family:var(--doc-code-font);font-size:calc(1em * var(--code-scale,.88));line-height:1;background:var(--doc-code-bg);border:1px solid var(--doc-table-border);border-bottom-width:2px;border-radius:.25em;padding:.05em .3em}',
  'mark{background:var(--doc-mark-bg);color:var(--doc-mark-text);padding:0 .15em;border-radius:.15em;line-height:1}',
  'del,s{color:var(--doc-muted);text-decoration-thickness:1px}',
  'ins{text-decoration-thickness:1px;text-underline-offset:.15em}',
  'sup,sub{font-size:.75em;line-height:0;position:relative;vertical-align:baseline}sup{top:-.45em}sub{bottom:-.2em}',
  '.pgbrk{height:0;margin:0}',
  '.lnbrk{height:calc(var(--doc-size) * var(--doc-lh));margin:0}'
].join('\n');

function printCss() {
  var dims = PAGE_SIZES[pageSizeSel.value] || PAGE_SIZES.A4;
  var m = MARGIN_PRESETS[marginSel.value] != null ? MARGIN_PRESETS[marginSel.value] : 20;
  return '@page{size:' + dims[0] + 'mm ' + dims[1] + 'mm;margin:' + m + 'mm}\n' +
    '@media print{html,body{background:var(--paper);-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '.doc{max-width:none;padding:0}.pgbrk{break-after:page}' +
    'pre,blockquote,table,img{break-inside:avoid}h1,h2,h3,h4,h5,h6{break-after:avoid}}';
}

/* ------------------------------------------------------------ fonts ---- */
function stackFamilies(stack) {
  return String(stack || '').split(',').map(function (s) { return s.trim().replace(/^["']|["']$/g, ''); })
    .filter(Boolean);
}
function descriptor(body, name) {
  var m = body.match(new RegExp('(?:^|[;\\s])' + name + '\\s*:\\s*([^;]+)'));
  return m ? m[1].trim() : '';
}
/* every @font-face of css/fonts.css as { family, style, weight, range, url } */
function parseFaces(css, base) {
  var out = [], re = /@font-face\s*\{([^}]*)\}/g, m;
  while ((m = re.exec(css))) {
    var b = m[1];
    var u = b.match(/url\(\s*['"]?([^'")]+\.woff2)['"]?\s*\)/);
    if (!u) { continue; }
    out.push({
      family: descriptor(b, 'font-family').replace(/^["']|["']$/g, ''),
      style: descriptor(b, 'font-style') || 'normal',
      weight: descriptor(b, 'font-weight') || '400',
      range: descriptor(b, 'unicode-range'),
      url: new URL(u[1], base).href
    });
  }
  return out;
}
/* does any used character fall inside a unicode-range value? (no range = always) */
function rangeHit(range, used) {
  if (!range) { return true; }
  var parts = range.split(','), i, j;
  for (i = 0; i < parts.length; i++) {
    var t = parts[i].trim().replace(/^U\+/i, '');
    var lo, hi;
    if (t.indexOf('?') >= 0) { lo = parseInt(t.replace(/\?/g, '0'), 16); hi = parseInt(t.replace(/\?/g, 'F'), 16); }
    else if (t.indexOf('-') >= 0) { lo = parseInt(t.split('-')[0], 16); hi = parseInt(t.split('-')[1], 16); }
    else { lo = hi = parseInt(t, 16); }
    for (j = 0; j < used.length; j++) { if (used[j] >= lo && used[j] <= hi) { return true; } }
  }
  return false;
}
function toBase64(buf) {
  var u = new Uint8Array(buf), s = '', i, n = 0x8000;
  for (i = 0; i < u.length; i += n) { s += String.fromCharCode.apply(null, u.subarray(i, i + n)); }
  return btoa(s);
}
/* @font-face rules, with the font data inline, for the families the three stacks name */
function fontCss(stacks, text, hasItalic) {
  var want = {};
  stacks.forEach(function (s) { stackFamilies(s).forEach(function (f) { want[f] = true; }); });
  var used = [], seen = {};
  Array.from(text).forEach(function (ch) {
    var c = ch.codePointAt(0);
    if (!seen[c]) { seen[c] = true; used.push(c); }
  });
  var base = new URL(FONTS_CSS, location.href);
  return fetch(FONTS_CSS).then(function (r) {
    if (!r.ok) { throw new Error('fonts.css ' + r.status); }
    return r.text();
  }).then(function (css) {
    var faces = parseFaces(css, base).filter(function (f) {
      return want[f.family] && (hasItalic || f.style !== 'italic') && rangeHit(f.range, used);
    });
    return Promise.all(faces.map(function (f) {
      return fetch(f.url).then(function (r) {
        if (!r.ok) { throw new Error(f.url + ' ' + r.status); }
        return r.arrayBuffer();
      }).then(function (buf) {
        return '@font-face{font-family:"' + f.family + '";font-style:' + f.style + ';font-weight:' + f.weight +
          ';font-display:block;src:url(data:font/woff2;base64,' + toBase64(buf) + ') format("woff2")' +
          (f.range ? ';unicode-range:' + f.range : '') + '}';
      });
    }));
  }).then(function (rules) { return rules.join('\n'); });
}

/* ------------------------------------------------------------- body ---- */
function slug(s) {
  return s.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '').replace(/^-+|-+$/g, '') || 'section';
}
function bodyHtml(dom) {
  var doc = dom.body.ownerDocument;
  function mk(tag, cls) { var e = doc.createElement(tag); if (cls) { e.className = cls; } return e; }
  /* page-break and line-break comments become markers; every other comment goes */
  var walker = doc.createTreeWalker(dom.body, NodeFilter.SHOW_COMMENT), cs = [];
  while (walker.nextNode()) { cs.push(walker.currentNode); }
  cs.forEach(function (c) {
    var t = c.textContent || '';
    if (PB_TEST.test(t)) { c.parentNode.replaceChild(mk('div', 'pgbrk'), c); }
    else if (LB_TEST.test(t)) { c.parentNode.replaceChild(mk('div', 'lnbrk'), c); }
    else { c.parentNode.removeChild(c); }
  });
  /* images: data: images stay, anything else is named in text (the file makes no requests) */
  Array.prototype.forEach.call(dom.body.querySelectorAll('img'), function (img) {
    if (/^data:image\//i.test(img.getAttribute('src') || '')) { img.removeAttribute('srcset'); return; }
    var s = mk('span', 'noimg');
    s.textContent = '[image' + (img.getAttribute('alt') ? ': ' + img.getAttribute('alt') : '') + ']';
    img.parentNode.replaceChild(s, img);
  });
  /* headings get anchors, so a #link in the text lands on them */
  var ids = {};
  Array.prototype.forEach.call(dom.body.querySelectorAll('h1,h2,h3,h4,h5,h6'), function (h) {
    var id = h.id || slug(h.textContent || ''), n = 0, base = id;
    while (ids[id]) { n++; id = base + '-' + n; }
    ids[id] = true;
    h.id = id;
  });
  /* wide tables scroll inside their own box instead of widening the page */
  Array.prototype.forEach.call(dom.body.children, function (el) {
    if (el.tagName === 'TABLE') {
      var w = mk('div', 'tbl');
      el.parentNode.replaceChild(w, el);
      w.appendChild(el);
    }
  });
  return dom.body.innerHTML;
}

export function htmlSaveName() {
  return docTitle(editor.value, 'markdown-document').replace(/\.md$/i, '') + '.html';
}

/* the whole file as text (exported so the tests can look at it) */
export function buildHtml() {
  if (!MD) { return Promise.reject(new Error('markdown renderer not loaded')); }
  var html = sanitizeHtml(MD.parse(editor.value, { gfm: true, breaks: false, async: false }));
  var dom = new DOMParser().parseFromString(html, 'text/html');
  var body = bodyHtml(dom);
  var title = docTitle(editor.value, 'markdown-document').replace(/\.md$/i, '');
  var cs = getComputedStyle(document.documentElement);
  var vars = VARS.map(function (n) { return n + ':' + cs.getPropertyValue(n).trim() + ';'; }).join('') + '--gap:13px;';
  var stacks = [cs.getPropertyValue('--head-font'), cs.getPropertyValue('--doc-font'), cs.getPropertyValue('--doc-code-font')];
  var hasItalic = !!dom.body.querySelector('em,i,cite,dfn,var,address');
  return fontCss(stacks, dom.body.textContent + title, hasItalic).then(function (fonts) {
    return '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; style-src \'unsafe-inline\'">\n' +
      '<title>' + esc(title) + '</title>\n<style>\n' + fonts + '\n:root{' + vars + '}\n' + BASE_CSS + '\n' + printCss() + '\n</style>\n</head>\n' +
      '<body>\n<main class="doc">\n' + body + '\n</main>\n</body>\n</html>\n';
  });
}

export function exportHtml() {
  var btn = $('#htmlBtn');               /* the Export > HTML menu item */
  if (btn) { btn.disabled = true; }
  return buildHtml()
    .then(function (text) {
      return pickAndSaveFile(new Blob([text], { type: 'text/html' }), htmlSaveName(), HTML_ACCEPT_TYPES);
    })
    .catch(function (e) {
      window.alert('HTML export failed: ' + ((e && e.message) || e));
    })
    .then(function () { if (btn) { btn.disabled = false; } });
}
