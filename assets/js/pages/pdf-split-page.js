/* =====================================================================
   pdf-split-page.js — The Split PDF page
   ---------------------------------------------------------------------
   Everything the visitor sees and clicks on pdf-split.html.
   The actual splitting is done by converters/pdf-split.js.

   Flow:   choose a PDF -> pick a mode -> Split PDF
           -> download each file, or everything as one ZIP.

   Modes
     ranges   each range you type becomes its own PDF   ("1-3, 5")
     extract  the pages you type are joined into ONE PDF
     every    a new PDF for every N pages
   ===================================================================== */
(function () {
  'use strict';

  var A = window.Alitero;
  var PS = A.PdfSplit;
  var esc = A.escapeHtml;

  function $(id) { return document.getElementById(id); }

  var els = {
    workspace: $('workspace'),
    dropZone: $('drop-zone'),
    chooseButton: $('choose-files'),
    fileInput: $('file-input'),
    notice: $('notice'),
    stageUpload: $('stage-upload'),
    stageReady: $('stage-ready'),
    fileList: $('file-list'),
    clearAll: $('clear-all'),
    modeGroup: $('mode-group'),
    rangesField: $('ranges-field'),
    rangesInput: $('ranges-input'),
    rangesHint: $('ranges-hint'),
    rangesError: $('ranges-error'),
    everyField: $('every-field'),
    everyInput: $('every-input'),
    everyHint: $('every-hint'),
    everyError: $('every-error'),
    progress: $('progress'),
    progressBar: $('progress-bar'),
    progressText: $('progress-text'),
    splitButton: $('split-button'),
    results: $('results-bar'),
    resultsSummary: $('results-summary'),
    downloadAll: $('download-all'),
    downloadAllLabel: $('download-all-label'),
    resultList: $('result-list')
  };

  var MODES = [
    { id: 'ranges',  name: 'Split by ranges', note: 'Each range becomes its own PDF' },
    { id: 'extract', name: 'Extract pages',   note: 'Chosen pages in one new PDF' },
    { id: 'every',   name: 'Every N pages',   note: 'Cut it into equal parts' }
  ];

  /* ===================================================================
     State
     =================================================================== */
  var state = {
    file: null,
    status: 'none',   // none | checking | ready | error
    pages: 0,
    error: '',
    mode: 'ranges',
    working: false,
    outputs: [],      // finished files: { name, blob, size, pageCount, label }
    urls: []          // object URLs created for the outputs (revoked on reset)
  };

  /* ===================================================================
     Small helpers
     =================================================================== */

  function showNotice(message) {
    if (!message) { els.notice.hidden = true; els.notice.innerHTML = ''; return; }
    els.notice.innerHTML = '<strong>' + esc(message) + '</strong>';
    els.notice.hidden = false;
  }

  function setFieldError(input, errorEl, message) {
    errorEl.textContent = message || '';
    errorEl.hidden = !message;
    if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  }

  /** Throws away finished files (needed whenever the file or options change). */
  function resetResult() {
    state.urls.forEach(function (url) { URL.revokeObjectURL(url); });
    state.urls = [];
    state.outputs = [];
    els.results.hidden = true;
    els.resultList.innerHTML = '';
  }

  /**
   * Works out the ranges from the current options.
   * Returns { ranges } when fine, or { error, field } when not.
   */
  function currentPlan() {
    try {
      if (state.mode === 'every') {
        return { ranges: PS.everyN(state.pages, els.everyInput.value), field: 'every' };
      }
      return { ranges: PS.parseRanges(els.rangesInput.value, state.pages), field: 'ranges' };
    } catch (error) {
      return { error: error.message, field: state.mode === 'every' ? 'every' : 'ranges' };
    }
  }

  /* ===================================================================
     Choosing the file
     =================================================================== */

  function setFile(file) {
    if (state.working) return;
    var problem = PS.validateFile(file);
    if (problem) { showNotice(file.name + ' — ' + problem); return; }

    showNotice('');
    resetResult();
    state.file = file;
    state.status = 'checking';
    state.pages = 0;
    state.error = '';
    els.rangesInput.value = '';
    setFieldError(els.rangesInput, els.rangesError, '');
    render();

    PS.inspect(file).then(function (info) {
      if (state.file !== file) return; // the visitor picked another file meanwhile
      state.status = 'ready';
      state.pages = info.pageCount;
    }).catch(function (error) {
      if (state.file !== file) return;
      state.status = 'error';
      state.error = error.message;
    }).then(function () {
      if (state.file === file) render();
    });
  }

  function clearFile() {
    if (state.working) return;
    state.file = null;
    state.status = 'none';
    showNotice('');
    resetResult();
    render();
  }

  /* ===================================================================
     Splitting
     =================================================================== */

  function setProgress(done, total) {
    var percent = total ? Math.round((done / total) * 100) : 0;
    els.progress.hidden = false;
    els.progress.setAttribute('aria-valuenow', String(percent));
    els.progressBar.style.width = percent + '%';
    els.progressText.textContent = 'Created ' + done + ' of ' + total + ' files…';
  }

  async function splitNow() {
    if (state.working || state.status !== 'ready') return;

    var plan = currentPlan();
    if (plan.error) {
      var input = plan.field === 'every' ? els.everyInput : els.rangesInput;
      var errorEl = plan.field === 'every' ? els.everyError : els.rangesError;
      setFieldError(input, errorEl, plan.error);
      input.focus();
      return;
    }

    state.working = true;
    resetResult();
    render();
    els.progress.hidden = false;
    els.progressText.textContent = 'Splitting…';

    try {
      state.outputs = await PS.split(state.file, plan.ranges, { together: state.mode === 'extract' }, setProgress);
      showResults();
    } catch (error) {
      showNotice(error.message || 'Something went wrong.');
    } finally {
      state.working = false;
      els.progress.hidden = true;
      els.progressText.textContent = '';
      render();
    }
  }

  /* ===================================================================
     Showing and downloading the results
     =================================================================== */

  function showResults() {
    var outputs = state.outputs;
    var totalSize = outputs.reduce(function (sum, item) { return sum + item.size; }, 0);

    els.resultsSummary.innerHTML =
      '<strong>' + (outputs.length === 1 ? '1 PDF created' : outputs.length + ' PDFs created') + '</strong>' +
      '<span>' + A.formatBytes(totalSize) + ' in total</span>';
    els.downloadAllLabel.textContent = outputs.length === 1 ? 'Download PDF' : 'Download all (ZIP)';

    els.resultList.innerHTML = outputs.map(function (item, index) {
      var url = URL.createObjectURL(item.blob);
      state.urls.push(url);
      return '' +
        '<li class="file-item is-done">' +
          '<span class="pdf-badge" aria-hidden="true">PDF</span>' +
          '<div class="file-info">' +
            '<p class="file-name" title="' + esc(item.name) + '">' + esc(item.name) + '</p>' +
            '<p class="file-meta">' + esc(item.label) + ' · ' + A.formatBytes(item.size) + '</p>' +
          '</div>' +
          '<a class="btn btn-secondary btn-sm" href="' + url + '" download="' + esc(item.name) + '" data-index="' + index + '">' +
            A.icon('download') + ' Download</a>' +
        '</li>';
    }).join('');

    els.results.hidden = false;
    els.results.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    A.toast(outputs.length === 1 ? 'Your PDF is ready.' : 'Your PDFs are ready.', { type: 'success' });
  }

  /** Saves a Blob through a temporary link. */
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  async function downloadAll() {
    if (!state.outputs.length) return;
    if (state.outputs.length === 1) {
      saveBlob(state.outputs[0].blob, state.outputs[0].name);
      return;
    }
    els.downloadAll.disabled = true;
    try {
      var zip = await A.Zip.create(state.outputs.map(function (item) { return { name: item.name, blob: item.blob }; }));
      saveBlob(zip, state.file.name.replace(/\.pdf$/i, '') + '_split.zip');
    } catch (error) {
      A.toast('Could not create the ZIP file.', { type: 'error' });
    } finally {
      els.downloadAll.disabled = false;
    }
  }

  /* ===================================================================
     Rendering
     =================================================================== */

  function renderFile() {
    if (!state.file) { els.fileList.innerHTML = ''; return; }
    var meta = A.formatBytes(state.file.size);
    if (state.status === 'ready') meta = state.pages + (state.pages === 1 ? ' page' : ' pages') + ' · ' + meta;

    els.fileList.innerHTML = '' +
      '<li class="file-item' + (state.status === 'error' ? ' is-error' : '') + '">' +
        '<span class="pdf-badge" aria-hidden="true">PDF</span>' +
        '<div class="file-info">' +
          '<p class="file-name" title="' + esc(state.file.name) + '">' + esc(state.file.name) + '</p>' +
          '<p class="file-meta">' + esc(meta) + '</p>' +
          (state.status === 'error' ? '<p class="file-error">' + esc(state.error) + '</p>' : '') +
          (state.status === 'checking' ? '<p class="file-meta">Reading…</p>' : '') +
        '</div>' +
      '</li>';
  }

  function renderModes() {
    els.modeGroup.innerHTML = MODES.map(function (mode) {
      return '' +
        '<label class="format-option">' +
          '<input type="radio" name="mode" value="' + mode.id + '"' + (state.mode === mode.id ? ' checked' : '') + '>' +
          '<span class="format-name">' + esc(mode.name) + '</span>' +
          '<span class="format-note">' + esc(mode.note) + '</span>' +
        '</label>';
    }).join('');
  }

  function renderOptions() {
    var every = state.mode === 'every';
    els.rangesField.hidden = every;
    els.everyField.hidden = !every;

    var pages = state.pages;
    els.rangesHint.textContent = (state.mode === 'extract'
      ? 'These pages are copied, in the order you type them, into one new PDF.'
      : 'Each page or range becomes its own PDF.') +
      ' Use commas, for example 1-3, 5, 8-' + (pages > 1 ? ' (this PDF has ' + pages + ' pages).' : '.');

    if (every) {
      var n = Math.floor(Number(els.everyInput.value));
      els.everyInput.max = String(pages || '');
      els.everyHint.textContent = n >= 1 && pages
        ? 'This will create ' + Math.ceil(pages / n) + (Math.ceil(pages / n) === 1 ? ' file.' : ' files.')
        : 'Number of pages in each new file.';
    }
  }

  function render() {
    var has = state.status !== 'none';
    els.stageUpload.hidden = has;
    els.stageReady.hidden = !has;

    renderFile();
    document.getElementById('settings').hidden = state.status !== 'ready';
    renderModes();
    renderOptions();

    els.splitButton.disabled = state.working || state.status !== 'ready';
    els.splitButton.querySelector('.btn-label').textContent = state.working ? 'Splitting…' : 'Split PDF';
    els.clearAll.disabled = state.working;
  }

  /* ===================================================================
     Events
     =================================================================== */

  els.chooseButton.addEventListener('click', function (event) {
    event.stopPropagation();
    els.fileInput.click();
  });
  els.dropZone.addEventListener('click', function () { els.fileInput.click(); });
  els.dropZone.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      els.fileInput.click();
    }
  });
  els.clearAll.addEventListener('click', clearFile);
  els.splitButton.addEventListener('click', splitNow);
  els.downloadAll.addEventListener('click', downloadAll);

  els.fileInput.addEventListener('change', function () {
    if (els.fileInput.files.length) setFile(els.fileInput.files[0]);
    els.fileInput.value = '';
  });

  // Mode tiles
  els.modeGroup.addEventListener('change', function (event) {
    if (event.target.name !== 'mode') return;
    state.mode = event.target.value;
    setFieldError(els.rangesInput, els.rangesError, '');
    setFieldError(els.everyInput, els.everyError, '');
    resetResult();
    renderOptions();
  });

  // Typing in an option removes the old error and any finished result.
  els.rangesInput.addEventListener('input', function () {
    setFieldError(els.rangesInput, els.rangesError, '');
    resetResult();
  });
  els.everyInput.addEventListener('input', function () {
    setFieldError(els.everyInput, els.everyError, '');
    resetResult();
    renderOptions();
  });
  [els.rangesInput, els.everyInput].forEach(function (input) {
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); splitNow(); }
    });
  });

  // ----- Dropping a file from the computer onto the page -----
  var dragDepth = 0;
  function hasFiles(event) {
    var types = event.dataTransfer && event.dataTransfer.types;
    return !!types && Array.prototype.indexOf.call(types, 'Files') !== -1;
  }
  els.workspace.addEventListener('dragenter', function (event) {
    if (!hasFiles(event)) return;
    dragDepth++;
    els.workspace.classList.add('is-dragover');
  });
  els.workspace.addEventListener('dragleave', function (event) {
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) els.workspace.classList.remove('is-dragover');
  });
  els.workspace.addEventListener('drop', function (event) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    els.workspace.classList.remove('is-dragover');
    if (event.dataTransfer.files.length) setFile(event.dataTransfer.files[0]);
  });
  // Stop the browser from opening a PDF dropped outside the drop area.
  window.addEventListener('dragover', function (event) { event.preventDefault(); });
  window.addEventListener('drop', function (event) { event.preventDefault(); });

  render();
})();
