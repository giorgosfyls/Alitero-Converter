/**
 * metadata.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: describe a FILE before converting it (name, real format,
 * size, duration, and with `deep: true` codec, bitrate and tags), plus small
 * helpers for presenting durations and titles. YouTube metadata lives in
 * youtube.js (getYouTubeMetadata).
 *
 *   getFileMetadata(file, { deep })  -> Promise<metadata>
 *   formatDuration(seconds)          -> "3:25" / "1:02:03"
 *   titleFromFilename(name)          -> "My song" (nice display title)
 *
 * Fast path (default): the browser's own <audio>/<video> reads the duration,
 * no WebAssembly needed. `deep: true` loads ffmpeg.wasm (see converter.js)
 * for the technical details and works for files the browser cannot play.
 */
(function () {
  'use strict';

  var Audio = window.Alitero.Audio;
  var CONFIG = Audio.CONFIG;
  var AudioError = Audio.AudioError;

  /** "3:25" or "1:02:03" for a number of seconds; "" when unknown. */
  Audio.formatDuration = function formatDuration(seconds) {
    if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return '';
    var total = Math.round(seconds);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return h ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
  };

  /** "my_song-final.wav" -> "my song-final" */
  Audio.titleFromFilename = function titleFromFilename(name) {
    return String(name || '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  };

  /**
   * Describes ANY source: a File, a YouTube link or a direct media URL.
   * @param {File|Blob|string} source
   * @returns {Promise<object>} always has `kind`: 'file' | 'youtube' | 'url'
   */
  Audio.getMediaMetadata = async function getMediaMetadata(source, options) {
    if (source instanceof Blob) {
      var file = source instanceof File ? source : new File([source], 'media');
      return Object.assign({ kind: 'file' }, await Audio.getFileMetadata(file, options));
    }
    if (typeof source !== 'string') throw AudioError('INVALID_FILE', 'Give a File or a link.');
    if (Audio.validateYouTubeURL(source).valid) {
      return Object.assign({ kind: 'youtube' }, await Audio.getYouTubeMetadata(source, options));
    }
    var info = await Audio.validateMediaURL(source, options);
    if (!info.valid) throw AudioError(info.code || 'INVALID_URL', info.reason);
    return Object.assign({ kind: 'url' }, info, { title: Audio.titleFromFilename(info.filename) });
  };

  /** Asks the browser for the duration of a media file. Resolves null on failure. */
  function browserDuration(file, isVideo) {
    return new Promise(function (resolve) {
      var element = document.createElement(isVideo ? 'video' : 'audio');
      var url = URL.createObjectURL(file);
      var finish = function (value) {
        clearTimeout(timer);
        element.removeAttribute('src');
        element.load();
        URL.revokeObjectURL(url);
        resolve(value);
      };
      var timer = setTimeout(function () { finish(null); }, 6000);
      element.preload = 'metadata';
      element.onloadedmetadata = function () {
        finish(isFinite(element.duration) && element.duration > 0 ? element.duration : null);
      };
      element.onerror = function () { finish(null); };
      element.src = url;
    });
  }

  /**
   * Describes a file.
   * @param {File} file
   * @param {{deep?:boolean}} [options]
   * @returns {Promise<{name:string, title:string, size:number, format:string, detected:?string, mime:string, durationSec:?number, duration:string, warnings:string[], deep:?object}>}
   * @throws {AudioError} when the file is not acceptable (same codes as validateFile)
   */
  Audio.getFileMetadata = async function getFileMetadata(file, options) {
    var check = await Audio.validateFile(file);
    if (!check.valid) throw AudioError(check.code || 'INVALID_FILE', check.reason);

    var isVideo = ['mp4', 'mov', 'webm'].indexOf(check.format) !== -1;
    var durationSec = await browserDuration(file, isVideo);
    var deep = null;

    if (options && options.deep) {
      deep = await Audio.probeFile(file);
      if (deep.durationSec) durationSec = deep.durationSec;
    }

    return {
      name: file.name,
      title: (deep && deep.tags.title) || Audio.titleFromFilename(file.name),
      size: file.size,
      format: check.format,
      detected: check.detected,
      mime: file.type || (CONFIG.inputFormats[check.format].mime[0]),
      durationSec: durationSec,
      duration: Audio.formatDuration(durationSec),
      warnings: check.warnings,
      deep: deep
    };
  };
})();
