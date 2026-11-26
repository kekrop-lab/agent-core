// prettier.config.cjs — the shared Prettier config of the two TypeScript UI layers (stack/ui-web and
// stack/ui-react-native; facts UI-FMT-1, UI-FMT-2). One source, vendored once with stack/ui, so neither layer carries a
// copy. A project's own config at the repository root is one line:
//
//   module.exports = require('./.claude/stack/ui/tooling/prettier.config.cjs');
//
// Everything not set here is the Prettier default, so a formatting change between two Prettier versions is the
// only thing that can move the output; the layers pin the version for that reason (their README tables).
//
// The Angular parser is given to the HTML files under a `src` directory only (the application templates, which
// use the `@if`/`@for` control flow and `@let`): the design mockups and the samples are plain HTML, and the
// default HTML parser must stay the one that formats them if someone runs Prettier on them by hand. A React
// Native project has no HTML templates, so the override matches nothing there.

'use strict';

module.exports = {
  printWidth: 120,
  singleQuote: true,
  overrides: [{ files: '**/src/**/*.html', options: { parser: 'angular' } }],
};
