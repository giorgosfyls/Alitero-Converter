/**
 * dropzone.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: drag-and-drop (and paste) behaviour for any element you
 * choose. No markup or CSS is created: while a drag is over the element it
 * only toggles the class "is-dragover", which you can style or ignore.
 *
 *   var stop = Alitero.Audio.attachDropZone(element, {
 *     onFiles: function (files) { ... },     // array of File (audio/video only)
 *     onURL:   function (url)   { ... },     // a dragged/pasted link, e.g. YouTube
 *     onReject: function (info) { ... },     // { file, reason } for ignored files
 *     multiple: false,                       // true: pass every file, not only the first
 *     paste: true,                           // also accept Ctrl/Cmd+V of files or links
 *     strict: true                           // false: accept any file type
 *   });
 *   stop();   // removes every listener
 *
 * Dropping a file on the page OUTSIDE the zone is ignored, so the browser
 * does not navigate away and replace the page with the file.
 */
(function () {
  'use strict';

  var Audio = window.Alitero.Audio;
  var CONFIG = Audio.CONFIG;

  /** True when the drag carries files or a link (not just selected text). */
  function carriesUsefulData(event) {
    var types = event.dataTransfer && event.dataTransfer.types ? Array.prototype.slice.call(event.dataTransfer.types) : [];
    return types.indexOf('Files') !== -1 || types.indexOf('text/uri-list') !== -1 || types.indexOf('text/plain') !== -1;
  }

  /** Reads a DataTransfer into { files, url }. */
  function readTransfer(data) {
    var files = Array.prototype.slice.call((data && data.files) || []);
    var text = '';
    if (data && !files.length) {
      text = (data.getData('text/uri-list') || data.getData('text/plain') || '').split('\n')[0].trim();
    }
    return { files: files, url: /^https?:\/\//i.test(text) || /^(www\.)?(youtube\.com|youtu\.be)\//i.test(text) ? text : '' };
  }

  var globalGuard = 0;
  /** Stops the browser opening a dropped file when it misses the zone. */
  function installGlobalGuard() {
    if (globalGuard++) return function () { globalGuard--; };
    var prevent = function (event) { if (carriesUsefulData(event)) event.preventDefault(); };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return function () {
      if (--globalGuard === 0) {
        window.removeEventListener('dragover', prevent);
        window.removeEventListener('drop', prevent);
      }
    };
  }

  /**
   * @param {HTMLElement} element
   * @param {object} options  see the header of this file
   * @returns {Function} call to detach the zone
   */
  Audio.attachDropZone = function attachDropZone(element, options) {
    options = options || {};
    var depth = 0;                       // dragenter/dragleave fire for children too
    var releaseGuard = installGlobalGuard();

    /** Filters files and hands the rest to the callbacks. */
    function deliver(files, url) {
      if (files.length) {
        var accepted = [];
        files.forEach(function (file) {
          var ext = (/\.([A-Za-z0-9]+)$/.exec(file.name) || [])[1];
          var ok = options.strict === false ||
            (ext && CONFIG.inputFormats[ext.toLowerCase()]) ||
            /^(audio|video)\//.test(file.type);
          if (ok) accepted.push(file);
          else if (options.onReject) options.onReject({ file: file, reason: 'Unsupported file type: ' + file.name });
        });
        if (accepted.length && options.onFiles) options.onFiles(options.multiple ? accepted : accepted.slice(0, 1));
      } else if (url && options.onURL) {
        options.onURL(url);
      }
    }

    function onEnter(event) {
      if (!carriesUsefulData(event)) return;
      event.preventDefault();
      depth++;
      element.classList.add('is-dragover');
    }
    function onOver(event) {
      if (!carriesUsefulData(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
    function onLeave() {
      depth = Math.max(0, depth - 1);
      if (!depth) element.classList.remove('is-dragover');
    }
    function onDrop(event) {
      event.preventDefault();
      depth = 0;
      element.classList.remove('is-dragover');
      var got = readTransfer(event.dataTransfer);
      deliver(got.files, got.url);
    }
    function onPaste(event) {
      if (!event.clipboardData) return;
      var got = readTransfer(event.clipboardData);
      if (!got.files.length && !got.url) return;
      // Do not steal a normal paste into a text box unless it holds files.
      var target = event.target;
      var typing = target && /^(INPUT|TEXTAREA)$/.test(target.tagName);
      if (typing && !got.files.length) return;
      event.preventDefault();
      deliver(got.files, got.url);
    }

    element.addEventListener('dragenter', onEnter);
    element.addEventListener('dragover', onOver);
    element.addEventListener('dragleave', onLeave);
    element.addEventListener('drop', onDrop);
    if (options.paste !== false) document.addEventListener('paste', onPaste);

    return function detach() {
      element.removeEventListener('dragenter', onEnter);
      element.removeEventListener('dragover', onOver);
      element.removeEventListener('dragleave', onLeave);
      element.removeEventListener('drop', onDrop);
      document.removeEventListener('paste', onPaste);
      element.classList.remove('is-dragover');
      releaseGuard();
    };
  };
})();
