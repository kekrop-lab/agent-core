// ui-board-reporter.js — the height reporter of the board (shared `stack/ui` layer; facts UI-BRD-35, UI-BRD-37).
//
// A classic script with no dependency and no configuration, in two uses that run the same bytes: ui-board.cjs reads it as text and
// adds it as a script element at the end of every web sample it copies for a state and of every composed page, and the Storybook
// preview templates of the platform layers import it for its side effect, so a story page of the built Storybook reports too.
//
// In a framed page it posts the content height of the page, in whole pixels, to the parent window at load and whenever the height
// changes. postMessage is the one channel that crosses the opaque origin a browser gives a page opened from file://, where the
// board page cannot read the document of its frame. In a page that is not framed it does nothing and styles nothing.
// In a page that holds frames (a composed page) it also sizes the frame a report comes from, then reports its own height.
// The text must stay pasteable inline into a script element, so it holds no closing-script and no comment-open sequence.
(function () {
  'use strict';

  if (typeof window === 'undefined' || window.parent === window) return;

  var TYPE = 'ui-board-height';
  var root = document.documentElement;
  var last = 0;

  // The height the content needs, not the height of the frame: with the frame taller than its content the root still lays out
  // at its own height, but scrollHeight is then the frame's. Only an overflow makes scrollHeight the larger and the right one.
  function height() {
    if (root.scrollHeight > root.clientHeight) return root.scrollHeight;
    return Math.ceil(root.getBoundingClientRect().height);
  }

  // 0 is a page that is not laid out (its frame is hidden); a report of it would collapse the frame, and the shown page reports again.
  function report() {
    var h = height();
    if (h > 0 && h !== last) {
      last = h;
      window.parent.postMessage({ type: TYPE, height: h }, '*');
    }
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.type !== TYPE || typeof data.height !== 'number' || !(data.height > 0)) return;
    var frames = document.getElementsByTagName('iframe');
    for (var i = 0; i < frames.length; i++) {
      // Only the window inside one of our own frames sizes it: a message from any other window is not a report for this page.
      if (frames[i].contentWindow === event.source) {
        frames[i].style.height = Math.ceil(data.height) + 'px';
        frames[i].setAttribute('scrolling', 'no');
        report();
        return;
      }
    }
  });
  window.addEventListener('load', report);
  window.addEventListener('resize', report);
  if (typeof ResizeObserver === 'function') new ResizeObserver(report).observe(root);
})();
