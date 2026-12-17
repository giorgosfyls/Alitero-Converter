/**
 * converter.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: turn an audio/video FILE into an MP3, in the browser, with
 * ffmpeg.wasm (FFmpeg compiled to WebAssembly). Nothing is uploaded.
 *
 * PUBLIC API  (all on window.Alitero.Audio)
 *   convertFileToMP3(file, quality, options) -> Promise<result>
 *   (probeFile(file) is used by metadata.js for deep file inspection)
 *   getConversionProgress()               -> { state, progress, stage, ... }
 *   cancelConversion()                    -> Promise<boolean>
 *   cleanupResources()                    -> Promise<void>
 *   on(eventName, handler) / off(...)     -> subscribe to status events
 *
 * HOW IT WORKS
 *   1. The file is checked (validator.js).
 *   2. ffmpeg.wasm is loaded the FIRST time it is needed (about 32 MB; cached
 *      by the browser afterwards) and unloaded again after a minute of idle.
 *   3. The input is MOUNTED into ffmpeg's virtual disk by reference (no copy
 *      of a big file in memory) and  libmp3lame  encodes at the chosen kbps.
 *   4. The MP3 is read out as a Blob and every temporary file is deleted.
 *
 * ONE JOB AT A TIME: a second convertFileToMP3() while one is running is rejected
 * with code BUSY. This protects the browser's memory.
 */
