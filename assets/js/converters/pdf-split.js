/* =====================================================================
   pdf-split.js — The PDF split engine (no page / DOM code in here)
   ---------------------------------------------------------------------
   Cuts one PDF into several smaller PDFs, or pulls selected pages out
   into a new one. Runs entirely in the browser with pdf-lib.
   Needs lib/vendor/pdf-lib.min.js and lib/pdf-open.js loaded first.

   A "range" is a pair of 1-based page numbers: { from: 2, to: 4 }
   means pages 2, 3 and 4.

   Public API  (window.Alitero.PdfSplit)
     MAX_FILE_SIZE            largest file accepted, in bytes
     validateFile(file)       -> error text, or '' when fine
     inspect(file)            -> Promise<{ pageCount }>
     parseRanges(text, count) -> [{from, to}]   (throws a friendly Error)
     everyN(count, n)         -> [{from, to}]   (a range for every n pages)
     split(file, ranges, options, onProgress)
                              -> Promise<[{ name, blob, size, pageCount, label }]>
         options.together     false (default): one output file per range
                              true: all ranges are joined into ONE file
         onProgress(done, total) is called after each output file
   ===================================================================== */
(function () {
  'use strict';

  var Alitero = (window.Alitero = window.Alitero || {});
  var PdfOpen = Alitero.PdfOpen;

  var MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB

  function validateFile(file) {
    if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) return 'This is not a PDF file.';
    if (file.size === 0) return 'The file is empty.';
    if (file.size > MAX_FILE_SIZE) return 'The file is larger than ' + (MAX_FILE_SIZE / 1048576) + ' MB.';
    return '';
  }

  async function inspect(file) {
    var doc = await PdfOpen.open(file);
    return { pageCount: doc.getPageCount() };
  }

  /* ===================================================================
     Working out which pages go where
     =================================================================== */

  /**
   * Turns text such as "1-3, 5, 8-" into ranges.
   *   "5"    -> page 5 only          "2-4" -> pages 2 to 4
   *   "8-"   -> page 8 to the end    "-3"  -> the first 3 pages
   * @param {string} text
   * @param {number} pageCount  pages in the PDF (used for checks and "to the end")
   * @returns {{from:number,to:number}[]}
   */
  function parseRanges(text, pageCount) {
    var parts = String(text || '').split(/[,;\s]+/).filter(Boolean);
    if (!parts.length) throw new Error('Type the pages you want, for example 1-3, 5, 8-10.');

    return parts.map(function (part) {
      var match = /^(\d*)(-?)(\d*)$/.exec(part);
      if (!match || (!match[1] && !match[3])) {
        throw new Error('"' + part + '" is not a valid page or range. Use numbers like 5 or 2-4.');
      }
      var from, to;
      if (!match[2]) {                       // a single page: "5"
        from = to = Number(match[1]);
      } else {                               // "2-4", "8-" or "-3"
        from = match[1] ? Number(match[1]) : 1;
        to = match[3] ? Number(match[3]) : pageCount;
      }
      if (from < 1 || to < 1 || from > pageCount || to > pageCount) {
        throw new Error('"' + part + '" is outside this PDF, which has ' + pageCount + (pageCount === 1 ? ' page.' : ' pages.'));
      }
      if (from > to) throw new Error('"' + part + '" goes backwards. Write the smaller page number first.');
      return { from: from, to: to };
    });
  }

  /** A range for every n pages: 10 pages, n = 4  ->  1-4, 5-8, 9-10 */
  function everyN(pageCount, n) {
    n = Math.floor(Number(n));
    if (!(n >= 1)) throw new Error('Enter a number of pages of at least 1.');
    var ranges = [];
    for (var from = 1; from <= pageCount; from += n) {
      ranges.push({ from: from, to: Math.min(from + n - 1, pageCount) });
    }
    return ranges;
  }

  /* ===================================================================
     Splitting
     =================================================================== */

  function rangeLabel(range) {
    return range.from === range.to ? 'page ' + range.from : 'pages ' + range.from + '-' + range.to;
  }

  /** "My Report.pdf" -> "My Report" */
  function baseName(file) {
    return file.name.replace(/\.pdf$/i, '') || 'document';
  }

  /** Copies the pages of the given ranges, in order, into a new PDF. */
  async function buildPdf(source, ranges) {
    var out = await PdfOpen.lib().PDFDocument.create();
    out.setProducer('Alitero.org');
    out.setCreator('Alitero.org');

    var indices = [];
    ranges.forEach(function (range) {
      for (var page = range.from; page <= range.to; page++) indices.push(page - 1);
    });
    var pages = await out.copyPages(source, indices);
    pages.forEach(function (page) { out.addPage(page); });

    var blob = new Blob([await out.save()], { type: 'application/pdf' });
    return { blob: blob, size: blob.size, pageCount: indices.length };
  }

  async function split(file, ranges, options, onProgress) {
    options = options || {};
    if (!ranges.length) throw new Error('Choose at least one page.');

    var source = await PdfOpen.open(file);
    var base = baseName(file);

    // One output per range, or a single output holding every range.
    var groups = options.together ? [ranges] : ranges.map(function (range) { return [range]; });
    var results = [];

    for (var i = 0; i < groups.length; i++) {
      var built = await buildPdf(source, groups[i]);
      var label = groups[i].map(rangeLabel).join(', ');
      var suffix = options.together
        ? 'extracted'
        : (groups[i][0].from === groups[i][0].to ? 'page-' + groups[i][0].from : 'pages-' + groups[i][0].from + '-' + groups[i][0].to);
      results.push({
        name: base + '_' + suffix + '.pdf',
        blob: built.blob,
        size: built.size,
        pageCount: built.pageCount,
        label: label.charAt(0).toUpperCase() + label.slice(1)
      });
      if (onProgress) onProgress(i + 1, groups.length);
    }
    return results;
  }

  Alitero.PdfSplit = {
    MAX_FILE_SIZE: MAX_FILE_SIZE,
    validateFile: validateFile,
    inspect: inspect,
    parseRanges: parseRanges,
    everyN: everyN,
    split: split
  };
})();
