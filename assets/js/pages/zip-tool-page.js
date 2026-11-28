/* =====================================================================
   zip-tool-page.js — The ZIP Creator & Extractor page
   ---------------------------------------------------------------------
   Everything the visitor sees and clicks on zip-tool.html.
   The ZIP work itself is done by converters/zip-tool.js.

   Two modes, chosen with the tiles at the top:
     create   add files or folders -> Create ZIP -> download
     extract  open a ZIP -> see what is inside -> download files
   Each mode remembers its own state while you switch between them.
   ===================================================================== */
(function () {
  'use strict';

  var A = window.Alitero;
  var Z = A.ZipTool;
  var esc = A.escapeHtml;

  function $(id) { return document.getElementById(id); }

  var els = {
    workspace: $('workspace'),
    notice: $('notice'),
    modeGroup: $('mode-group'),
    paneCreate: $('pane-create'),
    paneExtract: $('pane-extract'),
    // create
    createUpload: $('create-upload'),
    createReady: $('create-ready'),
    createDrop: $('create-drop'),
    createChooseFiles: $('create-choose-files'),
    createChooseFolder: $('create-choose-folder'),
    createFilesInput: $('create-files-input'),
    createFolderInput: $('create-folder-input'),
    createAddFiles: $('create-add-files'),
    createAddFolder: $('create-add-folder'),
    createClear: $('create-clear'),
    createCount: $('create-count'),
    createList: $('create-list'),
    zipName: $('zip-name'),
    zipLevel: $('zip-level'),
    createStatus: $('create-status'),
    createButton: $('create-button'),
    createResults: $('create-results'),
    createSummary: $('create-summary'),
    createDownload: $('create-download'),
    // extract
    extractUpload: $('extract-upload'),
    extractReady: $('extract-ready'),
    extractDrop: $('extract-drop'),
    extractChoose: $('extract-choose'),
    extractInput: $('extract-input'),
    extractClear: $('extract-clear'),
    extractCount: $('extract-count'),
    extractMeta: $('extract-meta'),
    extractList: $('extract-list'),
    extractAll: $('extract-all')
  };

  var MODES = [
    { id: 'create',  name: 'Create a ZIP',  note: 'Pack files and folders into one ZIP' },
    { id: 'extract', name: 'Extract a ZIP', note: 'Open a ZIP and take out its files' }
  ];

  /* ===================================================================
     State
     =================================================================== */
  var state = {
    mode: 'create',
    // create mode
    items: [],           // { id, file, path }
    nextId: 1,
    created: null,       // { blob, name } after "Create ZIP"
    creating: false,
    // extract mode
    zipFile: null,
    zip: null,           // handle from Z.openZip()
    opening: false,
    busy: false          // an extraction is running
  };

  /* ===================================================================
     Small helpers
     =================================================================== */

  function showNotice(lines) {
    if (!lines || !lines.length) { els.notice.hidden = true; els.notice.innerHTML = ''; return; }
    els.notice.innerHTML = '<strong>' + esc(lines[0]) + '</strong>' +
      (lines.length > 1 ? '<ul>' + lines.slice(1, 7).map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') +
        (lines.length > 7 ? '<li>…and ' + (lines.length - 7) + ' more.</li>' : '') + '</ul>' : '');
    els.notice.hidden = false;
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

  /** Short label for the file type shown in the row badge. */
  function extOf(name) {
    var base = Z.baseName(name);
    var dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(dot + 1, dot + 5) : 'file';
  }

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  /* ===================================================================
     CREATE mode
     =================================================================== */

  function resetCreated() {
    state.created = null;
    els.createResults.hidden = true;
  }

  function addCreateFiles(entries) {
    // entries: [{ file, path }]
    if (state.creating) return;
    var problems = [];
    var total = state.items.reduce(function (sum, item) { return sum + item.file.size; }, 0);

    entries.forEach(function (entry) {
      var file = entry.file;
      if (state.items.length >= Z.LIMITS.MAX_CREATE_FILES) {
        problems.push(entry.path + ' — the limit is ' + Z.LIMITS.MAX_CREATE_FILES + ' files.');
        return;
      }
      if (total + file.size > Z.LIMITS.MAX_CREATE_TOTAL) {
        problems.push(entry.path + ' — the total size is limited to ' + (Z.LIMITS.MAX_CREATE_TOTAL / 1048576) + ' MB.');
        return;
      }
      var duplicate = state.items.some(function (item) {
        return item.path === entry.path && item.file.size === file.size && item.file.lastModified === file.lastModified;
      });
      if (duplicate) { problems.push(entry.path + ' — already in the list.'); return; }

      state.items.push({ id: state.nextId++, file: file, path: entry.path });
      total += file.size;
    });

    showNotice(problems.length ? ['Some files were skipped:'].concat(problems) : []);
    resetCreated();
    render();
  }

  /** From a plain FileList (file picker or folder picker). */
  function entriesFromFileList(fileList) {
    return Array.prototype.map.call(fileList, function (file) {
      return { file: file, path: file.webkitRelativePath || file.name };
    });
  }

  /**
   * From a drag-and-drop: also walks through dropped FOLDERS so their
   * files are added with their folder paths kept.
   */
  async function entriesFromDrop(dataTransfer) {
    var items = dataTransfer.items;
    if (!items || !items.length || !items[0].webkitGetAsEntry) return entriesFromFileList(dataTransfer.files);

    var roots = [];
    for (var i = 0; i < items.length; i++) {
      var entry = items[i].webkitGetAsEntry();
      if (entry) roots.push(entry);
    }

    var found = [];

    function readAll(reader) {          // a folder reader returns results in batches
      return new Promise(function (resolve, reject) {
        var all = [];
        (function next() {
          reader.readEntries(function (batch) {
            if (!batch.length) resolve(all); else { all = all.concat(Array.prototype.slice.call(batch)); next(); }
          }, reject);
        })();
      });
    }

    async function walk(entry) {
      if (found.length > Z.LIMITS.MAX_CREATE_FILES + 50) return; // stop early on giant folders
      if (entry.isFile) {
        await new Promise(function (resolve) {
          entry.file(function (file) {
            found.push({ file: file, path: entry.fullPath.replace(/^\//, '') });
            resolve();
          }, resolve);
        });
      } else if (entry.isDirectory) {
        var children = await readAll(entry.createReader());
        for (var c = 0; c < children.length; c++) await walk(children[c]);
      }
    }

    for (var r = 0; r < roots.length; r++) await walk(roots[r]);
    return found;
  }

  function removeCreateItem(id) {
    if (state.creating) return;
    state.items = state.items.filter(function (item) { return item.id !== id; });
    resetCreated();
    render();
  }

  function zipFileName() {
    var name = els.zipName.value.replace(/\.zip$/i, '').replace(/[\\/:*?"<>|]+/g, '').trim();
    return (name || 'archive') + '.zip';
  }

  async function createNow() {
    if (state.creating || !state.items.length) return;
    state.creating = true;
    resetCreated();
    render();
    els.createStatus.textContent = 'Creating your ZIP…';

    try {
      var result = await Z.createZip(
        state.items.map(function (item) { return { name: item.path, file: item.file }; }),
        { level: Number(els.zipLevel.value) }
      );
      state.created = { blob: result.blob, name: zipFileName() };

      var saved = result.originalSize > 0 ? Math.round((1 - result.size / result.originalSize) * 100) : 0;
      els.createSummary.innerHTML =
        '<strong>' + state.items.length + (state.items.length === 1 ? ' file' : ' files') + ' zipped</strong>' +
        '<span>' + esc(state.created.name) + ' · ' + A.formatBytes(result.size) +
        (saved > 0 ? ' · ' + saved + '% smaller' : '') + '</span>';
      els.createResults.hidden = false;
      A.toast('Your ZIP is ready.', { type: 'success' });
    } catch (error) {
      showNotice([error.message || 'Something went wrong.']);
    } finally {
      state.creating = false;
      els.createStatus.textContent = '';
      render();
    }
  }

  /* ===================================================================
     EXTRACT mode
     =================================================================== */

  async function openZipFile(file) {
    if (state.opening || state.busy) return;
    if (!(/\.zip$/i.test(file.name) || /zip/.test(file.type))) {
      showNotice([file.name + ' — this is not a ZIP file. (RAR and 7Z are not supported yet.)']);
      return;
    }
    showNotice([]);
    state.opening = true;
    state.zipFile = file;
    state.zip = null;
    render();

    try {
      state.zip = await Z.openZip(file);
    } catch (error) {
      state.zipFile = null;
      showNotice([file.name + ' — ' + error.message]);
    } finally {
      state.opening = false;
      render();
    }
  }

  function clearExtract() {
    if (state.busy) return;
    state.zipFile = null;
    state.zip = null;
    showNotice([]);
    render();
  }

  async function extractOne(index, button) {
    if (!state.zip || state.busy) return;
    var entry = state.zip.entries[index];
    state.busy = true;
    button.disabled = true;
    try {
      saveBlob(await state.zip.extract(entry.name), Z.baseName(entry.name));
    } catch (error) {
      A.toast(error.message, { type: 'error' });
    } finally {
      state.busy = false;
      button.disabled = false;
    }
  }

  async function extractEverything() {
    if (!state.zip || state.busy) return;
    state.busy = true;
    els.extractAll.disabled = true;
    var names = Z.uniqueNames(state.zip.entries.map(function (entry) { return Z.baseName(entry.name); }));
    try {
      for (var i = 0; i < state.zip.entries.length; i++) {
        els.extractAll.querySelector('.btn-label').textContent = 'Downloading ' + (i + 1) + ' of ' + state.zip.entries.length + '…';
        saveBlob(await state.zip.extract(state.zip.entries[i].name), names[i]);
        await sleep(350); // small gap so the browser accepts every download
      }
      A.toast('All files downloaded.', { type: 'success' });
    } catch (error) {
      A.toast(error.message, { type: 'error' });
    } finally {
      state.busy = false;
      els.extractAll.disabled = false;
      els.extractAll.querySelector('.btn-label').textContent = 'Download all files';
    }
  }

  /* ===================================================================
     Rendering
     =================================================================== */

  function renderModes() {
    els.modeGroup.innerHTML = MODES.map(function (mode) {
      return '' +
        '<label class="format-option">' +
          '<input type="radio" name="zip-mode" value="' + mode.id + '"' + (state.mode === mode.id ? ' checked' : '') + '>' +
          '<span class="format-name">' + esc(mode.name) + '</span>' +
          '<span class="format-note">' + esc(mode.note) + '</span>' +
        '</label>';
    }).join('');
  }

  function renderCreate() {
    var has = state.items.length > 0;
    els.createUpload.hidden = has;
    els.createReady.hidden = !has;

    els.createCount.textContent = state.items.length + (state.items.length === 1 ? ' file' : ' files');
    els.createList.innerHTML = state.items.map(function (item) {
      return '' +
        '<li class="file-item zip-row" data-id="' + item.id + '">' +
          '<span class="zip-badge" aria-hidden="true">' + esc(extOf(item.path)) + '</span>' +
          '<div class="file-info">' +
            '<p class="file-name" title="' + esc(item.path) + '">' + esc(item.path) + '</p>' +
            '<p class="file-meta">' + A.formatBytes(item.file.size) + '</p>' +
          '</div>' +
          '<button type="button" class="icon-btn icon-btn-sm" data-remove="1" aria-label="Remove ' + esc(item.path) + '"' +
            (state.creating ? ' disabled' : '') + '>' + A.icon('trash') + '</button>' +
        '</li>';
    }).join('');

    els.createButton.disabled = state.creating || !has;
    els.createButton.querySelector('.btn-label').textContent = state.creating ? 'Creating…' : 'Create ZIP';
    [els.createAddFiles, els.createAddFolder, els.createClear].forEach(function (button) { button.disabled = state.creating; });
  }

  function renderExtract() {
    var has = !!state.zipFile && (state.opening || !!state.zip);
    els.extractUpload.hidden = has;
    els.extractReady.hidden = !has;
    if (!has) return;

    if (state.opening || !state.zip) {
      els.extractCount.textContent = 'Reading…';
      els.extractMeta.textContent = state.zipFile.name;
      els.extractList.innerHTML = '';
      els.extractAll.disabled = true;
      return;
    }

    var entries = state.zip.entries;
    els.extractCount.textContent = entries.length + (entries.length === 1 ? ' file' : ' files');
    els.extractMeta.textContent = state.zipFile.name + ' · ' + A.formatBytes(state.zipFile.size) +
      ' packed · ' + A.formatBytes(state.zip.totalSize) + ' unpacked';

    els.extractList.innerHTML = entries.map(function (entry, index) {
      return '' +
        '<li class="file-item zip-row">' +
          '<span class="zip-badge" aria-hidden="true">' + esc(extOf(entry.name)) + '</span>' +
          '<div class="file-info">' +
            '<p class="file-name" title="' + esc(entry.name) + '">' + esc(entry.name) + '</p>' +
            '<p class="file-meta">' + A.formatBytes(entry.size) + '</p>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-index="' + index + '">' + A.icon('download') + ' Download</button>' +
        '</li>';
    }).join('');
    els.extractAll.disabled = state.busy;
    els.extractAll.hidden = entries.length < 2;
  }

  function render() {
    var create = state.mode === 'create';
    els.paneCreate.hidden = !create;
    els.paneExtract.hidden = create;
    if (create) renderCreate(); else renderExtract();
  }

  /* ===================================================================
     Events
     =================================================================== */

  els.modeGroup.addEventListener('change', function (event) {
    if (event.target.name !== 'zip-mode') return;
    state.mode = event.target.value;
    showNotice([]);
    render();
  });

  // ----- Create: choosing files -----
  function bindDropzone(zone, input) {
    zone.addEventListener('click', function () { input.click(); });
    zone.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); input.click(); }
    });
  }
  bindDropzone(els.createDrop, els.createFilesInput);
  bindDropzone(els.extractDrop, els.extractInput);

  els.createChooseFiles.addEventListener('click', function (event) { event.stopPropagation(); els.createFilesInput.click(); });
  els.createChooseFolder.addEventListener('click', function (event) { event.stopPropagation(); els.createFolderInput.click(); });
  els.createAddFiles.addEventListener('click', function () { els.createFilesInput.click(); });
  els.createAddFolder.addEventListener('click', function () { els.createFolderInput.click(); });
  els.extractChoose.addEventListener('click', function (event) { event.stopPropagation(); els.extractInput.click(); });

  [els.createFilesInput, els.createFolderInput].forEach(function (input) {
    input.addEventListener('change', function () {
      addCreateFiles(entriesFromFileList(input.files));
      input.value = '';
    });
  });
  els.extractInput.addEventListener('change', function () {
    if (els.extractInput.files.length) openZipFile(els.extractInput.files[0]);
    els.extractInput.value = '';
  });

  els.createClear.addEventListener('click', function () {
    if (state.creating) return;
    state.items = [];
    showNotice([]);
    resetCreated();
    render();
  });
  els.createList.addEventListener('click', function (event) {
    var button = event.target.closest('[data-remove]');
    var row = event.target.closest('.zip-row');
    if (button && row && !button.disabled) removeCreateItem(Number(row.getAttribute('data-id')));
  });

  // Changing the settings makes the finished ZIP out of date.
  els.zipName.addEventListener('input', resetCreated);
  els.zipLevel.addEventListener('change', resetCreated);

  els.createButton.addEventListener('click', createNow);
  els.createDownload.addEventListener('click', function () {
    if (state.created) saveBlob(state.created.blob, zipFileName());
  });

  // ----- Extract -----
  els.extractClear.addEventListener('click', clearExtract);
  els.extractAll.addEventListener('click', extractEverything);
  els.extractList.addEventListener('click', function (event) {
    var button = event.target.closest('[data-index]');
    if (button && !button.disabled) extractOne(Number(button.getAttribute('data-index')), button);
  });

  // ----- Dropping onto the page (works for the active mode) -----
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

    if (state.mode === 'extract') {
      if (event.dataTransfer.files.length) openZipFile(event.dataTransfer.files[0]);
    } else {
      // Read the dropped items right now: the browser clears them after this handler.
      entriesFromDrop(event.dataTransfer).then(addCreateFiles);
    }
  });
  // Stop the browser from opening a file dropped outside the drop area.
  window.addEventListener('dragover', function (event) { event.preventDefault(); });
  window.addEventListener('drop', function (event) { event.preventDefault(); });

  renderModes();
  render();
})();
