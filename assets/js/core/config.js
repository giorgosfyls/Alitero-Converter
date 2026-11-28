/* =====================================================================
   config.js — Settings you may want to change
   ---------------------------------------------------------------------
   Loaded only on pages that need it (currently contact.html).
   Edit the values below; nothing else in the code has to change.
   ===================================================================== */
(function () {
  'use strict';

  var Alitero = (window.Alitero = window.Alitero || {});

  Alitero.CONFIG = {

    /** Where messages from the contact form are sent (opens the visitor's email app). */
    contactEmail: 'giorgosinbond@gmail.com',

    /**
     * Optional: a form-service endpoint (Formspree, Getform ...), e.g.
     * 'https://formspree.io/f/xxxxxxxx'. When filled in, the contact form
     * sends the message in the background and visitors never need an email
     * app. When empty, the form falls back to opening their email app.
     */
    formEndpoint: ''
  };
})();
