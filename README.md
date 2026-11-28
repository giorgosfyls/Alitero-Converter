# Alitero

**An all-in-one conversion hub that runs entirely in your browser.**
Pick a tool, drop in your files, get the result. Nothing is uploaded, nothing is installed.

![Home page, light theme](docs/screenshots/home-light.png)

> **Status:** in active development. The site is not deployed to its own domain yet. The **Image Converter**, **Merge PDF**, **Split PDF**, **QR Code Generator** and **ZIP Creator & Extractor** are fully working today; the other tools are listed in the hub as "coming soon".

---

## Highlights

- **Tool hub, iLovePDF style**: a searchable, filterable grid of tools grouped by category (PDF, Image, Audio & Video, Developer, Archives & Ebooks).
- **Real image converter**: PNG, JPG, WebP, AVIF and BMP, with quality control, background colour for transparent images, batch conversion and one-click ZIP download.
- **100% client-side**: files are processed with the browser's Canvas API and never leave the device.
- **Zero dependencies, zero build step**: plain HTML, CSS and vanilla JavaScript. Open `index.html` and it works, even from `file://`.
- **Data-driven**: add one object to a registry and the new tool appears in the menus, the grid, the search and the footer automatically.
- **Light and dark theme** with no flash on load, remembered between visits.
- **Modern look**: violet-to-blue aurora palette, animated tool cards with a sliding call-to-action button, large readable Roboto Flex type that scales up on big screens, a custom logo and a full favicon set (SVG, ICO, Apple touch icon, web manifest).
- **Responsive and accessible**: tested from 320 px phones to 2560 px monitors (no horizontal scroll, 40 px tap targets, 1/2/3-column tool grid, search that grows with the screen), dropdown navigation on desktop, hamburger menu on mobile, keyboard-friendly search (`Ctrl/⌘ + K`), skip link, ARIA labels.
- **Fully commented code** with every concern in its own file.

## Screenshots

| Image Converter | Dark theme |
| :---: | :---: |
| ![Image converter with finished conversions](docs/screenshots/converter.png) | ![Home page, dark theme](docs/screenshots/home-dark.png) |

| Split PDF | QR Code Generator |
| :---: | :---: |
| ![Split PDF results](docs/screenshots/pdf-split.png) | ![QR code generator](docs/screenshots/qr-generator.png) |

| Merge PDF | Mobile menu |
| :---: | :---: |
| ![Merge PDF with three files](docs/screenshots/pdf-merge.png) | <img src="docs/screenshots/mobile-menu.png" alt="Mobile navigation menu" width="300"> |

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
| PDF processing | [pdf-lib](https://pdf-lib.js.org/) (vendored, MIT) |
| QR codes | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (vendored, MIT) |
| ZIP archives | [fflate](https://github.com/101arrowz/fflate) (vendored, MIT) |
| Build tools | None |

## Getting started

No installation is required.

**Option 1: open the file.** Double-click `index.html`.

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
│   │   └── contact.css      Contact page only
│   └── js/
│       ├── core/            Shared by every page
│       │   ├── theme-init.js    Applies the saved theme before first paint
│       │   ├── utils.js         Small helpers (escape, format bytes, toast…)
│       │   ├── tools-data.js    The central tool and category registry
│       │   ├── icons.js         SVG icon library
│       │   ├── layout.js        Builds header, footer and search modal
│       │   ├── theme.js         Light/dark toggle
│       │   ├── nav.js           Dropdowns and mobile menu
│       │   ├── search-modal.js  Ctrl/⌘+K search
│       │   └── config.js        Editable settings (contact email)
│       ├── converters/
│       │   ├── image-converter.js   The image conversion engine
│       │   ├── pdf-merge.js         The PDF merge engine
│       │   ├── pdf-split.js         The PDF split engine
│       │   ├── qr-code.js           The QR code engine
│       │   └── zip-tool.js          The ZIP create / open engine
│       ├── lib/
│       │   ├── zip.js               Tiny ZIP writer
│       │   ├── pdf-open.js          Shared PDF opener (friendly errors)
│       │   └── vendor/              Third-party libraries (MIT): pdf-lib, qrcode-generator, fflate
│       └── pages/               One script per page
│           ├── home.js
│           ├── image-converter-page.js
│           ├── pdf-merge-page.js
│           ├── pdf-split-page.js
│           ├── qr-page.js
│           ├── zip-tool-page.js
│           └── contact-page.js
└── docs/screenshots/        Images used in this README
```

Script order matters (there are no ES modules, so that the site works from `file://`): `utils` → `tools-data` → `icons` → `layout` → `theme` → `nav` → `search-modal` → page script.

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

Conversions happen on your device. There are no uploads, no accounts, no analytics and no cookies. The site makes no external requests at all: the font, icons and libraries are all hosted with it.

## Contact form

The site has no backend, so the contact form validates the input and opens the visitor's own email app with a pre-filled message (`mailto:`). The destination address is set in `assets/js/core/config.js`. The page tells visitors that it will open their email app. To avoid that step (it is awkward on phones), set `formEndpoint` in the same file to a Formspree or Getform URL: the form then sends in the background and falls back to `mailto:` if the request fails. Because there is no server of our own, the form has no CAPTCHA; add server-side verification if you later move to a real form endpoint.

## Architecture plan

The front end stays static. Image tools run in the browser, as they do today. Tools that cannot run client-side (PDF, audio and video processing and similar) will be handled by a **PHP backend** behind a small API, which the existing tool pages will call. Nothing in the current front end has to change for this: each new tool is still one registry entry, one page and one script.

## Roadmap

- [x] Tool hub with search, categories, dropdown and mobile navigation
- [x] Light and dark theme
- [x] Image Converter (PNG, JPG, WebP, AVIF, BMP) with batch and ZIP
- [x] Contact page
- [ ] Compress and Resize Image
- [ ] PHP backend for the server-side tools
- [x] Merge PDF (client-side)
- [x] Split PDF (client-side)
- [x] QR Code Generator (PNG and SVG)
- [ ] PDF tools: compress, PDF to Word
- [ ] Audio and video: MP4 to MP3, video to GIF, converters
- [ ] Developer tools: JSON to CSV
- [x] ZIP Creator & Extractor
- [ ] Archives and ebooks: RAR / 7Z support, EPUB to PDF
- [ ] Deploy to the Alitero.org domain

## Browser support

Current versions of Chrome, Edge, Firefox and Safari. AVIF output depends on the browser's encoder; the converter detects this and disables the option when it is not available.

## License

Released under the [MIT License](LICENSE).
