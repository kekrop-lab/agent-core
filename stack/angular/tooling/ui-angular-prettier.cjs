// ui-angular-prettier.cjs — the Prettier override entries of stack/angular (UI-ANG-80), declared by `prettierOverrides` in
// `layer.json` and collected by the shared config of stack/ui.
//
// The `angular` parser keeps the control flow `@if`/`@for` and the `@let` declarations of a template. It is given to the
// HTML files under a `src` directory only (the application templates): the design mockups and the samples are plain HTML,
// and the default HTML parser must stay the one that formats them if someone runs Prettier on them by hand.

'use strict';

module.exports = [{ files: '**/src/**/*.html', options: { parser: 'angular' } }];
