/* =====================================================================
   qr-page.js — The QR Code Generator page
   ---------------------------------------------------------------------
   Everything the visitor sees and clicks on qr-generator.html.
   The QR code itself is made by converters/qr-code.js.

   Flow:   pick a content type -> fill in its fields -> the code is
           redrawn live -> download it as PNG or SVG.
   ===================================================================== */
(function () {
  'use strict';

  var A = window.Alitero;
  var QR = A.QrCode;
  var esc = A.escapeHtml;

  function $(id) { return document.getElementById(id); }

  var els = {
    typeGroup: $('type-group'),
    levelGroup: $('level-group'),
    panels: document.querySelectorAll('.qr-panel'),
    link: $('in-link'),
    text: $('in-text'),
    textCount: $('text-count'),
    ssid: $('in-ssid'),
    security: $('in-security'),
    password: $('in-password'),
    passwordField: $('wifi-password-field'),
    hidden: $('in-hidden'),
    address: $('in-address'),
    subject: $('in-subject'),
    body: $('in-body'),
    number: $('in-number'),
    fg: $('in-fg'),
    bg: $('in-bg'),
    size: $('in-size'),
    margin: $('in-margin'),
    marginValue: $('margin-value'),
    canvas: $('qr-canvas'),
    empty: $('qr-empty'),
    info: $('qr-info'),
    error: $('qr-error'),
    warning: $('qr-warning'),
    downloadPng: $('download-png'),
    downloadSvg: $('download-svg')
  };

  var state = {
    type: 'link',
    level: 'M',
    qr: null          // the current code (null when nothing to show)
  };

  /* ===================================================================
     Reading the page
     =================================================================== */

  /** The text that goes into the code, from the fields of the active type. */
  function currentPayload() {
    return QR.buildPayload(state.type, {
      text: state.type === 'link' ? els.link.value : els.text.value,
      ssid: els.ssid.value,
      security: els.security.value,
      password: els.password.value,
      hidden: els.hidden.checked,
      address: els.address.value,
      subject: els.subject.value,
      body: els.body.value,
      number: els.number.value
    });
  }

  function currentOptions() {
    return {
      size: Number(els.size.value),
      margin: Number(els.margin.value),
      fg: els.fg.value,
      bg: els.bg.value
    };
  }

  /* ===================================================================
     Redrawing the preview
     =================================================================== */

  function showError(message) {
    els.error.textContent = message || '';
    els.error.hidden = !message;
  }

  /** Warns when the colours would make the code hard to scan. */
  function updateWarning(options) {
    var message = '';
    if (QR.contrastRatio(options.fg, options.bg) < 3) {
      message = 'These colours are too similar. Many phones will not be able to scan the code.';
    } else if (QR.contrastRatio(options.fg, '#000000') > QR.contrastRatio(options.bg, '#000000')) {
      // Squares lighter than the background: an "inverted" code.
      message = 'The code is lighter than its background. Some scanner apps cannot read inverted codes.';
    }
    els.warning.textContent = message;
    els.warning.hidden = !message;
  }

  function update() {
    var options = currentOptions();
    var payload = currentPayload();
    showError('');
    state.qr = null;

    if (payload) {
      try {
        state.qr = QR.create(payload, state.level);
      } catch (error) {
        showError(error.message);
      }
    }

    var has = !!state.qr;
    els.canvas.hidden = !has;
    els.empty.hidden = has;
    els.downloadPng.disabled = !has;
    els.downloadSvg.disabled = !has;

    if (has) {
      var px = QR.drawToCanvas(els.canvas, state.qr, options);
      els.info.textContent = state.qr.count + ' × ' + state.qr.count + ' squares · PNG ' + px + ' × ' + px + ' px';
    } else {
      els.info.textContent = '';
    }
    updateWarning(options);
  }

  /* ===================================================================
     Showing the right fields
     =================================================================== */

  function renderTypes() {
    els.typeGroup.innerHTML = QR.TYPES.map(function (type) {
      return '' +
        '<label class="format-option">' +
          '<input type="radio" name="qr-type" value="' + type.id + '"' + (state.type === type.id ? ' checked' : '') + '>' +
          '<span class="format-name">' + esc(type.label) + '</span>' +
        '</label>';
    }).join('');
  }

  function renderLevels() {
    els.levelGroup.innerHTML = QR.LEVELS.map(function (level) {
      return '' +
        '<label class="format-option">' +
          '<input type="radio" name="qr-level" value="' + level.id + '"' + (state.level === level.id ? ' checked' : '') + '>' +
          '<span class="format-name">' + esc(level.label) + '</span>' +
          '<span class="format-note">' + esc(level.note) + '</span>' +
        '</label>';
    }).join('');
  }

  function showPanel() {
    Array.prototype.forEach.call(els.panels, function (panel) {
      panel.hidden = panel.getAttribute('data-panel') !== (state.type === 'text' ? 'text' : state.type);
    });
    els.passwordField.hidden = els.security.value === 'nopass';
  }

  /* ===================================================================
     Downloading
     =================================================================== */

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

  els.downloadPng.addEventListener('click', function () {
    if (!state.qr) return;
    QR.toPngBlob(state.qr, currentOptions()).then(function (result) {
      saveBlob(result.blob, 'qr-code.png');
    }).catch(function (error) {
      A.toast(error.message, { type: 'error' });
    });
  });

  els.downloadSvg.addEventListener('click', function () {
    if (!state.qr) return;
    saveBlob(new Blob([QR.toSvg(state.qr, currentOptions())], { type: 'image/svg+xml' }), 'qr-code.svg');
  });

  /* ===================================================================
     Events
     =================================================================== */

  els.typeGroup.addEventListener('change', function (event) {
    if (event.target.name !== 'qr-type') return;
    state.type = event.target.value;
    showPanel();
    update();
  });

  els.levelGroup.addEventListener('change', function (event) {
    if (event.target.name !== 'qr-level') return;
    state.level = event.target.value;
    update();
  });

  // Every field redraws the code (slightly delayed while typing).
  var redraw = A.debounce(update, 120);
  document.querySelectorAll('.qr-controls input, .qr-controls textarea, .qr-controls select').forEach(function (field) {
    if (field.type === 'radio') return; // handled above
    field.addEventListener('input', redraw);
    field.addEventListener('change', function () { showPanel(); update(); });
  });

  els.text.addEventListener('input', function () {
    els.textCount.textContent = els.text.value.length + ' / ' + els.text.maxLength;
  });
  els.margin.addEventListener('input', function () {
    els.marginValue.textContent = els.margin.value;
  });

  renderTypes();
  renderLevels();
  showPanel();
  update();
})();
