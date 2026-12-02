/* nativeopen.js - inside the MarkDo desktop app (Tauri), open the Markdown files macOS hands over
   (double-click a .md file, Open With, drop on the Dock icon). Rust keeps the paths until the page
   asks for them with take_opened, so a file that launched the app is not lost before the page is
   ready; later files arrive as a 'markdo-opened' event. The file goes through the same
   unsaved-changes guard as a dropped file, and Save writes back to it. In a browser
   window.__TAURI__ is absent and installNativeOpen() does nothing. */
import { nativeHandle } from './native.js';
import { openDroppedFile } from './document.js';

export function installNativeOpen(T) {
  var core = T && T.core, ev = T && T.event, fs = T && T.fs;
  if (!core || !core.invoke || !fs) { return Promise.resolve(false); }

  function take() {
    return core.invoke('take_opened').then(function (paths) {
      if (!paths || !paths.length) { return; }
      var h = nativeHandle(fs, paths[0]);       /* one document at a time: the first file wins */
      return h.getFile().then(function (f) { return f.text(); }).then(function (text) {
        openDroppedFile(text, h);
      });
    }).catch(function (e) {
      if (window.console) { console.error('open file failed', e); }
    });
  }

  if (ev && ev.listen) { ev.listen('markdo-opened', take); }
  return take().then(function () { return true; });
}
