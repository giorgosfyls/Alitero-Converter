/* =====================================================================
   zip-tool.js — The ZIP engine: create and open ZIP archives
   ---------------------------------------------------------------------
   Works entirely in the browser with the open-source "fflate" library
   (lib/vendor/fflate.js, MIT licence), which must be loaded first.
   No DOM code in here.

   Public API  (window.Alitero.ZipTool)
     LIMITS                      size and count limits (see below)
     createZip(files, options)   -> Promise<{ blob, size, originalSize }>
         files:   [{ name: 'folder/a.txt', file: File }]
         options: { level: 0 | 6 | 9 }   0 = store, 6 = normal, 9 = smallest
     uniqueNames(names)          -> names with duplicates made unique
     openZip(file)               -> Promise<{ entries, totalSize, extract }>
         entries: [{ name, size, packedSize }]  (folders are left out)
         extract(name) -> Promise<Blob>   unpacks ONE file on demand,
                                          so big archives stay light
     baseName(path)              -> last part of a path ("a/b/c.txt" -> "c.txt")
   ===================================================================== */
(function () {
  'use strict';

  var Alitero = (window.Alitero = window.Alitero || {});

  var LIMITS = {
    MAX_CREATE_FILES: 500,
    MAX_CREATE_TOTAL: 300 * 1024 * 1024,   // 300 MB of input when creating
    MAX_ZIP_FILE: 500 * 1024 * 1024,       // largest ZIP that can be opened
    MAX_UNPACKED_TOTAL: 1024 * 1024 * 1024, // refuse archives that unpack to more than 1 GB
    MAX_ENTRIES: 5000
  };

  function lib() {
    if (!window.fflate) throw new Error('The ZIP library could not be loaded. Please reload the page.');
    return window.fflate;
  }

  /** "a/b/c.txt" -> "c.txt" */
  function baseName(path) {
    var parts = String(path).split('/');
    return parts[parts.length - 1] || 'file';
  }

  /**
   * Makes every name different by adding " (2)", " (3)"… before the
   * extension:  ["a.txt", "a.txt"] -> ["a.txt", "a (2).txt"]
   */
  function uniqueNames(names) {
    var used = Object.create(null);
    return names.map(function (name) {
      var candidate = name;
      var count = 1;
      var dot = name.lastIndexOf('.');
      var slash = name.lastIndexOf('/');
      var hasExt = dot > slash + 1;
      var stem = hasExt ? name.slice(0, dot) : name;
      var ext = hasExt ? name.slice(dot) : '';
      while (used[candidate.toLowerCase()]) {
        count++;
        candidate = stem + ' (' + count + ')' + ext;
      }
      used[candidate.toLowerCase()] = true;
      return candidate;
    });
  }

  /* ===================================================================
     Creating a ZIP
     =================================================================== */

  async function createZip(files, options) {
    if (!files.length) throw new Error('Add at least one file.');
    var level = options && options.level != null ? options.level : 6;
    var names = uniqueNames(files.map(function (item) { return item.name; }));

    // fflate wants { "path": bytes }
    var data = {};
    var originalSize = 0;
    for (var i = 0; i < files.length; i++) {
      var bytes = new Uint8Array(await files[i].file.arrayBuffer());
      originalSize += bytes.length;
      data[names[i]] = [bytes, { level: level }];
    }

    var zipped = await new Promise(function (resolve, reject) {
      lib().zip(data, function (error, result) {
        if (error) reject(error); else resolve(result);
      });
    }).catch(function () {
      throw new Error('Could not create the ZIP file. Try fewer or smaller files.');
    });

    var blob = new Blob([zipped], { type: 'application/zip' });
    return { blob: blob, size: blob.size, originalSize: originalSize };
  }

  /* ===================================================================
     Opening a ZIP
     =================================================================== */

  async function openZip(file) {
    if (file.size > LIMITS.MAX_ZIP_FILE) {
      throw new Error('This archive is larger than ' + (LIMITS.MAX_ZIP_FILE / 1048576) + ' MB.');
    }
    var bytes = new Uint8Array(await file.arrayBuffer());
    var f = lib();

    // Step 1: read only the list of contents (the filter says "unpack nothing").
    var entries = [];
    var count = 0;
    try {
      f.unzipSync(bytes, {
        filter: function (info) {
          count++;
          if (info.name.slice(-1) !== '/') {
            entries.push({ name: info.name, size: info.originalSize, packedSize: info.size });
          }
          return false;
        }
      });
    } catch (error) {
      throw new Error('This is not a valid ZIP file, or it is damaged.');
    }

    if (!entries.length) throw new Error('This ZIP file is empty.');
    if (count > LIMITS.MAX_ENTRIES) throw new Error('This archive has too many files (more than ' + LIMITS.MAX_ENTRIES + ').');

    var totalSize = entries.reduce(function (sum, entry) { return sum + entry.size; }, 0);
    if (totalSize > LIMITS.MAX_UNPACKED_TOTAL) {
      throw new Error('This archive unpacks to more than ' + (LIMITS.MAX_UNPACKED_TOTAL / 1073741824) + ' GB, which is too much for a browser.');
    }

    // Step 2 (later, per file): unpack just the file that was asked for.
    function extract(name) {
      return new Promise(function (resolve, reject) {
        f.unzip(bytes, { filter: function (info) { return info.name === name; } }, function (error, result) {
          if (error || !result[name]) {
            reject(new Error('Could not extract "' + baseName(name) + '". It may be password-protected or damaged.'));
          } else {
            resolve(new Blob([result[name]]));
          }
        });
      });
    }

    return { entries: entries, totalSize: totalSize, extract: extract };
  }

  Alitero.ZipTool = {
    LIMITS: LIMITS,
    createZip: createZip,
    uniqueNames: uniqueNames,
    openZip: openZip,
    baseName: baseName
  };
})();
