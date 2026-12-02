/* dropopen.js - open a Markdown file by dropping it on the window.
   The drop goes through the same unsaved-changes guard as File > Open. A
   file that is not Markdown or plain text is ignored, so a stray image
   dropped on the page never replaces the document. */
import { openDroppedFile } from './document.js';

var TEXT_NAME = /\.(md|markdown|mdown|txt)$/i;
var depth = 0;                      /* dragenter / dragleave pairs: the hint stays while the pointer is over the page */

function hasFiles(e) {
  var t = e.dataTransfer && e.dataTransfer.types;
  if (!t) { return false; }
  for (var i = 0; i < t.length; i++) { if (t[i] === 'Files') { return true; } }
  return false;
}
function hint(on) { document.body.classList.toggle('dropping', on); }

window.addEventListener('dragenter', function (e) {
  if (!hasFiles(e)) { return; }
  depth++;
  hint(true);
});
window.addEventListener('dragover', function (e) {
  if (!hasFiles(e)) { return; }
  e.preventDefault();               /* without this the browser would open the file in the tab */
  e.dataTransfer.dropEffect = 'copy';
});
window.addEventListener('dragleave', function (e) {
  if (!hasFiles(e)) { return; }
  depth = Math.max(0, depth - 1);
  if (!depth) { hint(false); }
});
window.addEventListener('drop', function (e) {
  if (!hasFiles(e)) { return; }
  e.preventDefault();
  depth = 0;
  hint(false);
  var dt = e.dataTransfer;
  var file = null, item = null, i;
  for (i = 0; i < dt.files.length && !file; i++) {
    var f = dt.files[i];
    if (TEXT_NAME.test(f.name) || /^text\//.test(f.type)) { file = f; item = dt.items && dt.items[i]; }
  }
  if (!file) { return; }
  /* Chromium can hand over a handle too, so Save writes back to the same file;
     it has to be asked for while the drop event is still running */
  var handleP = (item && item.getAsFileSystemHandle) ? item.getAsFileSystemHandle().catch(function () { return null; }) : Promise.resolve(null);
  Promise.all([file.text(), handleP]).then(function (r) {
    var h = r[1] && r[1].kind === 'file' ? r[1] : null;
    openDroppedFile(r[0], h);
  }).catch(function () { /* unreadable file: nothing happens */ });
});
