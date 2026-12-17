# Alitero

**An all-in-one conversion hub that runs entirely in your browser.**
Pick a tool, drop in your files, get the result. Nothing is uploaded, nothing is installed.

![Home page, light theme](docs/screenshots/home-light.png)

> **Status:** in active development. The site is not deployed to its own domain yet. The **Image Converter**, **Merge PDF**, **Split PDF**, **QR Code Generator**, **ZIP Creator & Extractor** and **MP4 / Audio to MP3** are fully working today; the other tools are listed in the hub as "coming soon".

---

## Highlights

- **Tool hub, iLovePDF style**: a searchable, filterable grid of tools grouped by category (PDF, Image, Audio & Video, Developer, Archives & Ebooks).
- **Real image converter**: PNG, JPG, WebP, AVIF and BMP, with quality control, background colour for transparent images, batch conversion and one-click ZIP download.
- **100% client-side**: files are processed with the browser's Canvas API and never leave the device.
- **Zero dependencies, zero build step**: plain HTML, CSS and vanilla JavaScript. Open `index.html` and it works, even from `file://`.
- **Data-driven**: add one object to a registry and the new tool appears in the menus, the grid, the search and the footer automatically.
- **Light and dark theme** with no flash on load, remembered between visits.
- **Flat, calm design**: a warm grey-and-sapphire light theme and a deep indigo dark theme, with a deep terracotta/coral partner colour. No gradients and no glow. Roboto Flex type that scales up on big screens, a custom logo and a full favicon set (SVG, ICO, Apple touch icon, web manifest).
- **Seasonal themes that switch themselves**: Christmas (with falling snow), Easter, Halloween, Back to School and May Day change the colours, decorations and footer greeting by date, with no refresh and no server. See [Seasonal themes](#seasonal-themes).
- **Audio in the browser**: MP4, MOV, WAV, M4A, OGG, FLAC and WebM files, or a direct media link, become MP3 with FFmpeg compiled to WebAssembly.
- **Responsive and accessible**: tested from 320 px phones to 2560 px monitors (no horizontal scroll, 40 px tap targets, 1/2/4-column tool grid, search that grows with the screen), dropdown navigation on desktop, hamburger menu on mobile, keyboard-friendly search (`Ctrl/⌘ + K`), skip link, ARIA labels.
- **Fully commented code** with every concern in its own file.

## Screenshots

**Seasonal themes** (left to right, top to bottom: Christmas, Easter, Halloween, Back to School, May Day, and the default theme):

![All seasonal themes and the default theme](docs/screenshots/themes.png)

| Image Converter | Dark theme |
| :---: | :---: |
| ![Image converter](docs/screenshots/converter.png) | ![Home page, dark theme](docs/screenshots/home-dark.png) |

| Split PDF | QR Code Generator |
| :---: | :---: |
| ![Split PDF](docs/screenshots/pdf-split.png) | ![QR code generator](docs/screenshots/qr-generator.png) |

| Merge PDF | Audio & Video to MP3 |
| :---: | :---: |
| ![Merge PDF](docs/screenshots/pdf-merge.png) | ![MP3 converter](docs/screenshots/audio-converter.png) |

<img src="docs/screenshots/mobile-menu.png" alt="Mobile navigation menu" width="300">

## Merge PDF

Combine up to 30 PDFs (50 MB each, 200 MB total) into a single file, in the order you choose. Reorder by dragging rows or with the arrow buttons. Page counts are shown per file, and password-protected or damaged PDFs are flagged instead of breaking the merge. Everything runs in the browser using the MIT-licensed [pdf-lib](https://pdf-lib.js.org/), vendored in `assets/js/lib/vendor/` so the site still works offline and from `file://`.

```js
const result = await Alitero.PdfMerge.merge(files, (done, total) => {});
// result → { blob, name: 'merged.pdf', size, pageCount }
```

## Split PDF

Cut one PDF (up to 100 MB) into several files or pull out only the pages you need. Three modes: **ranges** (`1-3, 5, 8-` gives one PDF per range), **extract** (chosen pages joined into one new PDF, in the order typed) and **every N pages**. Bad input gets a clear message (out of range, backwards range, unknown characters). Results can be downloaded one by one or as a ZIP.

```js
const ranges = Alitero.PdfSplit.parseRanges('1-3, 5, 8-', pageCount);
const files = await Alitero.PdfSplit.split(file, ranges, { together: false });
// files → [{ name, blob, size, pageCount, label }]
```

## QR Code Generator

Live QR codes for **links, text, Wi-Fi networks, email and phone numbers**, with custom colours, border, four error-correction levels and sizes up to 2048 px. Download as **PNG** or as a scalable **SVG**. Text is encoded as UTF-8 (Greek, accents and emoji work), Wi-Fi special characters are escaped, and a warning appears when the colours are too similar or inverted. Built on the MIT-licensed [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), vendored locally. The output was verified by decoding the generated images with a real QR reader.

```js
const qr = Alitero.QrCode.create('https://alitero.org', 'M');
const svg = Alitero.QrCode.toSvg(qr, { size: 512, margin: 4, fg: '#000', bg: '#fff' });
```

## ZIP Creator & Extractor

One page, two modes. **Create:** add files, pick a whole folder (or drag one in) and get a ZIP with the folder structure kept, duplicate names made unique (`a.txt`, `a (2).txt`), and a choice of compression (none, normal, smallest). **Extract:** open a ZIP, browse what is inside and download single files or all of them; files are unpacked one at a time on demand, so big archives stay light. Safety limits protect the browser (500 MB archive, 1 GB unpacked, 5000 entries), and password-protected archives give a clear message. Only ZIP is supported; RAR and 7Z are not. Built on the MIT-licensed [fflate](https://github.com/101arrowz/fflate), vendored locally.

```js
const { blob } = await Alitero.ZipTool.createZip([{ name: 'docs/a.txt', file }], { level: 6 });
const zip = await Alitero.ZipTool.openZip(zipFile);   // zip.entries, zip.extract(name)
```

## MP4 / Audio to MP3

Turn a video or audio file into an MP3 at 128, 192, 256 or 320 kbps, entirely in the browser. The page accepts files (drag and drop or picker, up to 1 GB) and **direct links** to media files, shows progress with a cancel button, plays a preview and downloads the result. The conversion uses [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm), vendored in `assets/js/lib/vendor/ffmpeg/`, so no server is involved.

- **Direct links** work when the remote server allows downloads from other sites (CORS). The page checks the link first (status, content type, real file bytes, size) and gives a plain message when it cannot be used.
- **YouTube is not supported, on purpose.** A web page cannot extract the audio of a YouTube video: there is no official audio source, YouTube's media servers block cross-origin access, and its Terms of Service forbid downloading. The engine validates links, extracts the video ID and can read public details through the official oEmbed endpoint, but it never pretends to convert. Upload your own file instead.
- The engine is UI-less (`assets/js/audio/`) and documented in [`docs/AUDIO-ENGINE.md`](docs/AUDIO-ENGINE.md): API, error codes, browser notes and static-hosting setup (the `.wasm` file needs the right MIME type).

```js
const result = await Alitero.Audio.convertMediaToMP3(fileOrDirectUrl, 192, {
  onProgress: ({ percent, stage }) => {},
  onDownloadProgress: ({ percent }) => {}
});
await Alitero.Audio.downloadMP3(result.blob, result.filename);
```

## Seasonal themes

On the right dates the whole site changes its look by itself: colours (light and dark), a garland under the header, a small header button to turn it off, a greeting in the footer and light decorations (falling snow, petals, flying bats). It uses the visitor's **local date**, needs no refresh (it re-checks at midnight, when the tab comes back into view, and once a minute) and no server.

| Theme | Dates (local time) | Decoration |
| --- | --- | --- |
| Christmas | 20 Dec to 5 Jan | Green and red palette, lights, Santa hat on the logo, falling snow |
| Easter | 10 days before to 2 days after Easter Sunday | Purple pastel palette, bunting, eggs and flowers |
| Halloween | 15 Oct to 1 Nov | Orange and violet palette, lights, flying bats |
| Back to School | 15 Aug to 15 Sep | Blue and cream palette, crayon stripe, pencils and books |
| May Day | 1 May | Red palette, red band, roses |

If two ranges overlap, the higher priority wins (the only real overlap is Orthodox Easter and May Day, where May Day wins). Visitors can switch the theme off with the header button; the choice is remembered in `localStorage`. The decorations are canvas based, never block clicks, are skipped for visitors who ask for reduced motion, and are hidden when printing.

**How it is built**

| File | Role |
| --- | --- |
| `assets/js/core/themeManager.js` | Date rules, Easter calculation, theme resolver, header button, footer greeting, snow and other particles. Loaded in `<head>` so the colours are right before the first paint. |
| `assets/css/themes.css` | One block of colour tokens per theme (light and dark), garlands and the Santa hat. Loaded **last** so it overrides `base.css`. |

The manager only sets `<html data-season="...">`; the CSS does the rest. With no active holiday the attribute is removed and the default theme is untouched. Colours of the tool categories stay the same in every season, so tools keep their identity.

**Settings** (top of `themeManager.js`):

```js
var EASTER_CALENDAR = 'western';   // 'western' or 'orthodox'
var DECORATIONS = true;            // false = colours only, no falling snow or petals
```

**Try a theme without waiting for the date** (the choice lasts for the browser session):

```
index.html?themeDate=2026-12-25    pretend today is that date
index.html?theme=halloween         force a theme: christmas, easter, halloween, backtoschool, mayday
index.html?theme=off               turn seasonal themes off
```

**Add a theme:** add an object to `THEMES` in `themeManager.js` (id, priority, dates, greeting, particles) and a `:root[data-season="your-id"]` block, plus a `[data-theme="dark"]` one, to `themes.css`. The date rules are plain functions and the file can be loaded by Node, so they are easy to unit test.

## The Image Converter

| Feature | Details |
| --- | --- |
| Input formats | PNG, JPG/JPEG, WebP, GIF (first frame), BMP, AVIF (where the browser can decode it) |
| Output formats | PNG, JPG, WebP, AVIF, BMP |
| Quality | Adjustable slider for lossy formats |
| Transparency | PNG/WebP keep alpha; JPG/BMP are filled with a background colour you choose |
| Batch | Up to 20 files at once, 25 MB each, up to 100 megapixels per image |
| Download | Single files or everything as one `.zip` (duplicate names are handled: `pic.jpg`, `pic (2).jpg`) |
| Input methods | File picker, drag and drop, or paste from the clipboard |
| Browser support | Output formats are detected at runtime, so unsupported ones (for example AVIF in some browsers) are disabled with an explanation instead of failing |
| Persistence | Your last settings are remembered in `localStorage` |

### How it works

```
File ──► createImageBitmap() ──► <canvas> ──► canvas.toBlob() ──► Blob ──► download / ZIP
         (decode)                 (draw, fill   (encode; BMP uses
                                   background)   a custom encoder)
```

The engine lives in a single file, `assets/js/converters/image-converter.js`, and has no DOM code, so it can be reused by any page:

```js
const result = await Alitero.ImageConverter.convert(file, {
  format: 'webp',        // 'png' | 'jpg' | 'webp' | 'avif' | 'bmp'
  quality: 0.85,         // 0.1 – 1, used by lossy formats
  background: '#ffffff'  // used when the target format has no alpha
});

// result → { blob, name, ext, mime, width, height, size }
```

ZIP creation (store-only, with CRC-32) is a separate, dependency-free module: `Alitero.Zip.create([{ name, blob }])` returns a `Promise<Blob>`.

## Tech stack

| Layer | Choice |
| --- | --- |
| Markup | HTML5, semantic elements |
| Styling | Plain CSS with custom properties (design tokens, light/dark themes) |
| Logic | Vanilla JavaScript (ES5-style IIFEs, one global namespace: `window.Alitero`) |
| Icons | Inline SVG library (`icons.js`), no icon fonts |
| Font | [Roboto Flex](https://github.com/googlefonts/roboto-flex) variable font, hosted in `assets/fonts/` (no Google requests) |
| Image processing | Canvas API, `createImageBitmap` |
| Audio conversion | [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) (vendored, WebAssembly; the core is built with GPL components, see License) |
| PDF processing | [pdf-lib](https://pdf-lib.js.org/) (vendored, MIT) |
| QR codes | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (vendored, MIT) |
| ZIP archives | [fflate](https://github.com/101arrowz/fflate) (vendored, MIT) |
| Build tools | None |

## Getting started

No installation is required.

**Option 1: open the file.** Double-click `index.html` (all tools except the MP3 converter work this way).

**Option 2: use any static server** (recommended for development):

```bash
# Node
npx serve .

# or with VS Code: install the "Live Server" extension and click "Go Live"
```

Then visit the address printed in the terminal.

## Project structure

```
.
├── index.html               Home page: tool hub (hero, search, category tabs, grid)
├── image-converter.html     Image Converter tool page
├── pdf-merge.html           Merge PDF tool page
├── pdf-split.html           Split PDF tool page
├── qr-generator.html        QR Code Generator tool page
├── zip-tool.html            ZIP Creator & Extractor tool page
├── audio-converter.html     MP4 / Audio to MP3 tool page
├── contact.html             Contact form
├── favicon.ico, site.webmanifest   Favicon and web app manifest
├── assets/
│   ├── fonts/               Roboto Flex (variable, SIL OFL licence)
│   ├── img/                 Logo and favicon images
│   ├── css/
│   │   ├── fonts.css        Roboto Flex @font-face (self-hosted)
│   │   ├── base.css         Design tokens, dark theme, reset, type scale
│   │   ├── layout.css       Header, dropdowns, mobile menu, footer, search modal
│   │   ├── components.css   Buttons, cards, inputs, toasts
│   │   ├── home.css         Home page only
│   │   ├── tool.css         Tool pages only
│   │   ├── pdf-merge.css    Merge PDF page only
│   │   ├── pdf-split.css    Split PDF page only
│   │   ├── qr.css           QR Code Generator page only
│   │   ├── zip-tool.css     ZIP tool page only
│   │   ├── audio-converter.css  MP3 converter page only
│   │   ├── themes.css       Seasonal and holiday themes (loaded last)
│   │   └── contact.css      Contact page only
│   └── js/
│       ├── core/            Shared by every page
│       │   ├── theme-init.js    Applies the saved theme before first paint
│       │   ├── utils.js         Small helpers (escape, format bytes, toast…)
│       │   ├── tools-data.js    The central tool and category registry
│       │   ├── icons.js         SVG icon library
│       │   ├── layout.js        Builds header, footer and search modal
│       │   ├── theme.js         Light/dark toggle
│       │   ├── themeManager.js  Automatic seasonal themes (date rules, snow, button)
│       │   ├── nav.js           Dropdowns and mobile menu
│       │   ├── search-modal.js  Ctrl/⌘+K search
│       │   └── config.js        Editable settings (contact email)
│       ├── converters/
│       │   ├── image-converter.js   The image conversion engine
│       │   ├── pdf-merge.js         The PDF merge engine
│       │   ├── pdf-split.js         The PDF split engine
│       │   ├── qr-code.js           The QR code engine
│       │   └── zip-tool.js          The ZIP create / open engine
│       ├── audio/               The MP3 engine (no UI): config, validator, youtube,
│       │                        metadata, media-url, file-upload, converter, downloader, dropzone
│       ├── lib/
│       │   ├── zip.js               Tiny ZIP writer
│       │   ├── pdf-open.js          Shared PDF opener (friendly errors)
│       │   └── vendor/              Third-party libraries: pdf-lib, qrcode-generator, fflate (MIT), ffmpeg/
│       └── pages/               One script per page
│           ├── home.js
│           ├── image-converter-page.js
│           ├── pdf-merge-page.js
│           ├── pdf-split-page.js
│           ├── qr-page.js
│           ├── zip-tool-page.js
│           ├── audio-converter-page.js
│           └── contact-page.js
├── docs/                    AUDIO-ENGINE.md and the screenshots used in this README
```

Script order matters (there are no ES modules): `utils` → `tools-data` → `icons` → `layout` → `theme` → `nav` → `search-modal` → page script. In `<head>`, `theme-init.js` and `themeManager.js` come first and `themes.css` is the last stylesheet. The audio tool needs a web address (`http://` or `https://`) because the WebAssembly files cannot load from `file://`; every other page also works from `file://`.

## Adding a new tool

1. Add an entry to `TOOLS` in `assets/js/core/tools-data.js`:

   ```js
   {
     id: 'compress-image', category: 'image', status: 'live',  // 'soon' shows a "Soon" badge
     url: 'compress-image.html',
     title: 'Compress Image', tagline: 'Smaller JPG, PNG, WebP',
     description: 'Optimise images for faster loading without visible quality loss.',
     formats: 'JPG, PNG, WebP', icon: 'file-image', tone: 'teal', badge: 'IMAGE',
     keywords: 'image compress reduce size optimize jpg png webp photo'
   }
   ```

2. Create the page (copy `image-converter.html`) and its script in `assets/js/pages/`.
3. Put the processing logic in `assets/js/converters/`.

The menus, the home grid, the search results and the footer update on their own.

## Privacy

Conversions happen on your device. There are no uploads, no accounts, no analytics and no cookies. The site makes no external requests of its own: the font, icons and libraries are all hosted with it. The only network request a tool can make is the one you ask for, when you paste a direct media link into the MP3 converter.

## Contact form

The site has no backend, so the contact form validates the input and opens the visitor's own email app with a pre-filled message (`mailto:`). The destination address is set in `assets/js/core/config.js`. The page tells visitors that it will open their email app. To avoid that step (it is awkward on phones), set `formEndpoint` in the same file to a Formspree or Getform URL: the form then sends in the background and falls back to `mailto:` if the request fails. Because there is no server of our own, the form has no CAPTCHA; add server-side verification if you later move to a real form endpoint.

## Architecture

The site is **static by design**: HTML, CSS and JavaScript only, with no backend, no database and no build step, so it can be hosted anywhere (GitHub Pages, Netlify, any shared hosting). Every tool runs in the browser, using Canvas, `pdf-lib`, `fflate` or ffmpeg.wasm. A tool that cannot be done honestly in the browser (for example extracting audio from YouTube) is left out rather than faked. New tools are still one registry entry, one page and one script.

## Roadmap

- [x] Tool hub with search, categories, dropdown and mobile navigation
- [x] Light and dark theme, with a seasonal theme system
- [x] Image Converter (PNG, JPG, WebP, AVIF, BMP) with batch and ZIP
- [x] Merge PDF and Split PDF (client-side)
- [x] QR Code Generator (PNG and SVG)
- [x] ZIP Creator & Extractor
- [x] MP4 / Audio to MP3 (files and direct links, in the browser)
- [x] Contact page
- [ ] Compress and Resize Image
- [ ] PDF tools: compress, PDF to Word
- [ ] Audio and video: video to GIF, audio and video format converters
- [ ] Developer tools: JSON to CSV
- [ ] Archives and ebooks: RAR / 7Z support, EPUB to PDF
- [ ] Deploy to the Alitero.org domain

## Browser support

Current versions of Chrome, Edge, Firefox and Safari. AVIF output depends on the browser's encoder; the converter detects this and disables the option when it is not available.

## License

**Source-available, all rights reserved.** Copyright (c) 2026 Giorgos Fylakouris. You may read the code and run it locally to evaluate it. Copying, modifying, redistributing, hosting it as a website or using it commercially needs the author's written permission. See [LICENSE](LICENSE) for the full terms.

Third-party libraries keep their own licences: pdf-lib, qrcode-generator and fflate are MIT, Roboto Flex is SIL OFL, and the ffmpeg.wasm core in `assets/js/lib/vendor/ffmpeg/` is built with GPL components (see `LICENSE-NOTE.txt` in that folder before redistributing it).

## Credits

- **Giorgos Fylakouris**: creator of Alitero (concept, design, tools and code).
- **Giorgos Papadakis**: the seasonal theme system (`themeManager.js` and `themes.css`).
