// Cycle check of stack/angular (invariants.md#layers, #feature-entry and #linter; fact UI-ANG-29): features may not
// form an import cycle among themselves, and neither may the groups of the palette. Shipped beside
// eslint.boundaries.mjs, which registers it as `angular-boundaries/no-cycle` with the directories of `ui` and
// `features`. The rule itself is shared with stack/react and vendored with stack/ui-web.
import { noCycleRule } from '../../ui-web/tooling/ui-web-no-cycle.mjs';

export default noCycleRule({ prefix: 'angular-boundaries', sourceFile: /\.tsx?$/ });
