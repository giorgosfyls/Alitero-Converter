/* =====================================================================
   qr-code.js — The QR code engine (no page / DOM-reading code in here)
   ---------------------------------------------------------------------
   Turns text into a QR code and draws it as a PNG or an SVG.
   The QR maths is done by the open-source "qrcode-generator" library
   (lib/vendor/qrcode-generator.js, MIT licence), loaded first.

   Public API  (window.Alitero.QrCode)
     TYPES                     [{ id, label }] kinds of content
     LEVELS                    [{ id, label, note }] error-correction levels
     buildPayload(type, data)  -> string to encode ('' when not filled in yet)
     create(text, level)       -> qr   (throws a friendly Error if too long)
     toSvg(qr, options)        -> SVG markup as a string
     toPngBlob(qr, options)    -> Promise<{ blob, width }>
     drawToCanvas(canvas, qr, options) -> width in pixels
     isHexColor(value)         -> true for "#rgb" or "#rrggbb"
     contrastRatio(a, b)       -> 1 (identical) … 21 (black on white)

   options:  { size: 512,        wanted size in pixels (approx., see below)
               margin: 4,        empty border, counted in QR squares
               fg: '#000000',    colour of the squares
               bg: '#ffffff' }   background colour

   Pixel sizes: every QR square is drawn as a whole number of pixels so
   the edges stay perfectly sharp. The real size is therefore the nearest
   possible one to the size you asked for (returned as "width").
   ===================================================================== */
