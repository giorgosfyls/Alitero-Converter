/* =====================================================================
   contact-page.js — The contact form
   ---------------------------------------------------------------------
   How it works
     1. The visitor fills in name, email, subject and message.
     2. On Send we check the fields and show a clear message if
        something is missing or wrong.
     3. If everything is fine we open the visitor's own email app with
        the message already written (a mailto: link), addressed to the
        email in core/config.js.

   There is no server: the message is sent by the visitor's email app,
   not by this website. A success panel explains this and offers a
   fallback link in case no email app opened.
   ===================================================================== */
(function () {
  'use strict';

  var A = window.Alitero;
  var CONFIG = A.CONFIG;

  function $(id) { return document.getElementById(id); }

  var els = {
    form: $('contact-form'),
    name: $('contact-name'),
    email: $('contact-email'),
    subject: $('contact-subject'),
    message: $('contact-message'),
    count: $('message-count'),
    error: $('form-error'),
    success: $('success-panel'),
    fallbackLink: $('fallback-link'),
    fallbackEmail: $('fallback-email')
  };

  var MAX_MESSAGE = 1500; // mailto: links break when they get too long

  /* ===================================================================
     Small helpers
     =================================================================== */

  function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  /**
   * Shows (or clears) the error message above the Send button and,
   * when a field is given, marks it and moves the cursor there.
   */
  function setError(message, field) {
    els.error.textContent = message;
    els.error.hidden = !message;
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }

  function clearInvalidMarks() {
    [els.name, els.email, els.message].forEach(function (field) {
      field.removeAttribute('aria-invalid');
    });
  }

  /* ===================================================================
     Events
     =================================================================== */

  // Live character counter for the message.
  els.message.maxLength = MAX_MESSAGE;
  els.message.addEventListener('input', function () {
    els.count.textContent = els.message.value.length + ' / ' + MAX_MESSAGE;
  });

  // Typing in a field removes its red mark and the error text.
  els.form.addEventListener('input', function (event) {
    event.target.removeAttribute('aria-invalid');
    if (!els.error.hidden) setError('');
  });

  els.form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearInvalidMarks();
    setError('');

    var name = els.name.value.trim();
    var email = els.email.value.trim();
    var message = els.message.value.trim();

    // 1) Check the fields (first problem found is shown).
    if (!name) return setError('Please enter your name.', els.name);
    if (!email || !isValidEmail(email)) return setError('Please enter a valid email address.', els.email);
    if (message.length < 10) return setError('Please write a message of at least 10 characters.', els.message);

    var subjectText = els.subject.options[els.subject.selectedIndex].text;
    var mailSubject = '[Alitero] ' + subjectText + ' from ' + name;
    var mailBody = 'Name: ' + name + '\nEmail: ' + email + '\n\nMessage:\n' + message;
    var mailto = 'mailto:' + CONFIG.contactEmail +
      '?subject=' + encodeURIComponent(mailSubject) +
      '&body=' + encodeURIComponent(mailBody);

    // 2a) A form service is configured (Formspree, Getform ...): send in the
    //     background, so visitors never need an email app.
    if (CONFIG.formEndpoint) {
      var button = $('submit-button');
      button.disabled = true;
      fetch(CONFIG.formEndpoint, {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name, email: email, _subject: mailSubject, message: message })
      }).then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        $('success-title').textContent = 'Message sent!';
        $('success-text').textContent = 'Thank you. We will reply to ' + email + ' soon.';
        finish();
      }).catch(function () {
        // Network or service problem: fall back to the email app.
        openEmailApp(mailto);
      }).then(function () { button.disabled = false; });
      return;
    }

    // 2b) No form service: open the visitor's email app.
    openEmailApp(mailto);
  });

  /** Opens the email app and shows the "if nothing opened" fallback. */
  function openEmailApp(mailto) {
    window.location.href = mailto;
    els.fallbackLink.href = mailto;
    els.fallbackEmail.textContent = CONFIG.contactEmail;
    finish();
  }

  /** Shows the success panel and empties the form for the next message. */
  function finish() {
    els.success.hidden = false;
    els.success.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.form.reset();
    els.count.textContent = '0 / ' + MAX_MESSAGE;
  }

  // If a form service is configured, the "opens your email app" hint is not true.
  if (CONFIG.formEndpoint) $('send-hint').hidden = true;

  els.count.textContent = '0 / ' + MAX_MESSAGE;
})();
