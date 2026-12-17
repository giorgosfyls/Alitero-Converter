/**
 * media-url.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: use a DIRECT link to a media file (for example
 * https://example.com/song.wav). The file is fetched by the visitor's own
 * browser, then handed to the converter. Nothing passes through a server.
 *
 *   validateMediaURL(url)        -> checks the link AND asks the server what it
 *                                   really is (status, type, size, CORS)
 *   getMediaURLInfo(url)         -> same answer; name for readers of metadata.js
 *   processMediaURL(url, opts)   -> downloads it and returns a File
 *
 * IMPORTANT LIMIT: a browser may read a file from another website only if
 * that website allows it with CORS headers (Access-Control-Allow-Origin).
 * Many sites do not. For those the error is CORS_BLOCKED and the only fix is
 * for the visitor to download the file and upload it. A normal web page
 * (HTML) is never treated as media: it fails with NOT_MEDIA.
 *
 * Error codes: INVALID_URL, MIXED_CONTENT, UNSUPPORTED_FORMAT, NOT_MEDIA,
 * CORS_BLOCKED, HTTP_ERROR, NETWORK, FILE_TOO_LARGE, CANCELLED.
 */
(function () {
  'use strict';

  var Audio = window.Alitero.Audio;
  var CONFIG = Audio.CONFIG;
  var AudioError = Audio.AudioError;

  var PAGE_EXTENSIONS = ['html', 'htm', 'php', 'asp', 'aspx', 'jsp', 'xhtml', 'shtml', 'cgi'];
  /** Content types and the extension they map to. */
  var TYPE_TO_EXTENSION = {
    'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
    'audio/vnd.wave': 'wav', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac',
    'audio/x-aac': 'aac', 'audio/aacp': 'aac', 'audio/ogg': 'ogg', 'application/ogg': 'ogg', 'audio/flac': 'flac',
    'audio/x-flac': 'flac', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/webm': 'webm', 'video/quicktime': 'mov',
    'video/ogg': 'ogg'
  };
  var GENERIC_TYPES = ['application/octet-stream', 'binary/octet-stream', 'application/x-binary', ''];

  function extensionOfPath(pathname) {
    var m = /\.([A-Za-z0-9]{1,5})$/.exec(pathname);
    return m ? m[1].toLowerCase() : '';
  }

  /** Describes an HTTP status in plain words. */
  function httpMessage(status) {
    if (status === 401 || status === 403) return 'The server refused access to this file (HTTP ' + status + ').';
    if (status === 404 || status === 410) return 'The file was not found (HTTP ' + status + ').';
    if (status === 429) return 'The server says there are too many requests (HTTP 429). Try again later.';
    if (status >= 500) return 'The server has a problem (HTTP ' + status + '). Try again later.';
    return 'The server answered with HTTP ' + status + '.';
  }

  /** Checks the URL text only. Returns { url, extension } or throws. */
  function parse(raw) {
    if (typeof raw !== 'string' || !raw.trim()) throw AudioError('INVALID_URL', 'Enter a link to a media file.');
    var url;
    try { url = new URL(raw.trim()); } catch (e) { throw AudioError('INVALID_URL', 'This is not a valid link.'); }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw AudioError('INVALID_URL', 'Only http(s) links are accepted.');
    if (Audio.validateYouTubeURL(url.href).valid) {
      throw AudioError('NOT_MEDIA', 'This is a YouTube page, not a media file. See the YouTube notes in docs/AUDIO-ENGINE.md.');
    }
    // Browsers silently block http files on an https page (except localhost).
    var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
    if (window.location.protocol === 'https:' && url.protocol === 'http:' && !local) {
      throw AudioError('MIXED_CONTENT', 'This link uses http, which a secure page cannot load. Use the https version of the link.');
    }
    var extension = extensionOfPath(url.pathname);
    if (extension && PAGE_EXTENSIONS.indexOf(extension) !== -1) {
      throw AudioError('NOT_MEDIA', 'This looks like a web page, not a media file.');
    }
    if (extension && !CONFIG.inputFormats[extension]) {
      throw AudioError('UNSUPPORTED_FORMAT', 'Unsupported file type (.' + extension + '). Supported: ' +
        Object.keys(CONFIG.inputFormats).join(', ') + '.');
    }
    return { url: url, extension: extension };
  }

  /**
   * Starts the request and checks the answer. Resolves with the live Response
   * (body NOT read yet) and what we learned. The caller must read or cancel it.
   */
  async function open(raw, signal) {
    var parsed = parse(raw);
    var response;
    try {
      response = await fetch(parsed.url.href, { signal: signal, credentials: 'omit', redirect: 'follow', cache: 'no-store' });
    } catch (error) {
      if (signal && signal.aborted) throw AudioError('CANCELLED', 'Cancelled.');
      // fetch() gives the same TypeError for "blocked by CORS" and "no network".
      // A no-cors request succeeds (as an opaque answer) only if the server is reachable,
      // which tells the two apart.
      var reachable = false;
      try {
        var probe = new AbortController();
        var pr = await fetch(parsed.url.href, { mode: 'no-cors', signal: probe.signal, credentials: 'omit', cache: 'no-store' });
        reachable = !!pr; probe.abort();
      } catch (e2) { reachable = false; }
      if (reachable) {
        throw AudioError('CORS_BLOCKED',
          'This website does not allow other sites to read its files (CORS). Download the file and upload it here instead.', error);
      }
      throw AudioError('NETWORK', 'The file could not be reached. Check the link and your connection.', error);
    }

    if (!response.ok) {
      try { response.body && response.body.cancel(); } catch (e) { /* ignore */ }
      throw AudioError('HTTP_ERROR', httpMessage(response.status), { status: response.status });
    }

    var type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    var isMediaType = /^(audio|video)\//.test(type) || type === 'application/ogg';
    var isGeneric = GENERIC_TYPES.indexOf(type) !== -1;
    if (!isMediaType && !isGeneric) {
      try { response.body && response.body.cancel(); } catch (e) { /* ignore */ }
      throw AudioError('NOT_MEDIA', 'This link is not a media file (the server says it is "' + type + '").');
    }

    var length = Number(response.headers.get('content-length'));
    var size = isFinite(length) && length > 0 ? length : null;
    if (size !== null && size > CONFIG.maxFileSize) {
      try { response.body && response.body.cancel(); } catch (e) { /* ignore */ }
      throw AudioError('FILE_TOO_LARGE', 'The file is ' + Math.round(size / 1048576) + ' MB; the limit is ' + Math.round(CONFIG.maxFileSize / 1048576) + ' MB.');
    }

    var disposition = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(response.headers.get('content-disposition') || '');
    var name = '';
    try { name = disposition ? decodeURIComponent(disposition[1]) : decodeURIComponent(parsed.url.pathname.split('/').pop() || ''); } catch (e) { name = ''; }

    return {
      response: response,
      info: {
        valid: true, code: null, reason: null, url: parsed.url.href,
        extension: parsed.extension || TYPE_TO_EXTENSION[type] || '',
        contentType: type, size: size, filename: name, corsOk: true,
        acceptsRanges: /bytes/i.test(response.headers.get('accept-ranges') || '')
      }
    };
  }

  /**
   * Checks a direct media link. Never throws: always resolves an object.
   * It performs a real request but cancels it as soon as the headers arrive,
   * so no file data is downloaded.
   *
   * @param {string} url
   * @param {{signal?:AbortSignal, probe?:boolean}} [options]  probe:false = check the text of the link only
   * @returns {Promise<{valid:boolean, code:?string, reason:?string, url:?string, extension:string, contentType:?string, size:?number, filename:string, corsOk:?boolean, acceptsRanges:?boolean}>}
   */
  Audio.validateMediaURL = async function validateMediaURL(url, options) {
    options = options || {};
    var blank = { valid: false, code: null, reason: null, url: null, extension: '', contentType: null, size: null, filename: '', corsOk: null, acceptsRanges: null };
    try {
      if (options.probe === false) {
        var p = parse(url);
        return Object.assign(blank, { valid: true, url: p.url.href, extension: p.extension });
      }
      var opened = await open(url, options.signal);
      try { opened.response.body && opened.response.body.cancel(); } catch (e) { /* ignore */ }
      return opened.info;
    } catch (error) {
      blank.code = error.code || 'NETWORK';
      blank.reason = error.message;
      if (error.code === 'CORS_BLOCKED') blank.corsOk = false;
      return blank;
    }
  };

  /** Same answer as validateMediaURL, named for metadata use. */
  Audio.getMediaURLInfo = function getMediaURLInfo(url, options) { return Audio.validateMediaURL(url, options); };

  /**
   * Downloads a direct media link into a File (in memory, in the browser).
   *
   * @param {string} url
   * @param {{signal?:AbortSignal, onProgress?:function}} [options]
   *        onProgress receives { loaded, total (or null), percent (or null) }
   * @returns {Promise<File>} named with the real extension, ready for convertFileToMP3
   * @throws {AudioError} see the list in the header of this file
   */
  Audio.processMediaURL = async function processMediaURL(url, options) {
    options = options || {};
    var opened = await open(url, options.signal);
    var info = opened.info;
    var reader = opened.response.body.getReader();
    var chunks = [];
    var loaded = 0;
    var lastPercent = -1;
    var report = function () {
      var percent = info.size ? Math.min(100, Math.floor((loaded / info.size) * 100)) : null;
      if (percent === lastPercent && percent !== null) return;
      lastPercent = percent;
      var detail = { loaded: loaded, total: info.size, percent: percent };
      if (options.onProgress) options.onProgress(detail);
      Audio.emit('download', detail);
    };

    try {
      report();
      for (;;) {
        var step = await reader.read();
        if (step.done) break;
        chunks.push(step.value);
        loaded += step.value.length;
        if (loaded > CONFIG.maxFileSize) {
          reader.cancel();
          throw AudioError('FILE_TOO_LARGE', 'The file is larger than ' + Math.round(CONFIG.maxFileSize / 1048576) + ' MB.');
        }
        report();
      }
    } catch (error) {
      chunks = null;                                   // release memory at once
      if (error && error.name === 'AudioError') throw error;
      if (options.signal && options.signal.aborted) throw AudioError('CANCELLED', 'Cancelled.');
      throw AudioError('NETWORK', 'The download was interrupted.', error);
    }
    if (info.size && loaded < info.size) {
      chunks = null;
      throw AudioError('NETWORK', 'The download stopped early (' + loaded + ' of ' + info.size + ' bytes).');
    }
    if (loaded === 0) throw AudioError('NOT_MEDIA', 'The link returned an empty file.');

    var blob = new Blob(chunks, { type: info.contentType || 'application/octet-stream' });
    chunks = null;

    // The server's word is not enough: check the real bytes, so a web page
    // served with a wrong content type is still refused.
    var detected = await Audio.detectFormat(blob);
    if (!detected) throw AudioError('NOT_MEDIA', 'The link does not point to a supported audio or video file.');

    var base = (info.filename || 'media').replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'media';
    return new File([blob], base + '.' + detected, { type: blob.type });
  };
})();