(function () {
  'use strict';

  var Alitero = (window.Alitero = window.Alitero || {});

  // Plain letters only by default; switch to UTF-8 so accents, Greek
  // letters and emoji are stored correctly.
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

  var TYPES = [
    { id: 'link',  label: 'Link' },
    { id: 'text',  label: 'Text' },
    { id: 'wifi',  label: 'Wi-Fi' },
    { id: 'email', label: 'Email' },
    { id: 'phone', label: 'Phone' }
  ];

  var LEVELS = [
    { id: 'L', label: 'Low',      note: 'Recovers ~7% damage' },
    { id: 'M', label: 'Medium',   note: 'Recovers ~15% damage' },
    { id: 'Q', label: 'Quartile', note: 'Recovers ~25% damage' },
    { id: 'H', label: 'High',     note: 'Recovers ~30% damage' }
  ];

  /* ===================================================================
     What goes inside the QR code
     =================================================================== */

  /** Wi-Fi codes use ; , : " and \ as separators, so they need a backslash. */
  function escapeWifi(value) {
    return String(value).replace(/([\\;,:"])/g, '\\$1');
  }

  /**
   * Builds the text stored in the code for each content type.
   * @param {string} type  one of TYPES
   * @param {object} data  the fields of that type (see below)
   * @returns {string} the text to encode, or '' when a needed field is empty
   */
  function buildPayload(type, data) {
    data = data || {};
    var text = String(data.text || '').trim();

    switch (type) {
      case 'link':
        if (!text) return '';
        // "example.com" has no scheme; phones would treat it as plain text.
        return /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : 'https://' + text;

      case 'text':
        return String(data.text || '').trim() ? String(data.text) : '';

      case 'wifi': {
        var ssid = String(data.ssid || '');
        if (!ssid) return '';
        var security = data.security || 'WPA';
        var out = 'WIFI:T:' + (security === 'nopass' ? 'nopass' : security) + ';S:' + escapeWifi(ssid) + ';';
        if (security !== 'nopass') out += 'P:' + escapeWifi(data.password || '') + ';';
        if (data.hidden) out += 'H:true;';
        return out + ';';
      }

      case 'email': {
        var address = String(data.address || '').trim();
        if (!address) return '';
        var query = [];
        if (data.subject) query.push('subject=' + encodeURIComponent(data.subject));
        if (data.body) query.push('body=' + encodeURIComponent(data.body));
        return 'mailto:' + address + (query.length ? '?' + query.join('&') : '');
      }

      case 'phone': {
        var number = String(data.number || '').replace(/[^\d+]/g, '');
        return number ? 'tel:' + number : '';
      }
    }
    return '';
  }

  /* ===================================================================
     Making the code
     =================================================================== */

  /**
   * Encodes the text. The smallest QR version that fits is chosen
   * automatically.
   * @returns {{count:number, isDark:function(number,number):boolean}}
   */
  function create(text, level) {
    var qr = qrcode(0, level || 'M'); // 0 = pick the version automatically
    try {
      qr.addData(text, 'Byte');
      qr.make();
    } catch (error) {
      throw new Error('This is too much text for a QR code. Shorten it or lower the error correction.');
    }
    return { count: qr.getModuleCount(), isDark: function (row, col) { return qr.isDark(row, col); } };
  }

  /* ===================================================================
     Colours
     =================================================================== */

  function isHexColor(value) {
    return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(value));
  }

  /** Brightness as defined by the WCAG accessibility rules. */
  function luminance(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h.replace(/(.)/g, '$1$1');
    var channels = [0, 2, 4].map(function (i) {
      var v = parseInt(h.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }

  /** How different two colours are in brightness (1 to 21). */
  function contrastRatio(a, b) {
    var la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /* ===================================================================
     Drawing
     =================================================================== */

  function withDefaults(options) {
    options = options || {};
    return {
      size: options.size || 512,
      margin: options.margin == null ? 4 : options.margin,
      fg: options.fg || '#000000',
      bg: options.bg || '#ffffff'
    };
  }

  /** Whole pixels per QR square, so the picture is as close as possible to the wanted size. */
  function scaleFor(qr, o) {
    return Math.max(1, Math.round(o.size / (qr.count + o.margin * 2)));
  }

  /**
   * Draws the code on a <canvas> (the canvas is resized to fit).
   * @returns {number} the width/height in pixels
   */
  function drawToCanvas(canvas, qr, options) {
    var o = withDefaults(options);
    var scale = scaleFor(qr, o);
    var total = qr.count + o.margin * 2;
    var px = total * scale;

    canvas.width = px;
    canvas.height = px;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = o.bg;
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = o.fg;
    for (var row = 0; row < qr.count; row++) {
      for (var col = 0; col < qr.count; col++) {
        if (qr.isDark(row, col)) {
          ctx.fillRect((col + o.margin) * scale, (row + o.margin) * scale, scale, scale);
        }
      }
    }
    return px;
  }

  /** Makes a PNG file of the code. */
  function toPngBlob(qr, options) {
    var canvas = document.createElement('canvas');
    var width = drawToCanvas(canvas, qr, options);
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve({ blob: blob, width: width });
        else reject(new Error('Could not create the PNG image.'));
      }, 'image/png');
    });
  }

  /**
   * Makes an SVG picture of the code. It is a vector image, so it can be
   * scaled to any size (posters, print) without losing sharpness.
   * Horizontal runs of dark squares are merged to keep the file small.
   */
  function toSvg(qr, options) {
    var o = withDefaults(options);
    var total = qr.count + o.margin * 2;
    var path = '';

    for (var row = 0; row < qr.count; row++) {
      var col = 0;
      while (col < qr.count) {
        if (qr.isDark(row, col)) {
          var start = col;
          while (col < qr.count && qr.isDark(row, col)) col++;
          path += 'M' + (start + o.margin) + ' ' + (row + o.margin) + 'h' + (col - start) + 'v1h-' + (col - start) + 'z';
        } else {
          col++;
        }
      }
    }

    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '"' +
      ' width="' + o.size + '" height="' + o.size + '" shape-rendering="crispEdges">' +
      '<rect width="' + total + '" height="' + total + '" fill="' + o.bg + '"/>' +
      '<path fill="' + o.fg + '" d="' + path + '"/></svg>\n';
  }

  Alitero.QrCode = {
    TYPES: TYPES,
    LEVELS: LEVELS,
    buildPayload: buildPayload,
    create: create,
    toSvg: toSvg,
    toPngBlob: toPngBlob,
    drawToCanvas: drawToCanvas,
    isHexColor: isHexColor,
    contrastRatio: contrastRatio
  };
})();