(function () {
  'use strict';

  var Audio = window.Alitero.Audio;
  var CONFIG = Audio.CONFIG;
  var AudioError = Audio.AudioError;

  /* ---------------------------- Shared state ---------------------------- */

  var ffmpeg = null;             // the FFmpeg instance while loaded
  var loading = null;            // promise while ffmpeg.js / the core load
  var scriptPromise = null;      // promise for the <script> that defines FFmpegWASM
  var idleTimer = null;          // unloads ffmpeg when nothing happens
  var job = null;                // the running job, or null

  /** What getConversionProgress() reports. */
  var status = { state: 'idle', progress: 0, stage: '', filename: null, error: null };

  /* Events come from the shared bus in config.js. */
  var emit = Audio.emit;

  /** Updates `status` and tells listeners. */
  function setStatus(patch) {
    Object.keys(patch).forEach(function (key) { status[key] = patch[key]; });
    emit('status', Object.assign({}, status));
  }

  function reportProgress(value, stage) {
    var progress = Math.max(0, Math.min(1, value));
    // Never move backwards, and avoid event spam for tiny changes.
    if (progress < status.progress && status.state === 'converting') return;
    if (progress - status.progress < 0.005 && progress < 1 && stage === status.stage) return;
    status.progress = progress;
    if (stage) status.stage = stage;
    emit('progress', { progress: progress, percent: Math.round(progress * 100), stage: status.stage });
  }

  /* ------------------------------ Loading ffmpeg ----------------------------- */

  function loadScript(url) {
    if (window.FFmpegWASM && window.FFmpegWASM.FFmpeg) return Promise.resolve();
    if (scriptPromise) return scriptPromise;
    scriptPromise = new Promise(function (resolve, reject) {
      var tag = document.createElement('script');
      tag.src = url;
      tag.onload = function () { resolve(); };
      tag.onerror = function () { scriptPromise = null; reject(new Error('Could not load ' + url)); };
      document.head.appendChild(tag);
    });
    return scriptPromise;
  }

  /** Loads FFmpeg once and returns the instance. */
  async function getFFmpeg() {
    clearTimeout(idleTimer);
    if (ffmpeg) return ffmpeg;
    if (!loading) {
      loading = (async function () {
        try {
          await loadScript(CONFIG.ffmpeg.scriptURL);
          var instance = new window.FFmpegWASM.FFmpeg();
          instance.on('progress', function (event) {
            // `progress` is 0..1 of the input's duration.
            if (job && status.state === 'converting' && isFinite(event.progress)) {
              reportProgress(0.08 + event.progress * 0.9, 'Converting');
            }
          });
          instance.on('log', function (event) {
            if (job) job.log.push(event.message);
            if (job && job.log.length > 60) job.log.shift();
          });
          await instance.load({
            coreURL: CONFIG.ffmpeg.coreURL,
            wasmURL: CONFIG.ffmpeg.wasmURL
            // No classWorkerURL: the UMD build must start a classic worker,
            // and finds 814.ffmpeg.js next to ffmpeg.js by itself.
          });
          ffmpeg = instance;
          return instance;
        } catch (error) {
          throw AudioError('LOAD_FAILED',
            'The converter could not be loaded. It needs a normal web address (http or https), not a file opened from disk.', error);
        } finally {
          loading = null;
        }
      })();
    }
    return loading;
  }

  /** Stops the FFmpeg worker and frees its memory. */
  function unloadFFmpeg() {
    clearTimeout(idleTimer);
    if (ffmpeg) {
      try { ffmpeg.terminate(); } catch (e) { /* already gone */ }
      ffmpeg = null;
    }
  }

  function scheduleIdleUnload() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { if (!job) unloadFFmpeg(); }, CONFIG.ffmpeg.idleUnloadMs);
  }

  /** Gives ffmpeg read access to a File. Returns { path, cleanup() }. */
  async function provideInput(instance, file, extension) {
    var name = 'input.' + extension;
    var dir = '/in';
    try {
      // Preferred: mount by reference, so a big file is NOT copied into memory.
      await instance.createDir(dir);
      await instance.mount('WORKERFS', { files: [new File([file], name)] }, dir);
      return {
        path: dir + '/' + name,
        cleanup: async function () {
          try { await instance.unmount(dir); } catch (e) { /* ignore */ }
          try { await instance.deleteDir(dir); } catch (e) { /* ignore */ }
        }
      };
    } catch (mountError) {
      // Fallback: copy the file into ffmpeg's in-memory disk.
      try { await instance.deleteDir(dir); } catch (e) { /* ignore */ }
      await instance.writeFile(name, new Uint8Array(await file.arrayBuffer()));
      return { path: name, cleanup: async function () { try { await instance.deleteFile(name); } catch (e) { /* ignore */ } } };
    }
  }

  /* ------------------------------ Conversion ------------------------------ */

  /** Compact description of the last ffmpeg messages, for error details. */
  function tail(log) { return log.slice(-8).join('\n'); }

  /**
   * Converts a file to MP3.
   *
   * @param {File} file               MP4, WebM, WAV, M4A, AAC, OGG or FLAC
   * @param {number} [quality]        128 | 192 | 256 | 320 (default CONFIG.defaultQuality)
   * @param {object} [options]
   * @param {function} [options.onProgress]  called with {progress 0..1, percent, stage}
   * @param {AbortSignal} [options.signal]   abort to cancel
   * @param {boolean} [options.strict=true]   false: skip the format checks and let ffmpeg try any file
   * @param {string} [options.title]         ID3 title tag
   * @param {string} [options.artist]        ID3 artist tag
   * @returns {Promise<{blob:Blob, filename:string, size:number, quality:number, inputFormat:string, durationMs:number, warnings:string[]}>}
   * @throws {AudioError} see config.js for codes
   */
  Audio.convertFileToMP3 = function convertFileToMP3(file, quality, options) {
    return runConversion(file, quality, options || {}, null);
  };

  /**
   * The real conversion. `held` is a job token that convertMediaToMP3 already
   * took (so the lock stays closed while a URL downloads); null otherwise.
   */
  async function runConversion(file, quality, options, held) {
    var kbps = quality === undefined ? CONFIG.defaultQuality : quality;

    // One job at a time.
    var token = held;
    if (!token) {
      if (job) throw AudioError('BUSY', 'Another conversion is already running.');
      token = { cancelled: false, log: [], startedAt: Date.now() };
      job = token;
    }
    var outputName = 'output.mp3';
    var input = null;
    var check = null;
    var q = null;
    var onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    var unsubscribe = onProgress ? Audio.on('progress', onProgress) : null;
    var onAbort = function () { token.cancelled = true; Audio.cancelConversion(); };
    if (options.signal && !held) {
      if (options.signal.aborted) { job = null; if (unsubscribe) unsubscribe(); throw AudioError('CANCELLED', 'Cancelled.'); }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    status.progress = 0;
    setStatus({ state: 'loading', stage: 'Checking file', filename: file && file.name, error: null });

    try {
      // 1) Validate quality and file (the lock is already held).
      q = Audio.validateQuality(kbps);
      if (!q.valid) throw AudioError('INVALID_QUALITY', q.reason);
      check = await Audio.validateFile(file, { strict: options.strict });
      if (!check.valid) throw AudioError(check.code || 'INVALID_FILE', check.reason);
      if (token.cancelled) throw AudioError('CANCELLED', 'Cancelled.');

      // 2) Load FFmpeg on demand.
      setStatus({ stage: 'Loading converter' });
      var instance = await getFFmpeg();
      if (token.cancelled) throw AudioError('CANCELLED', 'Cancelled.');

      // 3) Give ffmpeg the input without copying it into memory when possible.
      setStatus({ state: 'converting', stage: 'Preparing' });
      reportProgress(0.03, 'Preparing');
      input = await provideInput(instance, file, check.format);
      var inputPath = input.path;
      if (token.cancelled) throw AudioError('CANCELLED', 'Cancelled.');
      reportProgress(0.08, 'Converting');

      // 4) Encode.
      var args = [
        '-i', inputPath,
        '-vn',                        // drop any video track
        '-map', '0:a:0',              // first audio stream only
        '-c:a', 'libmp3lame',
        '-b:a', q.kbps + 'k',         // constant bitrate, as asked
        '-ar', String(CONFIG.ffmpeg.sampleRate),
        '-map_metadata', '-1'
      ];
      if (options.title)  args.push('-metadata', 'title=' + String(options.title).slice(0, 200));
      if (options.artist) args.push('-metadata', 'artist=' + String(options.artist).slice(0, 200));
      args.push('-id3v2_version', '3', '-y', outputName);

      var exitCode = await instance.exec(args);
      if (token.cancelled) throw AudioError('CANCELLED', 'Cancelled.');
      if (exitCode !== 0) {
        var noAudio = token.log.some(function (line) { return /matches no streams|does not contain any stream/i.test(line); });
        throw AudioError('CONVERSION_FAILED',
          noAudio ? 'This file has no audio track.' : 'FFmpeg could not convert this file. It may be damaged or use an unsupported codec.',
          tail(token.log));
      }

      // 5) Read the MP3 out.
      reportProgress(0.99, 'Finishing');
      var data = await instance.readFile(outputName);
      if (!data || !data.length) throw AudioError('CONVERSION_FAILED', 'The conversion produced an empty file.', tail(token.log));
      var blob = new Blob([data], { type: 'audio/mpeg' });

      var result = {
        blob: blob,
        filename: Audio.makeFilename(file.name, q.kbps),
        size: blob.size,
        quality: q.kbps,
        inputFormat: check.format,
        durationMs: Date.now() - token.startedAt,
        warnings: check.warnings
      };
      reportProgress(1, 'Done');
      setStatus({ state: 'done', stage: 'Done', progress: 1 });
      emit('complete', { filename: result.filename, size: result.size, quality: result.quality });
      return result;

    } catch (caught) {
      var error = caught;
      if (token.cancelled || (caught && caught.code === 'CANCELLED')) {
        error = AudioError('CANCELLED', 'Cancelled.');
        setStatus({ state: 'cancelled', stage: 'Cancelled', error: null });
        emit('cancel', {});
      } else {
        if (!(error && error.name === 'AudioError')) {
          // Out-of-memory in WebAssembly shows up as a RangeError or an abort.
          var message = String(error && error.message || error);
          var oom = /memory|alloc|abort|OOM/i.test(message);
          error = AudioError(oom ? 'OUT_OF_MEMORY' : 'CONVERSION_FAILED',
            oom ? 'The browser ran out of memory. Try a smaller file.' : 'The conversion failed.', message);
          if (oom) unloadFFmpeg();
        }
        setStatus({ state: 'error', stage: 'Error', error: { code: error.code, message: error.message } });
        emit('error', { code: error.code, message: error.message });
      }
      throw error;

    } finally {
      // 6) Always release temporary files, listeners and the job lock.
      if (ffmpeg && !token.cancelled) {
        if (input) await input.cleanup();
        try { await ffmpeg.deleteFile(outputName); } catch (e) { /* ignore */ }
      }
      if (options.signal && !held) options.signal.removeEventListener('abort', onAbort);
      if (unsubscribe) unsubscribe();
      job = null;
      if (ffmpeg) scheduleIdleUnload();
    }
  }

  /**
   * Converts ANY supported source to MP3:
   *   - a File / Blob                -> convertFileToMP3
   *   - a direct media URL           -> downloads it in the browser (media-url.js), then converts
   *   - a YouTube URL                -> youtube.js; fails with YOUTUBE_NOT_SUPPORTED unless
   *                                      you configured your own authorized resolver
   * The one-job lock covers the download too (a second call gets BUSY), and
   * cancelConversion() / options.signal stop the download as well.
   *
   * @param {File|Blob|string} source
   * @param {number} [quality]
   * @param {object} [options] same as convertFileToMP3, plus onDownloadProgress({loaded,total,percent})
   */
  Audio.convertMediaToMP3 = async function convertMediaToMP3(source, quality, options) {
    options = options || {};
    if (source instanceof Blob) {
      return Audio.convertFileToMP3(source instanceof File ? source : new File([source], 'media'), quality, options);
    }
    if (typeof source !== 'string') throw AudioError('INVALID_FILE', 'Give a File or a link.');
    if (Audio.validateYouTubeURL(source).valid) return Audio.convertYouTubeToMP3(source, quality, options);
    if (typeof Audio.processMediaURL !== 'function') throw AudioError('LOAD_FAILED', 'media-url.js is not loaded.');

    if (job) throw AudioError('BUSY', 'Another conversion is already running.');
    var token = { cancelled: false, log: [], startedAt: Date.now(), abort: new AbortController() };
    job = token;
    var onAbort = function () { token.cancelled = true; Audio.cancelConversion(); };
    if (options.signal) {
      if (options.signal.aborted) { job = null; throw AudioError('CANCELLED', 'Cancelled.'); }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }
    status.progress = 0;
    setStatus({ state: 'downloading', stage: 'Downloading', filename: source, error: null });

    var file;
    try {
      file = await Audio.processMediaURL(source, { signal: token.abort.signal, onProgress: options.onDownloadProgress });
    } catch (caught) {
      var error = token.cancelled || (caught && caught.code === 'CANCELLED') ? AudioError('CANCELLED', 'Cancelled.') : caught;
      if (error.code === 'CANCELLED') { setStatus({ state: 'cancelled', stage: 'Cancelled' }); emit('cancel', {}); }
      else { setStatus({ state: 'error', stage: 'Error', error: { code: error.code, message: error.message } }); emit('error', { code: error.code, message: error.message }); }
      if (options.signal) options.signal.removeEventListener('abort', onAbort);
      job = null;
      throw error;
    }
    if (options.signal) options.signal.removeEventListener('abort', onAbort);
    token.abort = null;
    return runConversion(file, quality, options, token);
  };

  /**
   * Reads technical details of a file with ffmpeg (codec, bitrate, duration,
   * tags). Used by metadata.js. Takes the same one-job lock as a conversion.
   * @returns {Promise<{durationSec:?number, bitrateKbps:?number, audio:?object, video:?object, tags:object}>}
   */
  Audio.probeFile = async function probeFile(file) {
    if (job) throw AudioError('BUSY', 'Another conversion is already running.');
    var check = await Audio.validateFile(file);
    if (!check.valid) throw AudioError(check.code || 'INVALID_FILE', check.reason);
    var token = { cancelled: false, log: [], startedAt: Date.now() };
    job = token;
    var input = null;
    try {
      setStatus({ state: 'loading', stage: 'Loading converter', filename: file.name, error: null });
      var instance = await getFFmpeg();
      input = await provideInput(instance, file, check.format);
      token.log.length = 0;
      await instance.exec(['-hide_banner', '-i', input.path]);   // exits non-zero by design: no output file
      var text = token.log.join('\n');
      var out = { durationSec: null, bitrateKbps: null, audio: null, video: null, tags: {} };
      var d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)(?:,[^\n]*?bitrate:\s*(\d+)\s*kb\/s)?/.exec(text);
      if (d) {
        out.durationSec = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
        if (d[4]) out.bitrateKbps = Number(d[4]);
      }
      var au = /Stream #\d+:\d+[^:]*: Audio: ([^,\n(]+)[^\n]*?, (\d+) Hz, ([^,\n]+)/.exec(text);
      if (au) out.audio = { codec: au[1].trim(), sampleRate: Number(au[2]), channels: au[3].trim() };
      var vi = /Stream #\d+:\d+[^:]*: Video: ([^,\n(]+)[^\n]*?, (\d{2,5})x(\d{2,5})/.exec(text);
      if (vi) out.video = { codec: vi[1].trim(), width: Number(vi[2]), height: Number(vi[3]) };
      // Global tags are listed before the "Duration:" line.
      var head = text.split('Duration:')[0];
      head.split('\n').forEach(function (line) {
        var t = /^\s{2,}(title|artist|album|date|genre|album_artist)\s*:\s*(.+)$/i.exec(line);
        if (t && !(t[1].toLowerCase() in out.tags)) out.tags[t[1].toLowerCase()] = t[2].trim();
      });
      return out;
    } finally {
      if (input && ffmpeg) await input.cleanup();
      job = null;
      setStatus({ state: 'idle', stage: '', progress: 0 });
      if (ffmpeg) scheduleIdleUnload();
    }
  };

  /* ----------------------- Progress, cancel, cleanup ----------------------- */

  /**
   * Snapshot of the current job, for a progress bar.
   * @returns {{state:'idle'|'loading'|'converting'|'done'|'error'|'cancelled', progress:number, percent:number, stage:string, filename:?string, error:?{code:string,message:string}, busy:boolean}}
   */
  Audio.getConversionProgress = function getConversionProgress() {
    return {
      state: status.state,
      progress: status.progress,
      percent: Math.round(status.progress * 100),
      stage: status.stage,
      filename: status.filename,
      error: status.error,
      busy: !!job
    };
  };

  /**
   * Stops the running conversion (if any). The worker is terminated, which
   * releases its memory immediately; the next conversion reloads it quickly
   * from the browser cache.
   * @returns {Promise<boolean>} true when a job was cancelled
   */
  Audio.cancelConversion = async function cancelConversion() {
    if (!job) return false;
    job.cancelled = true;
    if (job.abort) job.abort.abort();   // stops a running URL download
    unloadFFmpeg();
    return true;
  };

  /**
   * Frees everything: cancels a running job, unloads FFmpeg and revokes all
   * temporary download URLs. Call it when the visitor leaves the tool.
   * @returns {Promise<void>}
   */
  Audio.cleanupResources = async function cleanupResources() {
    if (job) await Audio.cancelConversion();
    unloadFFmpeg();
    if (Audio.revokeAllURLs) Audio.revokeAllURLs();
    status = { state: 'idle', progress: 0, stage: '', filename: null, error: null };
  };

  /** @deprecated old name of convertFileToMP3 */
  Audio.convertToMP3 = Audio.convertFileToMP3;

  // Free memory if the visitor closes or reloads the page mid-conversion.
  window.addEventListener('pagehide', function () { unloadFFmpeg(); });
})();
