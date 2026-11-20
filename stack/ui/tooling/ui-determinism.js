// ui-determinism.js — the screenshot determinism rules, as a browser module (shared `stack/ui` layer; facts UI-WEB-89..92).
//
// A classic script with no dependency and no configuration: a Storybook preview imports it for its side effect. When the page is
// driven by browser automation (navigator.webdriver is true) it puts the rules in a <style> element at once, while the module is
// evaluated, so the first paint of a story already has no animation and no transition. A person browsing in a normal browser keeps
// the real animations and transitions: without automation the module does nothing.
//
// This file is the single source of the rules text: ui-browser.cjs reads it from here (settle() injects the same rules after render,
// for the pages that do not import this module). Where `module` exists (Node, a bundler) the rules are module.exports.DETERMINISM_CSS;
// a bundler that has no `module` (an ES-module build) simply ignores that line.
(function () {
  'use strict';

  // Animations and transitions off, the caret transparent and the scroll behaviour auto.
  var DETERMINISM_CSS = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}';

  if (typeof module !== 'undefined' && module && module.exports) module.exports = { DETERMINISM_CSS: DETERMINISM_CSS };

  // Strictly `=== true`: a missing property or a truthy non-boolean is not automation.
  if (typeof navigator !== 'undefined' && navigator && navigator.webdriver === true && typeof document !== 'undefined' && document) {
    var style = document.createElement('style');
    style.setAttribute('data-ui-determinism', '');
    style.textContent = DETERMINISM_CSS;
    (document.head || document.documentElement).appendChild(style);
  }
})();
