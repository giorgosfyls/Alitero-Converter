# Alitero Media-to-MP3 Engine

Functionality only: no HTML, CSS or UI. Plain JavaScript, no modules, no build
step, no PHP, no backend. Everything runs **in the visitor's browser** with
ffmpeg.wasm. It deploys on cPanel as static files.

**Status in one table**

| Input | Status |
|---|---|
| Uploaded file (MP4, MOV, WebM, WAV, MP3, M4A, AAC, OGG, FLAC) | Works. Tested. |
| Direct media URL (the server must allow CORS) | Works. Tested. |
| YouTube link: validation, video ID, title/channel/thumbnail | Works (public oEmbed). |
| YouTube link: audio extraction | **Not possible in a frontend-only site.** See section 6. Returns `YOUTUBE_NOT_SUPPORTED`; nothing is faked. |

## 1. Files

```
assets/js/audio/
  config.js        settings, AudioError, shared event bus (on / off / emit)
  validator.js     validateYouTubeURL, extractVideoID, validateFile, validateQuality, detectFormat
  youtube.js       getYouTubeMetadata, getAuthorizedSource, convertYouTubeToMP3
  media-url.js     validateMediaURL, getMediaURLInfo, processMediaURL (direct links)
  file-upload.js   openFilePicker, getAcceptAttribute, prepareFile(s)
  metadata.js      getFileMetadata, getMediaMetadata, formatDuration, titleFromFilename
  converter.js     convertFileToMP3, convertMediaToMP3, getConversionProgress, cancelConversion, cleanupResources
  downloader.js    downloadMP3, createMP3URL, makeFilename, revokeAllURLs
  dropzone.js      attachDropZone (drag and drop + paste, optional)
assets/js/lib/vendor/ffmpeg/   ffmpeg.js, 814.ffmpeg.js, ffmpeg-core.js, ffmpeg-core.wasm (32 MB), .htaccess
```

## 2. Install

Add before `</body>`, in this order:

```html
<script src="assets/js/audio/config.js"></script>
<script src="assets/js/audio/validator.js"></script>
<script src="assets/js/audio/youtube.js"></script>
<script src="assets/js/audio/metadata.js"></script>
<script src="assets/js/audio/downloader.js"></script>
<script src="assets/js/audio/media-url.js"></script>
<script src="assets/js/audio/file-upload.js"></script>
<script src="assets/js/audio/converter.js"></script>
<script src="assets/js/audio/dropzone.js"></script>   <!-- optional -->
```

