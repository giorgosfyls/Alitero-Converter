/* =====================================================================
   themeManager.js — Automatic seasonal & holiday themes
   Theme system by Giorgos Papadakis, for Alitero (created by Giorgos Fylakouris).
   Used under the project LICENSE.
   ---------------------------------------------------------------------
   Loaded in <head> (right after theme-init.js) so the right colours are
   applied before the first paint. Colours and decorations live in
   assets/css/themes.css and switch on  <html data-season="...">.

   What it does
   1. Reads the visitor's LOCAL date and finds the active holiday theme.
   2. Sets  <html data-season="christmas|easter|halloween|backtoschool|mayday">
      (the attribute is removed when no holiday is active = default theme).
   3. Re-checks at local midnight, when the tab becomes visible again and
      once a minute, so the theme changes without a page refresh.
   4. After the page loads: adds a small button to the header (turn the
      seasonal theme on/off), a greeting in the footer, and light
      falling/flying decorations (disabled for "reduce motion").

   Date rules (all inclusive, local time)
     christmas     Dec 20  →  Jan 5 (next year)
     easter        10 days before Easter Sunday  →  2 days after
     halloween     Oct 15  →  Nov 1
     backtoschool  Aug 15  →  Sep 15
     mayday        May 1 only

   Priority when ranges overlap: the HIGHER number wins (see THEMES).
   The only real overlap is Orthodox Easter vs May Day (Easter can be
   as late as May 8), where May Day wins because it is a one-day event.

   Testing without waiting for the date
     ?themeDate=2026-12-25   pretend today is that date
     ?theme=halloween        force a theme (also: easter, christmas, ...)
     ?theme=off              disable seasonal themes
   (the choice is remembered for the browser session only).
   ===================================================================== */
