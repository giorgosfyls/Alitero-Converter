/**
 * file-upload.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: the "choose a file from this computer" side. It adds no
 * markup or CSS. Drag and drop is in dropzone.js.
 *
 *   getAcceptAttribute()            -> string for <input type="file" accept="...">
 *   openFilePicker({ multiple })    -> Promise<File[]> from the system file dialog
 *   prepareFile(file)               -> Promise<metadata>: validation, real format
 *                                      detection, size check and duration
 *   prepareFiles(files)             -> Promise<[{ file, ok, metadata?, error? }]>
 *
 * openFilePicker() must run inside a click/tap handler, or the browser
 * blocks the dialog.
 */
(function () {
  'use strict';

  var Audio = window.Alitero.Audio;
  var CONFIG = Audio.CONFIG;

  /** e.g. ".mp4,.mov,...,video/mp4,audio/mpeg,..." */
  Audio.getAcceptAttribute = function getAcceptAttribute() {
    var list = [];
    Object.keys(CONFIG.inputFormats).forEach(function (ext) {
      list.push('.' + ext);
      CONFIG.inputFormats[ext].mime.forEach(function (mime) { if (list.indexOf(mime) === -1) list.push(mime); });
    });
    return list.join(',');
  };

  /**
   * Opens the system file dialog.
   * @param {{multiple?:boolean, accept?:string}} [options]
   * @returns {Promise<File[]>} empty array when the visitor cancels
   */
  Audio.openFilePicker = function openFilePicker(options) {
    options = options || {};
    return new Promise(function (resolve) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = options.accept || Audio.getAcceptAttribute();
      input.multiple = !!options.multiple;
      input.style.display = 'none';
      var done = function (files) { if (input.parentNode) input.parentNode.removeChild(input); resolve(files); };
      input.addEventListener('change', function () { done(Array.prototype.slice.call(input.files || [])); });
      input.addEventListener('cancel', function () { done([]); });
      document.body.appendChild(input);
      input.click();
    });
  };

  /**
   * Validates a chosen file and describes it.
   * @param {File} file
   * @returns {Promise<object>} same shape as getFileMetadata()
   * @throws {AudioError} INVALID_FILE | UNSUPPORTED_FORMAT | FILE_TOO_LARGE
   */
  Audio.prepareFile = function prepareFile(file) {
    return Audio.getFileMetadata(file);
  };

  /** Prepares many files; one bad file never stops the others. */
  Audio.prepareFiles = async function prepareFiles(files) {
    var out = [];
    for (var i = 0; i < files.length; i++) {
      try { out.push({ file: files[i], ok: true, metadata: await Audio.prepareFile(files[i]) }); }
      catch (error) { out.push({ file: files[i], ok: false, error: { code: error.code, message: error.message } }); }
    }
    return out;
  };
})();
