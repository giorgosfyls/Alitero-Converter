/**
 * downloader.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: hand a finished MP3 Blob to the visitor, and clean up the
 * temporary browser URLs it creates. It knows nothing about conversion.
 *
 *   downloadMP3(blob, filename)  -> starts a "Save as" download
 *   createMP3URL(blob)           -> temporary URL for an <audio> preview
 *   revokeAllURLs()              -> frees every URL made here (also called by
 *                                   cleanupResources())
 *   makeFilename(name, kbps)     -> "song.mp3"-style safe name
 */
(function () {
  'use strict';

  var Audio = window.Alitero.Audio;
  var CONFIG = Audio.CONFIG;
  var AudioError = Audio.AudioError;

  /** Every URL we created and have not released yet. */
  var liveUrls = new Set();

  /**
   * Turns any text into a safe file name that ends with ".mp3".
   * Removes path and reserved characters, trims dots/spaces, caps the length.
   * @param {string} name       e.g. the source file name or a video title
   * @param {number} [kbps]     appended as "-192kbps" when given
   * @returns {string}
   */
  Audio.makeFilename = function makeFilename(name, kbps) {
    var base = String(name || '')
      .replace(/\.[A-Za-z0-9]{1,5}$/, '')            // drop the old extension
      .replace(/[\\/:*?"<>|\u0000-\u001F]/g, ' ')    // characters Windows/macOS reject
      .replace(/\s+/g, ' ')
      .replace(/^[. ]+|[. ]+$/g, '')
      .slice(0, 120);
    if (!base) base = 'audio';
    return base + (kbps ? '-' + kbps + 'kbps' : '') + '.mp3';
  };

  /**
   * Temporary URL for an <audio src> preview or a manual link.
   * It is released automatically after CONFIG.objectUrlLifetimeMs, or earlier
   * with revokeAllURLs().
   * @param {Blob} blob
   * @param {number} [lifetimeMs]
   * @returns {string}
   */
  Audio.createMP3URL = function createMP3URL(blob, lifetimeMs) {
    if (!(blob instanceof Blob)) throw AudioError('INVALID_FILE', 'downloadMP3 needs a Blob.');
    var url = URL.createObjectURL(blob);
    liveUrls.add(url);
    setTimeout(function () {
      if (liveUrls.has(url)) { URL.revokeObjectURL(url); liveUrls.delete(url); }
    }, lifetimeMs || CONFIG.objectUrlLifetimeMs);
    return url;
  };

  /**
   * Starts a browser download of an MP3.
   * @param {Blob} blob
   * @param {string} [filename] used as given (made safe and given ".mp3")
   * @returns {Promise<{filename:string, size:number}>}
   */
  Audio.downloadMP3 = async function downloadMP3(blob, filename) {
    if (!(blob instanceof Blob) || blob.size === 0) {
      throw AudioError('INVALID_FILE', 'There is no audio to download.');
    }
    var safeName = Audio.makeFilename(filename);
    // Blobs made by the converter are typed already; this covers plain Blobs.
    var typed = blob.type === 'audio/mpeg' ? blob : new Blob([blob], { type: 'audio/mpeg' });

    var url = Audio.createMP3URL(typed, 5 * 60 * 1000);
    var link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    return { filename: safeName, size: typed.size };
  };

  /** Releases every temporary URL created by this module. */
  Audio.revokeAllURLs = function revokeAllURLs() {
    liveUrls.forEach(function (url) { URL.revokeObjectURL(url); });
    liveUrls.clear();
  };
})();