Dependencies are vendored (ffmpeg.wasm 0.12, MIT wrapper; see section 8 for the
core's licence). The 32 MB core loads only when the first conversion starts
and is unloaded after 60 s idle. Serve the page over `http(s)`; it does not
run from `file://` (VS Code Live Server is fine).

## 3. Public API (`window.Alitero.Audio`)

| Function | Returns |
|---|---|
| `validateYouTubeURL(url)` | `{ valid, videoId, type, canonicalUrl, reason, vevo }` (sync). Accepts `watch?v=`, `youtu.be/`, `/shorts/`, `/embed/`, `/live/`, `m.` and `music.` hosts. A `vevo.com` page link is recognised (`vevo: true`) and refused. |
| `extractVideoID(url)` | the 11-character ID, or `null` |
| `getYouTubeMetadata(url)` | `Promise<{ videoId, canonicalUrl, title, author, thumbnailUrl, vevo }>`; `vevo` is true when the channel name contains "VEVO" |
| `validateMediaURL(url, {probe, signal})` | `Promise<{ valid, code, reason, url, extension, contentType, size, filename, corsOk, acceptsRanges }>`; never rejects. Sends one real request and cancels it when the headers arrive (no file data downloaded). `probe:false` checks only the text of the link. |
| `processMediaURL(url, {signal, onProgress})` | `Promise<File>`; downloads with progress `{loaded,total,percent}` |
| `getMediaMetadata(source)` | `source` = File, YouTube link or media URL; result has `kind: 'file' \| 'youtube' \| 'url'` |
| `convertFileToMP3(file, quality, options)` | `Promise<{ blob, filename, size, quality, inputFormat, durationMs, warnings }>` |
| `convertMediaToMP3(source, quality, options)` | File/Blob, direct URL (downloads, then converts) or YouTube link (see section 6) |
| `downloadMP3(blob, filename)` | `Promise<{ filename, size }>` |
| `getConversionProgress()` | `{ state, progress (0..1), percent, stage, filename, error, busy }`; states `idle, loading, downloading, converting, done, error, cancelled` |
| `cancelConversion()` | `Promise<boolean>` (also stops a running download) |
| `cleanupResources()` | `Promise<void>`: cancels, unloads ffmpeg, revokes download URLs |
| `openFilePicker({multiple})`, `getAcceptAttribute()`, `prepareFile(s)` | file chooser helpers (must run inside a click handler) |
| `attachDropZone(el, {onFiles, onURL, onReject, multiple, paste, strict})` | drag-and-drop and paste; only toggles the class `is-dragover` |

`options` for conversions: `{ onProgress(d), onDownloadProgress(d), signal, strict, title, artist }`.
`strict:false` skips the format checks and lets ffmpeg try the file.
Quality: 128, 192, 256 or 320 (default 192). Progress is real: it comes from
ffmpeg's own progress events, and download progress from bytes received.

**Events** (`Alitero.Audio.on(name, fn)`, or `window` events `alitero:audio:<name>`):
`status`, `download`, `progress`, `complete`, `error`, `cancel`.

### Error codes

Every failure is an `AudioError` with `code`, a message that is safe to show,
and `details`.

| Code | Meaning |
|---|---|
| `INVALID_URL` | not a link, or not a YouTube link where one is required |
| `INVALID_FILE` | empty, damaged, or the content is not what its name says |
| `UNSUPPORTED_FORMAT` | extension is not supported |
| `INVALID_QUALITY` | not 128/192/256/320 |
| `FILE_TOO_LARGE` | over `CONFIG.maxFileSize` (1 GiB), checked before and during download |
| `NOT_MEDIA` | a web page or other non-media content |
| `CORS_BLOCKED` | the site is reachable but does not allow reading its files |
| `HTTP_ERROR` | 4xx/5xx (`details.status`) |
| `NETWORK` | unreachable, interrupted or cut-short download |
| `MIXED_CONTENT` | `http` link on an `https` page |
| `YOUTUBE_NOT_SUPPORTED` | YouTube audio extraction (section 6) |
| `BUSY` | another job is running; only one at a time |
| `LOAD_FAILED` | ffmpeg could not load (often: page opened from `file://`) |
| `CONVERSION_FAILED` | ffmpeg failed, or the file has no audio track |
| `OUT_OF_MEMORY` | the browser ran out of memory |
| `CANCELLED` | cancelled by the user |

### Example wiring

```js
const A = Alitero.Audio;
cancelBtn.onclick = () => A.cancelConversion();
window.addEventListener('pagehide', () => A.cleanupResources());

async function run(source) {                    // a File or a link
  try {
    const r = await A.convertMediaToMP3(source, 192, {
      onDownloadProgress: d => setBar('download', d.percent),
      onProgress: d => setBar('convert', d.percent)
    });
    await A.downloadMP3(r.blob, r.filename);
  } catch (e) { showError(e.code, e.message); }
}
A.attachDropZone(dropArea, { onFiles: f => run(f[0]), onURL: u => run(u) });
```

## 4. Direct media URLs: how they behave

- A real request is made to check status, `Content-Type`, size and CORS. A web page is **never** accepted as media: it is refused by extension (`.html`, `.php`...), by `Content-Type`, and finally by the file's real bytes (a page served as `audio/wav` is still refused).
- **CORS is the main limit.** The browser may read another site's file only if that site sends `Access-Control-Allow-Origin`. Many do not (the error is `CORS_BLOCKED`, and the only fix is for the visitor to download the file and upload it). The engine cannot work around this without a server.
- `Content-Length` is readable on CORS responses; `Content-Disposition` and `Accept-Ranges` are readable only when the server exposes them. The size limit is enforced while streaming anyway.
- Redirects are followed. Cookies are not sent.

## 5. Tests that were run

Real ffmpeg.wasm in Chromium, real files created with the ffmpeg command-line tool, a local HTTP server that imitates different hosts. **99 checks, all passing.**

- Upload conversions: MP4, MOV, WebM, WAV, MP3, M4A, AAC, OGG, FLAC at 128 to 320 kbps. Output checked with ffprobe (codec, bitrate within 8 kbps, duration, 44.1 kHz).
- Direct URL conversions: WAV, MP4, M4A, a URL without extension, a server sending `application/octet-stream`, a response without `Content-Length`.
- Failures: CORS blocked, web page, page disguised as WAV, 404, 403, 500, connection refused, truncated download, `http` on https, unsupported or missing extension, file with no audio, renamed or fake files, bad quality, files over the size limit (declared and streamed).
- Cancellation during download and during conversion (button and `AbortSignal`), `BUSY` for concurrent jobs, working again after a cancel.
- Download with a safe file name; saved file verified as real MP3.
- Large input: a 25-minute WAV (48 MB) converted to a 36 MB MP3 in about 12 seconds. Inputs are mounted by reference instead of copied.
- Memory: ffmpeg is terminated on cancel, on `cleanupResources()`, on `pagehide` and after 60 s idle; download URLs are revoked. Not measured: exact heap use over time, or inputs near 1 GiB.
- YouTube: link validation, ID extraction, VEVO recognition and the honest `YOUTUBE_NOT_SUPPORTED` result. The oEmbed answer was **simulated** (the test machine had no internet), so live oEmbed was not exercised.

Not tested: Firefox, Safari, mobile browsers, real third-party servers.

## 6. YouTube URLs: what is and is not possible

**Possible without a backend**
- Validating links, extracting the ID, recognising Shorts, `youtu.be`, `music.` and Vevo-channel videos.
- Title, channel and thumbnail through the public oEmbed endpoint (`https://www.youtube.com/oembed`), which allows cross-origin requests.

**Not possible without a backend, and not provided**
1. **No official source of audio.** The YouTube IFrame Player renders playback but exposes no audio data. The YouTube Data API returns metadata, not media. Neither gives a downloadable stream.
2. **The media is not reachable from a web page.** Playback streams live on `googlevideo.com` hosts that do not send CORS headers, so a script on alitero.org cannot read them. FFmpeg.wasm cannot fetch them either: it only processes data the page already has.
3. **Terms of Service.** YouTube's terms forbid downloading content unless YouTube provides a download link. Vevo and label content is rights-managed on top of that. Getting around this (and the access controls that enforce it) is something this engine deliberately does not do.
4. Every working "YouTube to MP3" site does the extraction on its own server, which is excluded by "frontend only", and carries the legal exposure described above.

**What the engine does instead (no silent substitution)**
`convertMediaToMP3('https://youtu.be/…')` fails with `YOUTUBE_NOT_SUPPORTED` and a message telling the visitor to upload the file. The UI can still show the video's title and thumbnail from `getYouTubeMetadata()`. For videos you own, set `CONFIG.youtube.authorizedSourceResolver` to a function returning your own file; conversion then runs locally.

## 7. Browser compatibility

Needs WebAssembly, Web Workers, `fetch` streaming and `Blob`: current Chrome, Edge, Firefox and Safari 15+, on desktop. Tested in Chromium only. Phones work in principle but memory is far smaller, so keep large files for desktop. The page must be served from `http(s)`.

## 8. cPanel deployment and licence

1. Upload the site as static files, keeping the folder layout.
2. In DevTools, Network tab, confirm `ffmpeg-core.wasm` returns 200 as `application/wasm`; the bundled `.htaccess` sets this on Apache.
3. Use HTTPS. No PHP, database or cron is needed.

Licence: the ffmpeg.wasm wrapper is MIT. `ffmpeg-core.wasm` is FFmpeg built with `--enable-gpl`; see `assets/js/lib/vendor/ffmpeg/LICENSE-NOTE.txt` and get legal advice before distributing commercially.

Only convert content you own or are licensed to use.

## The page

`audio-converter.html` (+ `assets/css/audio-converter.css`, `assets/js/pages/audio-converter-page.js`) is the visible
converter. It is registered in `tools-data.js` as the live tool `mp4-to-mp3`. It supports drag and drop, the file
chooser, a direct-link box, a bitrate choice, progress with cancel, a preview player and the MP3 download.
YouTube links get an honest message asking for the file instead.
