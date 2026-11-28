/* =====================================================================
   pdf-open.js — Opens a PDF file with pdf-lib and checks that it is usable
   ---------------------------------------------------------------------
   Shared by the PDF tools (merge, split) so they all report broken or
   locked files in the same friendly way.
   Needs lib/vendor/pdf-lib.min.js to be loaded first.

   Public API  (window.Alitero.PdfOpen)
     lib()          -> the pdf-lib library (throws if it did not load)
     open(file)     -> Promise<PDFDocument>  (rejects with a friendly Error)
   ===================================================================== */
(function () {
  'use strict';

  var Alitero = (window.Alitero = window.Alitero || {});

  /** Makes sure the pdf-lib library is available. */
  function lib() {
    if (!window.PDFLib) throw new Error('The PDF library could not be loaded. Please reload the page.');
    return window.PDFLib;
  }

  /**
   * Reads a File and opens it as a PDF document.
   * pdf-lib's technical errors become short, friendly messages.
   */
  async function open(file) {
    var bytes = await file.arrayBuffer();
    var doc;
    try {
      doc = await lib().PDFDocument.load(bytes);
    } catch (error) {
      // pdf-lib reports locked files with a message that mentions "encrypted".
      if (error && /encrypted/i.test(error.message || '')) {
        throw new Error('This PDF is password-protected. Remove the password first.');
      }
      throw new Error('This PDF is damaged or not a valid PDF.');
    }
    // pdf-lib is forgiving and may "open" a broken file as an empty or
    // half-built document, where reading the pages fails or finds none.
    var pageCount = 0;
    try { pageCount = doc.getPageCount(); } catch (error) { pageCount = 0; }
    if (pageCount === 0) throw new Error('This PDF is damaged or has no pages.');
    return doc;
  }

  Alitero.PdfOpen = { lib: lib, open: open };
})();
