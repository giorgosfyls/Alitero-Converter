/**
 * youtube.js  (Alitero audio tools)
 * ---------------------------------------------------------------------------
 * RESPONSIBILITY: everything that touches a YouTube link, and nothing else.
 *
 *   getYouTubeMetadata(url)     title / channel / thumbnail from YouTube's
 *                               official public oEmbed endpoint.
 *   convertYouTubeToMP3(url, q) converts audio from your authorized resolver.
 *   getAuthorizedSource(url)    returns the media File from that resolver.
 *
 * WHAT IT DOES NOT DO
 *   A browser page cannot read YouTube's media streams (cross-origin
 *   blocking), and YouTube's Terms of Service forbid downloading content
 *   without a download link provided by YouTube. So this module never
 *   extracts streams from YouTube. The only media route is
 *   CONFIG.youtube.authorizedSourceResolver: your own function (for example
 *   one that returns a file you own or are licensed to convert). Without it,
 *   convertYouTubeToMP3() fails with YOUTUBE_NOT_SUPPORTED and the UI should
 *   offer the file-upload path.
 *
 * No part of this module bypasses DRM, authentication or access controls.
 */
(function () {
  'use strict';

  var Audio = window.Alitero.Audio;
  var CONFIG = Audio.CONFIG;
  var AudioError = Audio.AudioError;

  /** fetch() with a timeout and an optional outer AbortSignal. */
  async function timedFetch(url, signal, timeoutMs) {
    var controller = new AbortController();
    var timer = timeoutMs ? setTimeout(function () { controller.abort(); }, timeoutMs) : null;
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', function () { controller.abort(); }, { once: true });
    }
    try {
      return await fetch(url, { signal: controller.signal, credentials: 'same-origin' });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Describes a video with public oEmbed data (title, channel, thumbnail).
   * It says nothing about whether the video may be converted.
   *
   * @param {string} url  a YouTube link
   * @param {{signal?:AbortSignal}} [options]
   * @returns {Promise<{videoId:string, canonicalUrl:string, title:string, author:string, thumbnailUrl:string, vevo:boolean}>}
   * @throws {AudioError} INVALID_URL | NETWORK
   */
  Audio.getYouTubeMetadata = async function getYouTubeMetadata(url, options) {
    var check = Audio.validateYouTubeURL(url);
    if (!check.valid) throw AudioError('INVALID_URL', check.reason);
    var signal = options && options.signal;

    var info;
    try {
      var endpoint = CONFIG.youtube.oEmbedEndpoint + '?format=json&url=' + encodeURIComponent(check.canonicalUrl);
      var response = await fetch(endpoint, { signal: signal, credentials: 'omit' });
      if (response.status === 404 || response.status === 401 || response.status === 400) {
        throw AudioError('INVALID_URL', 'This video does not exist, is private, or cannot be embedded.');
      }
      if (!response.ok) throw AudioError('NETWORK', 'YouTube answered with status ' + response.status + '.');
      info = await response.json();
    } catch (error) {
      if (error && error.name === 'AudioError') throw error;
      throw AudioError('NETWORK', 'Could not reach YouTube. Check your connection and try again.', error);
    }

    return {
      videoId: check.videoId,
      canonicalUrl: check.canonicalUrl,
      title: String(info.title || ''),
      author: String(info.author_name || ''),
      thumbnailUrl: String(info.thumbnail_url || ''),
      vevo: /vevo/i.test(String(info.author_name || ''))   // Vevo channels are rights-managed
    };
  };

  /** Bare Blob -> File with a sensible name, so validation can read the extension. */
  function toFile(blob, videoId, fallbackName) {
    if (blob instanceof File) return blob;
    var type = blob.type || '';
    var ext = /webm/.test(type) ? 'webm' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' :
              /flac/.test(type) ? 'flac' : /aac/.test(type) ? 'aac' : /mpeg|mp3/.test(type) ? 'mp3' :
              /quicktime/.test(type) ? 'mov' : /m4a|x-m4a|audio\/mp4/.test(type) ? 'm4a' : 'mp4';
    return new File([blob], fallbackName || ('youtube-' + videoId + '.' + ext), { type: type });
  }

  /**
   * Returns the media File for a YouTube link from the authorized resolver
   * only (see the header of this file).
   *
   * @param {string} url
   * @param {{signal?:AbortSignal}} [options]
   * @returns {Promise<File>} ready for Alitero.Audio.convertFileToMP3()
   * @throws {AudioError} INVALID_URL | YOUTUBE_NOT_SUPPORTED | NETWORK | CANCELLED
   */
  Audio.getAuthorizedSource = async function getAuthorizedSource(url, options) {
    var check = Audio.validateYouTubeURL(url);
    if (!check.valid) throw AudioError('INVALID_URL', check.reason);
    var signal = options && options.signal;
    var notSupported = AudioError(
      'YOUTUBE_NOT_SUPPORTED',
      'Alitero cannot download audio from YouTube links. Upload the audio or video file instead (MP4, MOV, WebM, WAV, MP3, M4A, AAC, OGG or FLAC).'
    );

    // The only route: a resolver supplied by the site owner.
    var resolver = CONFIG.youtube.authorizedSourceResolver;
    if (typeof resolver === 'function') {
      var result;
      try {
        result = await resolver({ videoId: check.videoId, canonicalUrl: check.canonicalUrl }, signal);
      } catch (error) {
        if (signal && signal.aborted) throw AudioError('CANCELLED', 'Cancelled.');
        throw AudioError('NETWORK', 'The authorized source failed: ' + (error && error.message ? error.message : error), error);
      }
      if (typeof result === 'string') {
        var viaUrl = await timedFetch(result, signal, 0);
        if (!viaUrl.ok) throw AudioError('NETWORK', 'The authorized source answered with status ' + viaUrl.status + '.');
        result = await viaUrl.blob();
      }
      if (!(result instanceof Blob)) throw AudioError('INVALID_FILE', 'The authorized source must return a Blob, a File or a URL.');
      return toFile(result, check.videoId);
    }

    throw notSupported;
  };

  /**
   * Validate a YouTube link, fetch its media from the authorized source and
   * convert it to MP3, in one call. Needs converter.js.
   *
   * @param {string} url
   * @param {number} [quality]  128 | 192 | 256 | 320
   * @param {object} [options]  same as convertFileToMP3's options (onProgress, signal, title, artist)
   * @returns {Promise<object>} same result object as convertFileToMP3
   */
  Audio.convertYouTubeToMP3 = async function convertYouTubeToMP3(url, quality, options) {
    var source = await Audio.getAuthorizedSource(url, options);
    return Audio.convertFileToMP3(source, quality, options);
  };
})();
