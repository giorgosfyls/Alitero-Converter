/**
 * config.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: every setting and constant of the audio converter lives
 * here, so nothing else needs editing when you tune limits or move files.
 *
 * Load order on a page (plain scripts, no ES modules, works on any host):
 *   config.js -> validator.js -> youtube.js -> downloader.js -> converter.js
 *
 * Everything is exposed under  window.Alitero.Audio
 */
(function () {
  'use strict';

  var Alitero = (window.Alitero = window.Alitero || {});
  var Audio = (Alitero.Audio = Alitero.Audio || {});

  /* -------------------------------------------------------------------
     Where the ffmpeg.wasm files are. The path is worked out from THIS
     script's own URL, so it keeps working in any sub-folder or domain.
     Expected layout:
       assets/js/audio/config.js                  (this file)
       assets/js/lib/vendor/ffmpeg/ffmpeg.js      (FFmpeg JS wrapper)
       assets/js/lib/vendor/ffmpeg/814.ffmpeg.js  (its worker; must sit beside ffmpeg.js)
       assets/js/lib/vendor/ffmpeg/ffmpeg-core.js + ffmpeg-core.wasm
     ------------------------------------------------------------------- */
  var thisScript = document.currentScript && document.currentScript.src;
  var ffmpegBase = thisScript
    ? new URL('../lib/vendor/ffmpeg/', thisScript).href
    : 'assets/js/lib/vendor/ffmpeg/';

  /** Input formats we accept. Keys are file extensions (lower case). */
  var INPUT_FORMATS = {
    mp4:  { label: 'MP4',  mime: ['video/mp4'] },
    mov:  { label: 'MOV',  mime: ['video/quicktime'] },
    mp3:  { label: 'MP3',  mime: ['audio/mpeg', 'audio/mp3'] },
    webm: { label: 'WebM', mime: ['video/webm', 'audio/webm'] },
    wav:  { label: 'WAV',  mime: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'] },
    m4a:  { label: 'M4A',  mime: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'] },
    aac:  { label: 'AAC',  mime: ['audio/aac', 'audio/x-aac', 'audio/aacp'] },
    ogg:  { label: 'OGG',  mime: ['audio/ogg', 'video/ogg', 'application/ogg'] },
    flac: { label: 'FLAC', mime: ['audio/flac', 'audio/x-flac'] }
  };

  Audio.CONFIG = {
    /** Output bitrates (kbps) the converter accepts. */
    qualities: [128, 192, 256, 320],
    defaultQuality: 192,

    /** Accepted input formats (see above). */
    inputFormats: INPUT_FORMATS,

    /**
     * Largest input file in bytes. ffmpeg.wasm runs in a 32-bit WebAssembly
     * sandbox with roughly 2 GB of memory, and the MP3 is held in memory
     * too, so 1 GiB is a safe ceiling. Files above `warnFileSize` still
     * convert but the result includes a `warnings` entry.
     */
    maxFileSize: 1024 * 1024 * 1024,
    warnFileSize: 300 * 1024 * 1024,

    /** Where the ffmpeg.wasm files are (see the note at the top). */
    ffmpeg: {
      scriptURL:    ffmpegBase + 'ffmpeg.js',
      coreURL:      ffmpegBase + 'ffmpeg-core.js',
      wasmURL:      ffmpegBase + 'ffmpeg-core.wasm',
      /** Sample rate of the MP3 (44.1 kHz works for every input). */
      sampleRate: 44100,
      /** FFmpeg is unloaded (memory freed) after this much idle time. */
      idleUnloadMs: 60 * 1000
    },

    youtube: {
      /** YouTube's official, public metadata endpoint (title, channel, thumbnail). */
      oEmbedEndpoint: 'https://www.youtube.com/oembed',
      /** Time allowed for metadata requests. */
      requestTimeoutMs: 8000,
      /**
       * OPTIONAL hook for an AUTHORIZED media source (for example your own API). Set it to  async function (info, signal) { return Blob | File | string }
       * where `info` is { videoId, canonicalUrl } and the result is the audio or
       * video file (or a same-origin / CORS-enabled URL to it). Use it only for
       * content you own or are licensed to convert (for example your own
       * uploads through your own backend). Left as null, YouTube URLs are
       * validated and described, but no media is fetched (see youtube.js).
       */
      authorizedSourceResolver: null
    },

    /** Name of the browser events fired on `window` (see the event notes below). */
    events: {
      status:   'alitero:audio:status',
      download: 'alitero:audio:download',
      progress: 'alitero:audio:progress',
      complete: 'alitero:audio:complete',
      error:    'alitero:audio:error',
      cancel:   'alitero:audio:cancel'
    },

    /** Delay before a download's temporary URL is released (ms). */
    objectUrlLifetimeMs: 60 * 1000
  };

  /**
   * One error type for the whole toolkit, so UI code can do:
   *   catch (e) { if (e.code === 'BUSY') ... }
   * Codes used: INVALID_URL, INVALID_FILE, INVALID_QUALITY, FILE_TOO_LARGE,
   * UNSUPPORTED_FORMAT, YOUTUBE_NOT_SUPPORTED (no authorized source set up),
   * NETWORK, CORS_BLOCKED, HTTP_ERROR, NOT_MEDIA, MIXED_CONTENT, BUSY, LOAD_FAILED, CONVERSION_FAILED, CANCELLED, OUT_OF_MEMORY.
   */
  function AudioError(code, message, details) {
    var error = new Error(message);
    error.name = 'AudioError';
    error.code = code;
    error.details = details || null;
    return error;
  }
  Audio.AudioError = AudioError;

  /* ---------------------------------------------------------------------
     Events shared by every module.
       status    state changes ({ state, progress, stage, filename, error })
       download  URL download progress ({ loaded, total, percent })
       progress  conversion progress ({ progress 0..1, percent, stage })
       complete  a conversion finished ({ filename, size, quality })
       error     a job failed ({ code, message })
       cancel    a job was cancelled
     Subscribe with Alitero.Audio.on(name, handler); each event is also fired
     on `window` as a CustomEvent named CONFIG.events[name].
     --------------------------------------------------------------------- */
  var bus = new EventTarget();

  /** @returns {Function} call it to unsubscribe */
  Audio.on = function on(name, handler) {
    var wrapper = function (event) { handler(event.detail); };
    handler.__wrapper = wrapper;
    bus.addEventListener(name, wrapper);
    return function () { bus.removeEventListener(name, wrapper); };
  };
  Audio.off = function off(name, handler) {
    if (handler && handler.__wrapper) bus.removeEventListener(name, handler.__wrapper);
  };
  /** Fires an event (used by the other modules). */
  Audio.emit = function emit(name, detail) {
    bus.dispatchEvent(new CustomEvent(name, { detail: detail }));
    if (Audio.CONFIG.events[name]) window.dispatchEvent(new CustomEvent(Audio.CONFIG.events[name], { detail: detail }));
  };
})();
