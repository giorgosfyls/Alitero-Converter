/**
 * validator.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: decide whether an INPUT is acceptable. It never converts
 * or downloads anything. Three kinds of input are checked:
 *   1. YouTube URLs         -> validateYouTubeURL(url)
 *   2. Files                -> validateFile(file)   (extension, size, and the
 *                              real format read from the file's first bytes)
 *   3. The quality setting  -> validateQuality(kbps)
 *
 * All functions return plain objects ({ valid: true|false, ... }) and never
 * throw, so they are safe to call while the user types.
 */
(function () {
  'use strict';

  var Audio = window.Alitero.Audio;
  var CONFIG = Audio.CONFIG;

  /* ---------------------------- YouTube URLs ---------------------------- */

  var VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  var YT_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'];

  /**
   * Checks a YouTube link and extracts its video ID.
   * Accepted: watch?v=ID, youtu.be/ID, /shorts/ID, /embed/ID, /live/ID, /v/ID
   * (also on m. / music. subdomains). A bare playlist link is not a video.
   *
   * @param {string} url
   * @returns {{valid:boolean, videoId:?string, type:?string, canonicalUrl:?string, reason:?string}}
   */
  Audio.validateYouTubeURL = function validateYouTubeURL(url) {
    var fail = function (reason, vevo) {
      return { valid: false, videoId: null, type: null, canonicalUrl: null, reason: reason, vevo: !!vevo };
    };

    if (typeof url !== 'string' || !url.trim()) return fail('Enter a YouTube link.');
    var text = url.trim();
    // Allow "youtube.com/watch?v=..." typed without the protocol.
    if (!/^https?:\/\//i.test(text)) text = 'https://' + text;

    var parsed;
    try { parsed = new URL(text); } catch (e) { return fail('This is not a valid link.'); }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fail('Only http(s) links are accepted.');

    var host = parsed.hostname.toLowerCase();
    var id = null;
    var type = null;

    if (host === 'youtu.be') {
      id = parsed.pathname.split('/')[1];
      type = 'short-link';
    } else if (YT_HOSTS.indexOf(host) !== -1) {
      var parts = parsed.pathname.split('/').filter(Boolean);
      if (parsed.pathname === '/watch' || parsed.pathname === '/watch/') {
        id = parsed.searchParams.get('v');
        type = 'watch';
      } else if (['shorts', 'embed', 'live', 'v'].indexOf(parts[0]) !== -1) {
        id = parts[1];
        type = parts[0];
      } else if (parts[0] === 'playlist') {
        return fail('This is a playlist link. Open one video and copy its link.');
      }
    } else if (host === 'vevo.com' || host === 'www.vevo.com') {
      // Vevo's own site: recognised, but it is not a YouTube link.
      return fail('This is a Vevo page link. Open the video on YouTube and copy that link. Vevo videos are rights-managed and cannot be converted here.', true);
    } else {
      return fail('This is not a YouTube link.');
    }

    if (!id || !VIDEO_ID.test(id)) return fail('The video ID is missing or malformed.');
    return {
      valid: true,
      videoId: id,
      type: type,
      canonicalUrl: 'https://www.youtube.com/watch?v=' + id,
      reason: null,
      vevo: false          // a YouTube link cannot show this; getYouTubeMetadata() sets it from the channel name
    };
  };

  /**
   * Returns the 11-character video ID of a YouTube link, or null.
   * @param {string} url
   * @returns {?string}
   */
  Audio.extractVideoID = function extractVideoID(url) {
    return Audio.validateYouTubeURL(url).videoId;
  };

  /* -------------------------------- Files ------------------------------- */

  /** @returns {string} lower-case extension without the dot ('' if none) */
  function extensionOf(name) {
    var match = /\.([A-Za-z0-9]+)$/.exec(name || '');
    return match ? match[1].toLowerCase() : '';
  }

  /**
   * Reads the first bytes of a file and works out what it REALLY is, so a
   * renamed or damaged file is caught early with a clear message.
   * @returns {Promise<?string>} one of CONFIG.inputFormats' keys, 'mp3', or null
   */
  async function sniffFormat(file) {
    var head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    var ascii = function (from, to) { return String.fromCharCode.apply(null, head.slice(from, to)); };

    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
    if (ascii(0, 4) === 'fLaC') return 'flac';
    if (ascii(0, 4) === 'OggS') return 'ogg';
    if (head[0] === 0x1A && head[1] === 0x45 && head[2] === 0xDF && head[3] === 0xA3) return 'webm'; // EBML (WebM/MKV)
    if (ascii(4, 8) === 'ftyp') {
      // The "major brand" tells audio-only M4A and QuickTime MOV from MP4.
      var brand = ascii(8, 12);
      return /^M4A|^M4B/.test(brand) ? 'm4a' : brand === 'qt  ' ? 'mov' : 'mp4';
    }
    if (ascii(0, 3) === 'ID3' || (head[0] === 0xFF && (head[1] & 0xE0) === 0xE0)) {
      // ADTS (AAC) frames have layer bits 00; MP3 frames do not.
      return (head[0] === 0xFF && (head[1] & 0xF6) === 0xF0) ? 'aac' : 'mp3';
    }
    return null;
  }

  /**
   * Format detected from the file's first bytes (not its name).
   * @param {Blob} file
   * @returns {Promise<?string>} 'mp4'|'mov'|'m4a'|'webm'|'wav'|'flac'|'ogg'|'aac'|'mp3' or null
   */
  Audio.detectFormat = function detectFormat(file) { return sniffFormat(file); };

  /**
   * Checks a File/Blob chosen by the user.
   * @param {File} file
   * @returns {Promise<{valid:boolean, format:?string, detected:?string, reason:?string, code:?string, warnings:string[]}>}
   */
  Audio.validateFile = async function validateFile(file, options) {
    var strict = !(options && options.strict === false);   // strict:false = only check it is a non-empty file within the size limit
    var result = { valid: false, format: null, detected: null, reason: null, code: null, warnings: [] };
    var reject = function (code, reason) { result.code = code; result.reason = reason; return result; };

    if (!file || typeof file.size !== 'number' || typeof file.slice !== 'function') {
      return reject('INVALID_FILE', 'No file was provided.');
    }
    if (file.size === 0) return reject('INVALID_FILE', 'The file is empty.');
    if (file.size > CONFIG.maxFileSize) {
      return reject('FILE_TOO_LARGE', 'The file is larger than ' + Math.round(CONFIG.maxFileSize / 1048576) + ' MB, the most a browser can convert.');
    }

    var extension = extensionOf(file.name);
    var known = CONFIG.inputFormats[extension];
    if (!strict) {
      result.valid = true;
      result.format = known ? extension : (extension || 'bin');
      return result;   // ffmpeg decides whether it can read the file
    }
    if (!known) {
      return reject('UNSUPPORTED_FORMAT', 'Unsupported file type' + (extension ? ' (.' + extension + ')' : '') +
        '. Supported: ' + Object.keys(CONFIG.inputFormats).map(function (k) { return CONFIG.inputFormats[k].label; }).join(', ') + '.');
    }

    var detected = null;
    try { detected = await sniffFormat(file); } catch (e) { /* unreadable: ffmpeg will report it */ }
    result.detected = detected;

    if (detected === null) {
      return reject('INVALID_FILE', 'This does not look like a valid ' + known.label + ' file.');
    }
    // MP4, M4A and MOV share one container family, so only flag real mismatches.
    var family = { mp4: 'mp4', m4a: 'mp4', mov: 'mp4', webm: 'webm', wav: 'wav', flac: 'flac', ogg: 'ogg', aac: 'aac', mp3: 'mp3' };
    if (family[detected] !== family[extension]) {
      return reject('INVALID_FILE', 'The file is named .' + extension + ' but its content is ' + detected.toUpperCase() + '.');
    }
    if (extension === 'mp3') {
      result.warnings.push('This is already an MP3. It will be re-encoded at the chosen bitrate, which cannot improve its quality.');
    }

    if (file.size > CONFIG.warnFileSize) {
      result.warnings.push('Large file: conversion may be slow and use a lot of memory.');
    }
    result.valid = true;
    result.format = extension;
    return result;
  };

  /* ------------------------------- Quality ------------------------------ */

  /**
   * @param {number|string} kbps one of CONFIG.qualities
   * @returns {{valid:boolean, kbps:?number, reason:?string}}
   */
  Audio.validateQuality = function validateQuality(kbps) {
    var value = Number(kbps);
    if (CONFIG.qualities.indexOf(value) === -1) {
      return { valid: false, kbps: null, reason: 'Quality must be one of ' + CONFIG.qualities.join(', ') + ' kbps.' };
    }
    return { valid: true, kbps: value, reason: null };
  };
})();