(function (root) {
  'use strict';

  /* ---- Settings: edit these ---------------------------------------- */
  var EASTER_CALENDAR = 'western';   // 'western' (Gregorian) or 'orthodox'
  var DECORATIONS = true;            // false = colours only, no particles
  var STORAGE_KEY = 'alitero.seasonal';   // 'off' when the visitor turned it off
  /* ------------------------------------------------------------------ */

  /* ===================================================================
     1. Date helpers (all LOCAL time, always at midnight)
     =================================================================== */

  /** Local midnight of a date. Months are 1-12 here, days overflow safely. */
  function day(year, month, date) { return new Date(year, month - 1, date); }

  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  /** Western (Gregorian) Easter Sunday — Meeus/Jones/Butcher algorithm. */
  function westernEaster(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100;
    var d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    var g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30;
    var i = Math.floor(c / 4), k = c % 4;
    var l = (32 + 2 * e + 2 * i - h - k) % 7;
    var m = Math.floor((a + 11 * h + 22 * l) / 451);
    var month = Math.floor((h + l - 7 * m + 114) / 31);       // 3 = March, 4 = April
    var date = ((h + l - 7 * m + 114) % 31) + 1;
    return day(y, month, date);
  }

  /** Orthodox Easter Sunday (Gregorian date) — Meeus Julian algorithm. */
  function orthodoxEaster(y) {
    var a = y % 4, b = y % 7, c = y % 19;
    var d = (19 * c + 15) % 30;
    var e = (2 * a + 4 * b - d + 34) % 7;
    var month = Math.floor((d + e + 114) / 31);                // Julian March/April
    var date = ((d + e + 114) % 31) + 1;
    // Julian → Gregorian: the gap is 13 days in 1900-2099 and is computed for other centuries.
    var gap = Math.floor(y / 100) - Math.floor(y / 400) - 2;
    return day(y, month, date + gap);                          // Date() rolls over months for us
  }

  function easterSunday(y) {
    return EASTER_CALENDAR === 'orthodox' ? orthodoxEaster(y) : westernEaster(y);
  }

  /* ===================================================================
     2. Theme definitions
     windows(year) returns every [start, end] that BEGINS in that year
     (end is inclusive). Windows may end in the next year (Christmas).
     =================================================================== */
  var THEMES = [
    {
      id: 'mayday', priority: 50, emoji: '\uD83C\uDF39', color: '#b91c1c',          // 🌹
      windows: function (y) { return [[day(y, 5, 1), day(y, 5, 1)]]; },
      greeting: function () { return 'Happy May Day from Alitero!'; },
      particles: { glyphs: ['\uD83C\uDF39', '\uD83C\uDF37', '\uD83C\uDF38'], mode: 'fall', max: 26, size: [14, 22], speed: 0.5 }
    },
    {
      id: 'easter', priority: 40, emoji: '\uD83D\uDC23', color: '#6d3fb5',           // 🐣
      windows: function (y) {
        var e = easterSunday(y);
        return [[day(y, e.getMonth() + 1, e.getDate() - 10), day(y, e.getMonth() + 1, e.getDate() + 2)]];
      },
      greeting: function (today) {
        return sameDay(today, easterSunday(today.getFullYear())) ? 'Happy Easter from Alitero!' : 'Happy Easter season from Alitero!';
      },
      particles: { glyphs: ['\uD83C\uDF38', '\uD83E\uDD5A', '\uD83C\uDF3C'], mode: 'fall', max: 26, size: [13, 20], speed: 0.45 }
    },
    {
      id: 'christmas', priority: 30, emoji: '\uD83C\uDF84', color: '#166534',         // 🎄
      windows: function (y) { return [[day(y, 12, 20), day(y + 1, 1, 5)]]; },
      greeting: function (today) {
        var m = today.getMonth() + 1, d = today.getDate();
        if (m === 12 && d >= 24 && d <= 26) return 'Merry Christmas from all of us at Alitero!';
        if ((m === 12 && d >= 27) || (m === 1 && d <= 5)) return 'Happy New Year from Alitero!';
        return 'Happy holidays from Alitero!';
      },
      particles: { glyphs: null, mode: 'fall', max: 110, size: [1.2, 4], speed: 0.3 }  // null = round snowflakes
    },
    {
      id: 'halloween', priority: 20, emoji: '\uD83C\uDF83', color: '#c2410c',          // 🎃
      windows: function (y) { return [[day(y, 10, 15), day(y, 11, 1)]]; },
      greeting: function (today) {
        return (today.getMonth() === 9 && today.getDate() === 31) ? 'Happy Halloween from Alitero!' : 'Spooky season greetings from Alitero!';
      },
      particles: { glyphs: ['\uD83E\uDD87'], mode: 'fly', max: 7, size: [18, 28], speed: 0.8 }   // 🦇
    },
    {
      id: 'backtoschool', priority: 10, emoji: '\uD83C\uDF92', color: '#1d4ed8',       // 🎒
      windows: function (y) { return [[day(y, 8, 15), day(y, 9, 15)]]; },
      greeting: function () { return 'Good luck with the new school year!'; },
      particles: { glyphs: ['\u270F\uFE0F', '\uD83D\uDCDA', '\uD83C\uDF4E'], mode: 'fall', max: 16, size: [14, 20], speed: 0.4 }
    }
  ];

  /* ===================================================================
     3. Resolver: which theme is active on a given local date?
     =================================================================== */

  /**
   * @param {Date} [now]  defaults to the device's current date
   * @returns {object|null} the winning theme definition, or null (default theme)
   */
  function resolveTheme(now) {
    var today = startOfDay(now || new Date());
    var year = today.getFullYear();
    var best = null;

    THEMES.forEach(function (theme) {
      // A window that started LAST year can still be running (Dec → Jan),
      // so check windows that begin in the previous year and this year.
      var found = [year - 1, year].some(function (startYear) {
        return theme.windows(startYear).some(function (w) { return today >= w[0] && today <= w[1]; });
      });
      if (found && (!best || theme.priority > best.priority)) best = theme;
    });
    return best;
  }

  function findTheme(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return null;
  }

  /* ===================================================================
     4. Browser part (skipped when the file is loaded by Node for tests)
     =================================================================== */
  var api = {
    themes: THEMES, resolveTheme: resolveTheme, westernEaster: westernEaster,
    orthodoxEaster: orthodoxEaster, easterSunday: easterSunday,
    setEasterCalendar: function (c) { EASTER_CALENDAR = c === 'orthodox' ? 'orthodox' : 'western'; }
  };

  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    return;
  }

  var html = document.documentElement;
  var params = new URLSearchParams(window.location.search);

  /* --- Testing overrides (kept for this browser session only) -------- */
  function session(key, value) {
    try {
      if (value === undefined) return sessionStorage.getItem(key);
      if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value);
    } catch (e) { /* storage blocked: the override just lasts one page */ }
    return value;
  }
  // The newest test link wins: ?theme=... replaces an earlier ?themeDate=... and vice versa.
  if (params.has('theme')) { session('alitero.themeForce', params.get('theme')); if (!params.has('themeDate')) session('alitero.themeDate', null); }
  if (params.has('themeDate')) { session('alitero.themeDate', params.get('themeDate')); if (!params.has('theme')) session('alitero.themeForce', null); }
  var forced = params.get('theme') || session('alitero.themeForce');
  var fakeDate = params.get('themeDate') || session('alitero.themeDate');

  function currentDate() {
    var m = fakeDate && /^(\d{4})-(\d{2})-(\d{2})$/.exec(fakeDate);
    return m ? day(+m[1], +m[2], +m[3]) : new Date();
  }

  function seasonalTheme() {
    if (forced === 'off') return null;
    if (forced && findTheme(forced)) return findTheme(forced);
    return resolveTheme(currentDate());
  }

  /* --- Visitor preference ------------------------------------------- */
  function isDisabled() { try { return localStorage.getItem(STORAGE_KEY) === 'off'; } catch (e) { return false; } }
  function setDisabled(off) {
    try { if (off) localStorage.setItem(STORAGE_KEY, 'off'); else localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  }

  /* --- State --------------------------------------------------------- */
  var seasonal = null;      // theme that is "in season" right now (or null)
  var activeId = null;      // theme currently applied to the page
  var button = null;

  function applyAttribute() {
    var theme = seasonal && !isDisabled() ? seasonal : null;
    activeId = theme ? theme.id : null;
    if (theme) html.setAttribute('data-season', theme.id); else html.removeAttribute('data-season');

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      if (!meta.getAttribute('data-original')) meta.setAttribute('data-original', meta.getAttribute('content'));
      meta.setAttribute('content', theme ? theme.color : meta.getAttribute('data-original'));
    }
    return theme;
  }

  /** Re-evaluates the date. Cheap, so it is safe to call often. */
  function refresh() {
    var before = seasonal && seasonal.id;
    seasonal = seasonalTheme();
    var theme = applyAttribute();
    if ((seasonal && seasonal.id) !== before || (theme ? theme.id : null) !== particleThemeId) {
      syncUi();
    }
  }

  /* ===================================================================
     5. Decorations: falling snow / petals / flying bats (canvas)
     =================================================================== */
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var canvas = null, ctx = null, items = [], rafId = 0, W = 0, H = 0, dpr = 1;
  var particleThemeId = null, cfg = null;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function makeItem(first) {
    var size = rand(cfg.size[0], cfg.size[1]);
    var fly = cfg.mode === 'fly';
    return {
      x: fly ? (Math.random() < 0.5 ? -40 : W + 40) : rand(0, W),
      y: fly ? rand(H * 0.1, H * 0.7) : (first ? rand(0, H) : -20),
      size: size,
      glyph: cfg.glyphs ? cfg.glyphs[Math.floor(Math.random() * cfg.glyphs.length)] : null,
      vy: cfg.speed * (cfg.glyphs ? rand(0.6, 1.2) : 0.9 + size * 0.28),
      dir: 0, phase: rand(0, 6.28), sway: rand(0.3, 0.9), rot: rand(0, 6.28), spin: rand(-0.01, 0.01)
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var target = Math.min(cfg.max, Math.max(Math.round(cfg.max * 0.3), Math.round(W / (cfg.max > 50 ? 14 : 45))));
    while (items.length < target) { var it = makeItem(true); if (cfg.mode === 'fly') it.dir = it.x < 0 ? 1 : -1; items.push(it); }
    items.length = Math.min(items.length, target);
  }

  function frame() {
    ctx.clearRect(0, 0, W, H);
    var dark = html.getAttribute('data-theme') === 'dark';
    if (!cfg.glyphs) {
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,1)';
      ctx.strokeStyle = 'rgba(60,100,150,0.6)'; ctx.lineWidth = 1;      // blue-grey edge so snow shows on light pages
    } else {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    }
    for (var i = 0; i < items.length; i++) {
      var p = items[i];
      p.phase += 0.012;
      if (cfg.mode === 'fly') {
        if (p.dir === 0) p.dir = p.x < W / 2 ? 1 : -1;
        p.x += p.dir * cfg.speed * 1.6; p.y += Math.sin(p.phase * 3) * 0.9;
        if (p.x < -60 || p.x > W + 60) { items[i] = makeItem(false); items[i].dir = items[i].x < 0 ? 1 : -1; continue; }
      } else {
        p.y += p.vy; p.x += Math.sin(p.phase) * p.sway; p.rot += p.spin;
        if (p.y > H + 20) { items[i] = makeItem(false); continue; }
        if (p.x > W + 20) p.x = -20; else if (p.x < -20) p.x = W + 20;
      }
      if (cfg.glyphs) {
        ctx.save(); ctx.translate(p.x, p.y);
        if (cfg.mode === 'fall') ctx.rotate(p.rot);
        if (cfg.mode === 'fly' && p.dir < 0) ctx.scale(-1, 1);
        ctx.font = p.size + 'px serif'; ctx.fillText(p.glyph, 0, 0); ctx.restore();
      } else {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 6.2832); ctx.fill(); if (!dark) ctx.stroke();
      }
    }
    rafId = requestAnimationFrame(frame);
  }

  function stopParticles() {
    if (!canvas) return;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    canvas.remove(); canvas = ctx = null; items = []; particleThemeId = null; cfg = null;
  }

  function startParticles(theme) {
    stopParticles();
    if (!DECORATIONS || reduced || !theme || !document.body) return;
    cfg = theme.particles; particleThemeId = theme.id;
    canvas = document.createElement('canvas');
    canvas.className = 'season-fx';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    rafId = requestAnimationFrame(frame);
  }

  /* ===================================================================
     6. Header button + footer greeting
     =================================================================== */
  function syncUi() {
    if (!document.body) return;
    var theme = seasonal && !isDisabled() ? seasonal : null;

    // Header button: visible only while some holiday is in season.
    if (button) {
      button.hidden = !seasonal;
      if (seasonal) {
        button.textContent = seasonal.emoji;
        button.setAttribute('aria-pressed', theme ? 'true' : 'false');
        button.setAttribute('aria-label', theme ? 'Turn off the seasonal theme' : 'Turn on the seasonal theme');
        button.title = theme ? 'Seasonal theme: on' : 'Seasonal theme: off';
      }
    }

    // Footer greeting
    var old = document.querySelector('.season-greeting');
    if (old) old.remove();
    var bottom = document.querySelector('.footer-bottom');
    if (theme && bottom) {
      var p = document.createElement('p');
      p.className = 'season-greeting';
      p.textContent = theme.greeting(startOfDay(currentDate()));
      bottom.parentNode.insertBefore(p, bottom);
    }

    // Decorations
    if (theme) { if (particleThemeId !== theme.id) startParticles(theme); } else stopParticles();
  }

  function onToggle() {
    setDisabled(!isDisabled());
    applyAttribute();
    syncUi();
  }

  /* ===================================================================
     7. Start-up and automatic switching (no refresh needed)
     =================================================================== */
  refresh();   // runs now, before first paint (this script is in <head>)

  document.addEventListener('DOMContentLoaded', function () {
    var actions = document.querySelector('.header-actions');
    if (actions) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-btn season-toggle';
      button.hidden = true;
      button.addEventListener('click', onToggle);
      actions.insertBefore(button, document.getElementById('theme-toggle') || actions.firstChild);
    }
    syncUi();
  });

  // 1) Wake up just after the next local midnight.
  function scheduleMidnight() {
    var now = new Date();
    var next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    setTimeout(function () { refresh(); scheduleMidnight(); }, Math.max(1000, next - now));
  }
  scheduleMidnight();

  // 2) Timers sleep with the laptop, so also check when the tab returns and every minute.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  window.addEventListener('focus', refresh);
  setInterval(refresh, 60000);

  root.ThemeManager = api;
  api.refresh = refresh;
})(typeof window !== 'undefined' ? window : globalThis);
