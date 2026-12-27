// tests/lib/ui-structure-cases.cjs — the cases of tests/ui-structure.test.sh (facts UI-SCK-7 to UI-SCK-16 and
// UI-SCK-19, UI-SCK-21 to UI-SCK-31, UI-SCK-33 and UI-STP-12): the structure checks of stack/ui/tooling/ui-structure.cjs, run as the CI job runs them, and the job
// fragment stack/ui/ci/ui-structure.yml. Every check has a fixture that passes and a fixture that fails with the exact
// finding lines, for both the Angular and the React Native adapter (tests/lib/ui-structure-fixture.cjs); the release
// checkpoint has both outcomes of the rule that a screen with code decides the roots. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-structure-fixture.cjs');
const yaml = require('./mini-yaml.cjs');
const rules = require('./ci-rules-eval.cjs');
const { stackDir } = require('./ui-layers.cjs');

const repo = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(stackDir(), 'ui', 'tooling', 'ui-structure.cjs');
const { ENT } = fx;

const OK = 'ui-structure: OK\n';
const L = (p, rule, msg) => `${p}: [ui-structure/${rule}] ${msg}`;
const out = (...lines) => `${lines.join('\n')}\n`;
const verdict = (n) => `ui-structure: ${n} findings`;
const exec = (root, ...args) => run(SCRIPT, ['check', '--root', root, ...args]);

// A project of the platform with the changes `over`, and what `check` says of it. `config` is the content of
// .claude/ui-structure.json, when the case has one.
function project(platform, over, ...args) {
  return projectWith(platform, over, null, ...args);
}
function projectWith(platform, over, config, ...args) {
  const root = tmp(`sck-${platform}`);
  fx.build(root, platform, over);
  if (config !== null) put(root, '.claude/ui-structure.json', typeof config === 'string' ? config : JSON.stringify(config));
  return { root, res: exec(root, ...args) };
}
// The expectation of one case: the exact standard output and the exit code.
function expectRun(label, res, status, stdout) {
  eq(`${label}: exit code`, status, res.status);
  eq(`${label}: output`, stdout, res.stdout);
}

for (const platform of ['angular', 'rn']) {
  const P = (s) => `${platform}: ${s}`;
  const foreignName = platform === 'angular' ? 'p' : 'Text';
  const here = (root, key, needle) => fx.where(root, fx.fileOf(platform, key), needle);

  // ---- the default project passes every check, with and without --release --------------------------------------------------------------
  {
    const { res } = project(platform, {});
    expectRun(P('UI-SCK-7 a clean project'), res, 0, OK);
    const rel = project(platform, {}, '--release');
    expectRun(P('UI-SCK-7 a clean project with --release'), rel.res, 0, OK);
  }

  // ---- UI-SCK-9: base-palette -------------------------------------------------------------------------------------------------------------------
  {
    const { root, res } = project(platform, { button: { tpl: ['use:icon', 'foreign'] } });
    expectRun(P('UI-SCK-9 a base element that uses a base element'), res, 1,
      out(L(ENT.button.dir, 'base-palette', `uses the palette entity DS-ICON (${ENT.icon.dir}) at ${here(root, 'button', fx.useText(platform, 'icon'))}`), verdict(1)));
    const blk = project(platform, { button: { tpl: ['use:field'] } });
    expectRun(P('UI-SCK-9 a base element that uses a block'), blk.res, 1,
      out(L(ENT.button.dir, 'base-palette', `uses the palette entity DS-FIELD (${ENT.field.dir}) at ${here(blk.root, 'button', fx.useText(platform, 'field'))}`), verdict(1)));
    // internal markup is free, and a screen or a layout is no palette entity
    const ok = project(platform, { button: { tpl: ['foreign', 'foreign', 'container'] } });
    expectRun(P('UI-SCK-9 a base element with internal markup passes'), ok.res, 0, OK);
    const scr = project(platform, { button: { tpl: ['use:home'] } });
    expectRun(P('UI-SCK-9 a use of a screen is no use of a palette entity'), scr.res, 0, OK);
  }

  // ---- UI-SCK-10: composition of a screen and a layout ----------------------------------------------------------------------------------------
  {
    const a = project(platform, { home: { tpl: ['use:form', 'use:button'], passport: { builtFrom: ['DS-LOGIN-FORM', 'DS-BUTTON'] } } });
    expectRun(P('UI-SCK-10 a screen that uses a base element'), a.res, 1,
      out(L(ENT.home.dir, 'composition', `uses the base ${ENT.button.dir}, not a block, at ${here(a.root, 'home', fx.useText(platform, 'button'))}`), verdict(1)));
    const b = project(platform, { home: { tpl: ['use:form', 'foreign'] } });
    expectRun(P('UI-SCK-10 a screen with an element that is no block and no container'), b.res, 1,
      out(L(ENT.home.dir, 'composition', `element ${foreignName} is neither a block nor a layout container, at ${here(b.root, 'home', platform === 'angular' ? '<p>' : '<Text')}`), verdict(1)));
    const c = project(platform, { main: { tpl: ['use:form', 'use:home', 'slot'] } });
    expectRun(P('UI-SCK-10 a layout that uses a screen'), c.res, 1,
      out(L(ENT.main.dir, 'composition', `uses the screen ${ENT.home.dir}, not a block, at ${here(c.root, 'main', fx.useText(platform, 'home'))}`), verdict(1)));
    const d = project(platform, { home: { tpl: ['use:form', 'use:main'] } });
    expectRun(P('UI-SCK-10 a screen that uses a layout'), d.res, 1,
      out(L(ENT.home.dir, 'composition', `uses the layout ${ENT.main.dir}, not a block, at ${here(d.root, 'home', fx.useText(platform, 'main'))}`), verdict(1)));
    const e = project(platform, { main: { tpl: ['use:form', 'foreign', 'slot'] } });
    expectRun(P('UI-SCK-10 a layout with an element that is no block and no container'), e.res, 1,
      out(L(ENT.main.dir, 'composition', `element ${foreignName} is neither a block nor a layout container, at ${here(e.root, 'main', platform === 'angular' ? '<p>' : '<Text')}`), verdict(1)));
    // blocks, layout containers and the slot of a layout are allowed
    const ok = project(platform, { home: { tpl: ['container', 'use:form', 'container'] }, main: { tpl: ['container', 'use:form', 'slot'] } });
    expectRun(P('UI-SCK-10 blocks and layout containers pass, and a slot of a layout'), ok.res, 0, OK);
  }

  // ---- UI-SCK-11: nested-screen ---------------------------------------------------------------------------------------------------------------------
  {
    const a = project(platform, { home: { tpl: ['use:form', 'use:other'] } });
    expectRun(P('UI-SCK-11 a screen that embeds a screen is `nested-screen` and no composition finding'), a.res, 1,
      out(L(ENT.home.dir, 'nested-screen', `embeds the screen ${ENT.other.dir} at ${here(a.root, 'home', fx.useText(platform, 'other'))}`), verdict(1)));
    if (platform === 'angular') {
      const s = project(platform, { home: { tpl: ['use:form', 'slot'] } });
      expectRun(P('UI-SCK-11 a router-outlet in a screen is a slot a screen does not have'), s.res, 1,
        out(L(ENT.home.dir, 'nested-screen', `has a slot, a screen embeds no screen, at ${here(s.root, 'home', '<router-outlet>')}`), verdict(1)));
    } else {
      const s = project(platform, { home: { tpl: ['use:form', 'slot'] } });
      expectRun(P('UI-SCK-11 in React Native the place of a screen is an expression, not a slot'), s.res, 0, OK);
    }
  }

  // ---- UI-SCK-12: built-from -------------------------------------------------------------------------------------------------------------------------
  {
    const a = project(platform, { form: { passport: { builtFrom: ['DS-BUTTON'] } } });
    expectRun(P('UI-SCK-12 a block whose passport lacks what the template uses'), a.res, 1,
      out(L(ENT.form.dir, 'built-from', 'builtFrom differs from the template: missing DS-FIELD'), verdict(1)));
    const b = project(platform, { form: { passport: { builtFrom: ['DS-BUTTON', 'DS-FIELD', 'DS-ICON'] } } });
    expectRun(P('UI-SCK-12 a block whose passport lists what the template does not use'), b.res, 1,
      out(L(ENT.form.dir, 'built-from', 'builtFrom differs from the template: extra DS-ICON'), verdict(1)));
    const c = project(platform, { form: { passport: { builtFrom: ['DS-ICON'] } } });
    expectRun(P('UI-SCK-12 both lists, each sorted'), c.res, 1,
      out(L(ENT.form.dir, 'built-from', 'builtFrom differs from the template: missing DS-BUTTON, DS-FIELD; extra DS-ICON'), verdict(1)));
    // UI-STP-5, UI-STR-18: an empty builtFrom is valid exactly when the template uses no base element and no block
    const lay = project(platform, { field: { tpl: ['container', 'slot'], passport: { builtFrom: [] } } });
    expectRun(P('UI-STR-18 a layout block with an empty builtFrom and no use passes'), lay.res, 0, OK);
    const layRel = project(platform, { field: { tpl: ['container', 'slot'], passport: { builtFrom: [] } } }, '--release');
    expectRun(P('UI-STR-18 a layout block passes the release checkpoint too'), layRel.res, 0, OK);
    const emp = project(platform, { field: { passport: { builtFrom: [] } } });
    expectRun(P('UI-STP-5 an empty builtFrom on a block whose template uses DS-BUTTON is a built-from mismatch'), emp.res, 1,
      out(L(ENT.field.dir, 'built-from', 'builtFrom differs from the template: missing DS-BUTTON'), verdict(1)));
    const d = project(platform, { home: { passport: { builtFrom: ['DS-LOGIN-FORM', 'DS-FIELD'] } } });
    expectRun(P('UI-SCK-12 a screen whose passport lists a block its template does not use'), d.res, 1,
      out(L(ENT.home.dir, 'built-from', 'builtFrom differs from the template: extra DS-FIELD'), verdict(1)));
    const e = project(platform, { main: { passport: { slots: [{ name: 'header', blocks: [] }, { name: 'content', blocks: [] }] } } });
    expectRun(P('UI-SCK-12 a layout is judged by the union of the blocks of its slots'), e.res, 1,
      out(L(ENT.main.dir, 'built-from', 'builtFrom differs from the template: missing DS-LOGIN-FORM'), verdict(1)));
    // the union of the slots, a base element not judged, an entity with no code not judged
    const ok = project(platform, { main: { passport: { slots: [{ name: 'header', blocks: ['DS-LOGIN-FORM'] }, { name: 'content', blocks: ['DS-LOGIN-FORM'] }] } }, button: { passport: {} } });
    expectRun(P('UI-SCK-12 a layout whose slots hold the used blocks passes, so does a base element'), ok.res, 0, OK);
    const nc = project(platform, { icon: { code: false }, form: { code: false, passport: { builtFrom: ['DS-ICON'] } }, home: { code: false }, main: { tpl: ['slot'], passport: { slots: [{ name: 'content', blocks: [] }] } } });
    expectRun(P('UI-SCK-12 an entity with no code has no template and is not judged'), nc.res, 0, OK);
    // an entity whose template cannot be read is not judged either: only the template finding
    const bad = platform === 'angular'
      ? { files: { 'home.component.ts': "import { Component } from '@angular/core';\n@Component({ selector: 'app-home', template: TEMPLATE })\nexport class X {}\n" } }
      : { files: { 'Home.tsx': 'export const X = 1;\n/* never closed\n' } };
    const u = project(platform, { home: Object.assign({ passport: { builtFrom: ['DS-LOGIN-FORM', 'DS-ICON'] } }, bad) });
    const file = fx.fileOf(platform, 'home');
    expectRun(P('UI-SCK-12 an entity with an unreadable template is judged by `template` alone'), u.res, 1,
      out(L(ENT.home.dir, 'template', `cannot be read: ${platform === 'angular' ? 'template is not a string literal' : 'unterminated comment'} at ${file}:2`), verdict(1)));
  }

  // ---- UI-SCK-13: design-first ----------------------------------------------------------------------------------------------------------------------
  {
    const a = project(platform, { icon: { noPassport: true } });
    expectRun(P('UI-SCK-13 a folder with code and no passport'), a.res, 1,
      out(L(ENT.icon.dir, 'design-first', 'has code and no design/icon.json'), verdict(1)));
    // the same without --release: the merge gate runs on every run; and with it
    const r = exec(a.root, '--release');
    expectRun(P('UI-SCK-13 the merge gate also runs with --release'), r, 1, out(L(ENT.icon.dir, 'design-first', 'has code and no design/icon.json'), verdict(1)));
    // no code: a folder of nothing, of a test, a story, a declaration, a design/ file; or a path of no shape
    const root = tmp(`sck13-${platform}`);
    fx.build(root, platform);
    put(root, 'src/ui/base/controls/empty/.gitkeep', '');
    put(root, 'src/ui/base/controls/tested/tested.spec.ts', 'export {};\n');
    put(root, 'src/ui/base/controls/tested/tested.test.tsx', 'export {};\n');
    put(root, 'src/ui/base/controls/tested/tested.stories.ts', 'export {};\n');
    put(root, 'src/ui/base/controls/tested/types.d.ts', 'export {};\n');
    put(root, 'src/ui/base/controls/tested/readme.md', '# x\n');
    put(root, 'src/ui/base/controls/designed/design/samples/x.html', '<p></p>\n');
    put(root, 'src/lib/thing/thing.ts', 'export {};\n');
    put(root, 'src/features/core/other/x/x.ts', 'export {};\n');
    put(root, 'node_modules/pkg/src/ui/base/controls/dep/dep.ts', 'export {};\n');
    expectRun(P('UI-SCK-13 a folder with no code, a path of no shape and node_modules are not reported'), exec(root), 0, OK);
    // UI-ENT-2: the _support helper folder of a group or a domain is no entity folder, so its code is not reported
    const sup = tmp(`sck13-support-${platform}`);
    fx.build(sup, platform);
    put(sup, 'src/ui/base/controls/_support/helper/helper.ts', 'export {};\n');
    put(sup, 'src/ui/blocks/forms/_support/helper/helper.ts', 'export {};\n');
    put(sup, 'src/ui/blocks/forms/_support/x.ts', 'export {};\n');
    expectRun(P('UI-SCK-13 UI-ENT-2 the _support folder of a group and of a domain is not reported'), exec(sup), 0, OK);
    // a _support that is a block of a feature for another reason is an entity folder and is reported
    const sup2 = tmp(`sck13-support-feature-${platform}`);
    fx.build(sup2, platform);
    put(sup2, 'src/features/core/blocks/_support/_support.ts', 'export {};\n');
    expectRun(P('UI-SCK-13 UI-ENT-2 a _support folder that is a block of a feature keeps its shape and is reported'), exec(sup2), 1,
      out(L('src/features/core/blocks/_support', 'design-first', 'has code and no design/_support.json'), verdict(1)));
    // code at any depth, of each kind
    for (const [file, label] of [['inner/deep/x.ts', 'ts'], ['x.tsx', 'tsx'], ['x.js', 'js'], ['x.jsx', 'jsx'], ['x.html', 'html']]) {
      const deep = tmp(`sck13-deep-${platform}`);
      fx.build(deep, platform);
      put(deep, `src/ui/base/controls/draft/${file}`, 'x\n');
      expectRun(P(`UI-SCK-13 a .${label} file at any depth is code`), exec(deep), 1, out(L('src/ui/base/controls/draft', 'design-first', 'has code and no design/draft.json'), verdict(1)));
    }
  }

  // ---- UI-SCK-14: the release checkpoint ----------------------------------------------------------------------------------------------------------
  {
    // a screen with code reaches a layout, a block and a base element that have a design/ folder and no code
    const over = { main: { code: false }, form: { code: false, passport: { builtFrom: ['DS-BUTTON', 'DS-ICON'] } }, icon: { code: false }, home: { tpl: ['container'] } };
    const a = project(platform, over, '--release');
    expectRun(P('UI-SCK-14 a screen with code reaching entities with no code fails the release'), a.res, 1,
      out(
        L(ENT.main.dir, 'release-design', `has no code but is reached from the screen ${ENT.home.dir}`),
        L(ENT.home.dir, 'built-from', 'builtFrom differs from the template: extra DS-LOGIN-FORM'),
        L(ENT.icon.dir, 'release-design', `has no code but is reached from the screen ${ENT.home.dir}`),
        L(ENT.form.dir, 'release-design', `has no code but is reached from the screen ${ENT.home.dir}`),
        verdict(4),
      ));
    expectRun(P('UI-SCK-14 without --release the checkpoint does not run and lists nothing'), exec(a.root), 1,
      out(L(ENT.home.dir, 'built-from', 'builtFrom differs from the template: extra DS-LOGIN-FORM'), verdict(1)));

    // a screen with no code is no root: it and its parts with no code are listed, and the release passes
    const over2 = { home: { code: false }, other: {}, form: { code: false }, icon: { code: false }, main: { tpl: ['slot'], passport: { slots: [{ name: 'content', blocks: [] }] } } };
    const b = project(platform, over2, '--release');
    expectRun(P('UI-SCK-14 a screen with no code and its parts with no code are listed, not failed'), b.res, 0,
      out(`designed, not implemented: ${ENT.home.dir}`, `designed, not implemented: ${ENT.icon.dir}`, `designed, not implemented: ${ENT.form.dir}`, OK.trimEnd()));
    expectRun(P('UI-SCK-14 the same project without --release prints no such line'), exec(b.root), 0, OK);

    // a reference that names no entity reaches nothing
    const c = project(platform, { other: { code: false, passport: { layout: 'nowhere', builtFrom: ['DS-GHOST'] } } }, '--release');
    expectRun(P('UI-SCK-14 a reference that names no entity reaches nothing'), c.res, 0, out(`designed, not implemented: ${ENT.other.dir}`, OK.trimEnd()));

    // the first screen with code in byte order is named
    const d = project(platform, { main: { code: false } }, '--release');
    expectRun(P('UI-SCK-14 the screen named is the first with code in byte order'), d.res, 1,
      out(L(ENT.main.dir, 'release-design', `has no code but is reached from the screen ${ENT.home.dir}`), verdict(1)));
  }

  // ---- UI-SCK-15: template and entity ------------------------------------------------------------------------------------------------------------
  {
    const bad = platform === 'angular'
      ? { files: { 'field.component.ts': "import { Component } from '@angular/core';\n\n@Component({\n  selector: 'ds-field',\n  templateUrl: URL,\n})\nexport class X {}\n" } }
      : { files: { 'Field.tsx': "export const X = 1;\n\nconst s = 'never closed;\n" } };
    const a = project(platform, { field: bad });
    const reason = platform === 'angular' ? 'templateUrl is not a string literal at src/ui/blocks/forms/field/field.component.ts:5' : 'unterminated string at src/ui/blocks/forms/field/Field.tsx:3';
    expectRun(P('UI-SCK-15 a template that cannot be read is a finding, never a silent pass'), a.res, 1,
      out(L(ENT.field.dir, 'template', `cannot be read: ${reason}`), verdict(1)));
    // a problem of the discovery is `entity`, and the entity is judged by no other rule
    const b = project(platform, { icon: { passport: { level: 'block' }, tpl: ['use:button'] } });
    expectRun(P('UI-SCK-15 a problem of the discovery is an `entity` finding and the entity is judged by no other rule'), b.res, 1,
      out(L(ENT.icon.dir, 'entity', 'level-mismatch: "level" "block" differs from the level "base" that the path gives'), verdict(1)));
  }

  // ---- UI-SCK-19: a block built from base elements and blocks only -------------------------------------------------------------------------
  {
    const a = project(platform, { field: { tpl: ['use:button', 'use:home'] } });
    expectRun(P('UI-SCK-19 a block that uses a screen'), a.res, 1,
      out(L(ENT.field.dir, 'composition', `uses the screen ${ENT.home.dir}, not a base element or a block, at ${here(a.root, 'field', fx.useText(platform, 'home'))}`), verdict(1)));
    const b = project(platform, { field: { tpl: ['use:button', 'use:main'] } });
    expectRun(P('UI-SCK-19 a block that uses a layout'), b.res, 1,
      out(L(ENT.field.dir, 'composition', `uses the layout ${ENT.main.dir}, not a base element or a block, at ${here(b.root, 'field', fx.useText(platform, 'main'))}`), verdict(1)));
    const ok = project(platform, { field: { tpl: ['use:button', 'foreign', 'container'] }, form: { tpl: ['use:field', 'use:button', 'foreign'] } });
    expectRun(P('UI-SCK-19 a block with base elements, blocks and markup of its own passes'), ok.res, 0, OK);
  }

  // ---- UI-SCK-21 to UI-SCK-23, UI-STP-12: base-pair -----------------------------------------------------------------------------------------
  {
    // FIELD is built from the base element ICON and the part element BUTTON; ICON has no other user
    const pair = (extra) => Object.assign({ field: { passport: { builtFrom: ['DS-ICON', 'DS-BUTTON'] }, tpl: ['use:icon', 'use:button'] } }, extra);
    const cfg = { partElements: ['DS-BUTTON'] };
    const finding = L(ENT.field.dir, 'base-pair', `is built only from the base element ${ENT.icon.dir} and the part elements DS-BUTTON; merge them into one base element that draws its own parts (UI-STR-2)`);
    expectRun(P('UI-SCK-21 a block of one base element and a part element is reported, naming both'), projectWith(platform, pair(), cfg).res, 1, out(finding, verdict(1)));
    expectRun(P('UI-SCK-23 the rule fails on every run, with --release too'), projectWith(platform, pair(), cfg, '--release').res, 1, out(finding, verdict(1)));
    // the part IDs are sorted and comma-separated; a repeated ID counts once
    const two = projectWith(platform, { field: { passport: { builtFrom: ['DS-ICON', 'DS-LOGIN-FORM', 'DS-BUTTON'] }, tpl: ['use:icon', 'use:form', 'use:button'] } }, { partElements: ['DS-LOGIN-FORM', 'DS-BUTTON', 'DS-BUTTON'] });
    expectRun(P('UI-SCK-23 several part elements are sorted and comma-separated'), two.res, 1,
      out(L(ENT.field.dir, 'base-pair', `is built only from the base element ${ENT.icon.dir} and the part elements DS-BUTTON, DS-LOGIN-FORM; merge them into one base element that draws its own parts (UI-STR-2)`), verdict(1)));

    expectRun(P('UI-SCK-22 no config file: the rule finds nothing'), projectWith(platform, pair(), null).res, 0, OK);
    expectRun(P('UI-SCK-23 an empty part list: the rule finds nothing'), projectWith(platform, pair(), { partElements: [] }).res, 0, OK);
    expectRun(P('UI-SCK-22 a config without the key is all defaults'), projectWith(platform, pair(), {}).res, 0, OK);

    // the pair removed: the block is built from the base element alone, or from part elements alone
    expectRun(P('UI-SCK-21 a block built from the base element alone is no pair'), projectWith(platform, { field: { passport: { builtFrom: ['DS-ICON'] }, tpl: ['use:icon'] } }, cfg).res, 0, OK);
    expectRun(P('UI-SCK-21 a block built from part elements alone is no pair'), projectWith(platform, {}, cfg).res, 0, OK);
    expectRun(P('UI-SCK-21 a block with a second base element that is no part is no pair'),
      projectWith(platform, pair(), { partElements: ['DS-LOGIN-FORM'] }).res, 0, OK);

    // a second user of the base element: a block, a screen or a slot of a layout
    expectRun(P('UI-SCK-21 a base element used by another block is no pair'),
      projectWith(platform, pair({ form: { passport: { builtFrom: ['DS-FIELD', 'DS-ICON'] }, tpl: ['use:field', 'use:icon'] } }), cfg).res, 0, OK);
    expectRun(P('UI-SCK-21 a base element listed by a screen is no pair'),
      projectWith(platform, pair({ home: { passport: { builtFrom: ['DS-LOGIN-FORM', 'DS-ICON'] }, code: false } }), cfg).res, 0, OK);
    expectRun(P('UI-SCK-21 a base element in a slot of a layout is no pair'),
      projectWith(platform, pair({ main: { passport: { slots: [{ name: 'header', blocks: ['DS-LOGIN-FORM', 'DS-ICON'] }] }, code: false } }), cfg).res, 0, OK);

    // never reported: a layout block, a block of a block, an unknown ID, an entity with a problem
    expectRun(P('UI-SCK-23 a layout block with an empty builtFrom is not reported'), projectWith(platform, { field: { passport: { builtFrom: [] }, tpl: ['foreign'] } }, cfg).res, 0, OK);
    expectRun(P('UI-SCK-23 a block whose one non-part ID is a block is not reported'),
      projectWith(platform, { form: { passport: { builtFrom: ['DS-FIELD', 'DS-BUTTON'] } } }, cfg).res, 0, OK);
    // the ghost ID is the template mismatch of `built-from`, and no pair
    expectRun(P('UI-SCK-23 a block whose one non-part ID names no entity is not reported'),
      projectWith(platform, { field: { passport: { builtFrom: ['DS-GHOST', 'DS-BUTTON'] } } }, cfg).res, 1,
      out(L(ENT.field.dir, 'built-from', 'builtFrom differs from the template: extra DS-GHOST'), verdict(1)));
    const broken = projectWith(platform, pair({ field: { passport: { builtFrom: ['DS-ICON', 'DS-BUTTON'], extends: 'DS-ABSENT@1' }, tpl: ['use:icon', 'use:button'] } }), cfg);
    check(P('UI-SCK-23 an entity with a problem is judged by the `entity` rule alone'), !broken.res.stdout.includes('base-pair') && broken.res.stdout.includes('[ui-structure/entity]'), broken.res.stdout);

    // UI-STP-12: the opt-out
    expectRun(P('UI-STP-12 a reason in singleUserBase waives the rule for the block'),
      projectWith(platform, pair({ field: { passport: { builtFrom: ['DS-ICON', 'DS-BUTTON'], singleUserBase: 'the second user lands next week' }, tpl: ['use:icon', 'use:button'] } }), cfg).res, 0, OK);
    const bad = (label, value, shown) => {
      const r = projectWith(platform, pair({ field: { passport: { builtFrom: ['DS-ICON', 'DS-BUTTON'], singleUserBase: value }, tpl: ['use:icon', 'use:button'] } }), cfg);
      expectRun(P(`UI-STP-12 ${label} is a malformed passport, reported and not waived`), r.res, 1,
        out(L(ENT.field.dir, 'entity', `malformed: "singleUserBase" must be a string with at least one character other than whitespace, got ${shown}`), verdict(1)));
    };
    bad('an empty reason', '', '""');
    bad('a whitespace reason', ' \t ', JSON.stringify(' \t '));
    bad('a reason that is no string', true, 'true');
    // the key on a passport of another level is ignored
    expectRun(P('UI-STP-12 the key on a base passport is ignored'), projectWith(platform, { icon: { passport: { singleUserBase: '' } } }, cfg).res, 0, OK);
  }

  // ---- UI-SCK-25, UI-SCK-26: domain-word ---------------------------------------------------------------------------------------------------
  {
    const named = (id, extra) => Object.assign({ icon: { passport: { id } } }, extra);
    const finding = (id, word) => L(ENT.icon.dir, 'domain-word', `its ID ${id} has the domain word ${word}; a base element is named by what it is, not by a product domain (UI-DSG-39)`);
    const r = projectWith(platform, named('DS-ACME-ICON'), { domainWords: ['ACME'] });
    expectRun(P('UI-SCK-26 a listed word as a segment is one finding at the base folder'), r.res, 1, out(finding('DS-ACME-ICON', 'ACME'), verdict(1)));
    expectRun(P('UI-SCK-26 the rule fails on every run, with --release too'), projectWith(platform, named('DS-ACME-ICON'), { domainWords: ['ACME'] }, '--release').res, 1, out(finding('DS-ACME-ICON', 'ACME'), verdict(1)));
    expectRun(P('UI-SCK-26 an unlisted word is no finding'), projectWith(platform, named('DS-ACME-ICON'), { domainWords: ['WIDGETCO'] }).res, 0, OK);
    expectRun(P('UI-SCK-26 a word inside a segment is no finding (ROW against DS-ARROW)'), projectWith(platform, named('DS-ARROW'), { domainWords: ['ROW'] }).res, 0, OK);
    expectRun(P('UI-SCK-26 the match ignores case and the finding shows the word as listed'), projectWith(platform, named('DS-ACME-ICON'), { domainWords: ['acme'] }).res, 1, out(finding('DS-ACME-ICON', 'acme'), verdict(1)));
    expectRun(P('UI-SCK-25 a word repeated in another case counts once'), projectWith(platform, named('DS-ACME-ICON'), { domainWords: ['ACME', 'Acme'] }).res, 1, out(finding('DS-ACME-ICON', 'ACME'), verdict(1)));
    expectRun(P('UI-SCK-26 two listed words in one ID are two findings'), projectWith(platform, named('DS-ACME-WIDGETCO'), { domainWords: ['WIDGETCO', 'ACME'] }).res, 1,
      out(finding('DS-ACME-WIDGETCO', 'ACME'), finding('DS-ACME-WIDGETCO', 'WIDGETCO'), verdict(2)));
    expectRun(P('UI-SCK-25 an empty list switches the rule off'), projectWith(platform, named('DS-ACME-ICON'), { domainWords: [] }).res, 0, OK);
    expectRun(P('UI-SCK-25 no config: the rule finds nothing'), projectWith(platform, named('DS-ACME-ICON'), null).res, 0, OK);
    expectRun(P('UI-SCK-25 a word that no ID carries is valid'), projectWith(platform, {}, { domainWords: ['NOSUCHWORD'] }).res, 0, OK);
    // a block is named by its use: the word in a block ID is never reported
    expectRun(P('UI-SCK-26 the same word in a block ID is no finding'),
      projectWith(platform, {}, { domainWords: ['FIELD'] }).res, 0, OK);
  }

  // ---- UI-SCK-27, UI-SCK-28: domain-word on the own variant and state names of a base element ----------------------------------------
  {
    const sample = `${ENT.icon.dir}/design/samples/default.html`;
    const withNames = (variants, stateNames) => ({ icon: { passport: { variants, states: [{ name: 'default', sample }, ...stateNames.map((name) => ({ name, sample }))] } } });
    const nameFinding = (dir, kind, name, word) => L(dir, 'domain-word', `its ${kind} ${name} has the domain word ${word}; a variant or a state is named by its look (UI-STR-13)`);
    const cfg = { domainWords: ['deck'] };
    const icon = ENT.icon.dir;
    expectRun(P('UI-SCK-27 a variant with a listed word as a segment is one finding at the base folder'),
      projectWith(platform, withNames(['deck-nav'], []), cfg).res, 1, out(nameFinding(icon, 'variant', 'deck-nav', 'deck'), verdict(1)));
    expectRun(P('UI-SCK-27 a state with a listed word as a segment is one finding at the base folder'),
      projectWith(platform, withNames([], ['deck-nav']), cfg).res, 1, out(nameFinding(icon, 'state', 'deck-nav', 'deck'), verdict(1)));
    expectRun(P('UI-SCK-27 the rule fails with --release too'),
      projectWith(platform, withNames(['deck-nav'], []), cfg, '--release').res, 1, out(nameFinding(icon, 'variant', 'deck-nav', 'deck'), verdict(1)));
    expectRun(P('UI-SCK-27 the match ignores case and the finding shows the word as listed'),
      projectWith(platform, withNames(['deck-nav'], []), { domainWords: ['DECK'] }).res, 1, out(nameFinding(icon, 'variant', 'deck-nav', 'DECK'), verdict(1)));
    expectRun(P('UI-SCK-27 a word in the middle or at the end of a name is a segment too'),
      projectWith(platform, withNames(['top-deck-nav', 'nav-deck'], []), cfg).res, 1,
      out(nameFinding(icon, 'variant', 'nav-deck', 'deck'), nameFinding(icon, 'variant', 'top-deck-nav', 'deck'), verdict(2)));
    expectRun(P('UI-SCK-27 a word as a part of a segment is no finding, and a plural is not matched'),
      projectWith(platform, withNames(['decked', 'decks-nav', 'redeck'], ['decked']), cfg).res, 0, OK);
    expectRun(P('UI-SCK-27 a name that is both a variant and a state is two findings'),
      projectWith(platform, withNames(['deck-nav'], ['deck-nav']), cfg).res, 1,
      out(nameFinding(icon, 'state', 'deck-nav', 'deck'), nameFinding(icon, 'variant', 'deck-nav', 'deck'), verdict(2)));
    expectRun(P('UI-SCK-27 two listed words in one name are two findings'),
      projectWith(platform, withNames(['deck-lane-nav'], []), { domainWords: ['lane', 'deck'] }).res, 1,
      out(nameFinding(icon, 'variant', 'deck-lane-nav', 'deck'), nameFinding(icon, 'variant', 'deck-lane-nav', 'lane'), verdict(2)));
    expectRun(P('UI-SCK-27 an empty domainWords finds nothing'), projectWith(platform, withNames(['deck-nav'], ['deck-nav']), { domainWords: [] }).res, 0, OK);
    expectRun(P('UI-SCK-27 no config finds nothing'), projectWith(platform, withNames(['deck-nav'], ['deck-nav']), null).res, 0, OK);
    expectRun(P('UI-SCK-27 an entity with a problem is judged by the rule entity alone'),
      projectWith(platform, { icon: { passport: { variants: ['deck-nav'], level: 'block' } } }, cfg).res, 1,
      out(L(icon, 'entity', 'level-mismatch: "level" "block" differs from the level "base" that the path gives'), verdict(1)));

    // UI-SCK-28: an inherited name is reported at the element that declares it, a name the derived element declares is reported at it
    const derived = (own) => ({ icon: { passport: { variants: ['deck-nav'] } }, button: { passport: Object.assign({ extends: 'DS-ICON@1', states: [] }, own) } });
    expectRun(P('UI-SCK-28 an inherited variant is reported at the element that declares it only'),
      projectWith(platform, derived({}), cfg).res, 1, out(nameFinding(icon, 'variant', 'deck-nav', 'deck'), verdict(1)));
    expectRun(P('UI-SCK-28 a variant the derived element declares itself is reported at it'),
      projectWith(platform, derived({ variants: ['deck-wide'] }), { domainWords: ['wide'] }).res, 1, out(nameFinding(ENT.button.dir, 'variant', 'deck-wide', 'wide'), verdict(1)));
    expectRun(P('UI-SCK-28 an inherited state is reported at the element that declares it only'),
      projectWith(platform, Object.assign(withNames([], ['deck-nav']), { button: { passport: { extends: 'DS-ICON@1', states: [] } } }), cfg).res, 1,
      out(nameFinding(icon, 'state', 'deck-nav', 'deck'), verdict(1)));
    expectRun(P('UI-SCK-28 a state the derived element declares itself is reported at it'),
      projectWith(platform, { button: { passport: { extends: 'DS-ICON@1', states: [{ name: 'deck-nav', sample }] } } }, cfg).res, 1,
      out(nameFinding(ENT.button.dir, 'state', 'deck-nav', 'deck'), verdict(1)));
    expectRun(P('UI-SCK-28 a block with such a variant is no finding'),
      projectWith(platform, { field: { passport: { variants: ['deck-nav'], states: [{ name: 'deck-open', sample }] } } }, cfg).res, 0, OK);
    expectRun(P('UI-SCK-28 the sizes, the events and the text slots of a base element are not judged'),
      projectWith(platform, { icon: { passport: { sizes: ['deck-wide'], events: [{ name: 'deck-open', meaning: 'the deck opens' }], textSlots: [{ name: 'deck-title', purpose: 'the deck title' }] } } }, cfg).res, 0, OK);
    // `note` is a key no reader of the layer uses; the word in it and in a stylesheet comment is not judged
    expectRun(P('UI-SCK-28 a passport note with a listed word is no finding'),
      projectWith(platform, { icon: { passport: { note: 'the deck icon' } } }, cfg).res, 0, OK);
    expectRun(P('UI-SCK-28 a stylesheet comment with a listed word is no finding'),
      projectWith(platform, { icon: { files: { 'design/icon.css': '/* deck */' } } }, cfg).res, 0, OK);
  }

  // ---- UI-SCK-30, UI-SCK-31, UI-SCK-33: support-palette -----------------------------------------------------------------------------------------
  {
    const DOMAIN = 'src/ui/blocks/forms/_support';
    const GROUP = 'src/ui/base/controls/_support';
    const SUP = (level, ref, place) => `draws the ${level} ${ref} at ${place}; make the component a block or a base element in its own folder, or draw the markup in the template of its user`;
    // A block `field` that uses the `_support/` component `row` of its domain, with the base element it draws missing from
    // builtFrom: no rule reads the template of `row`, so the unchanged checks pass.
    const fieldUsesRow = platform === 'angular'
      ? { files: { 'field.component.ts': "import { Component } from '@angular/core';\n@Component({ selector: 'ds-field', template: `<ds-button></ds-button><ds-support-row></ds-support-row>` })\nexport class FieldComponent {}\n" } }
      : { files: { 'Field.tsx': "import { View } from 'react-native';\nimport { Button } from '../../../base/controls/button/Button';\nimport { Row } from '../_support/row/Row';\nexport const Field = () => <View><Button /><Row /></View>;\n" } };
    const sup = (over, dir, name, items, ...args) => {
      const root = tmp(`sck30-${platform}`);
      fx.build(root, platform, over);
      const file = fx.putSupport(root, platform, dir, name, items);
      return { root, file, res: exec(root, ...args) };
    };

    const a = sup({ field: fieldUsesRow }, `${DOMAIN}/row`, 'row', ['use:icon']);
    expectRun(P('UI-SCK-30 UI-SCK-31 a block that hands a base element to a _support component of its domain'), a.res, 1,
      out(L(a.file, 'support-palette', SUP('base', 'DS-ICON', fx.where(a.root, a.file, fx.useText(platform, 'icon')))), verdict(1)));
    const aRel = exec(a.root, '--release');
    expectRun(P('UI-SCK-31 the rule runs with --release too'), aRel, 1, a.res.stdout);

    // the _support folder of a base group, a component nested deeper, a block, a screen and a layout as the used entity
    const b = sup({}, `${GROUP}/deep/er/row`, 'row', ['use:field']);
    expectRun(P('UI-SCK-30 a _support component of a base group, nested deeper, that draws a block'), b.res, 1,
      out(L(b.file, 'support-palette', SUP('block', 'DS-FIELD', fx.where(b.root, b.file, fx.useText(platform, 'field')))), verdict(1)));
    const c = sup({}, `${DOMAIN}/row`, 'row', ['use:home', 'use:main', 'use:icon']);
    const line = (key) => fx.where(c.root, c.file, fx.useText(platform, key));
    expectRun(P('UI-SCK-30 one finding per used entity, a screen and a layout by their path, sorted by message'), c.res, 1,
      out(
        L(c.file, 'support-palette', SUP('base', 'DS-ICON', line('icon'))),
        L(c.file, 'support-palette', SUP('layout', ENT.main.dir, line('main'))),
        L(c.file, 'support-palette', SUP('screen', ENT.home.dir, line('home'))),
        verdict(3)));
    // one entity used twice in one file is one finding, at the first use
    const d = sup({}, `${DOMAIN}/row`, 'row', ['use:icon', 'container', 'use:icon']);
    expectRun(P('UI-SCK-30 an entity used twice by one component is one finding at its first use'), d.res, 1,
      out(L(d.file, 'support-palette', SUP('base', 'DS-ICON', fx.where(d.root, d.file, fx.useText(platform, 'icon')))), verdict(1)));
    // two components, two files, two findings, sorted by path
    {
      const root = tmp(`sck30-two-${platform}`);
      fx.build(root, platform);
      const f2 = fx.putSupport(root, platform, `${DOMAIN}/zeta`, 'zeta', ['use:icon']);
      const f1 = fx.putSupport(root, platform, `${GROUP}/alpha`, 'alpha', ['use:icon']);
      const res = exec(root);
      expectRun(P('UI-SCK-30 UI-SCK-33 one finding per component file, sorted with the others by path'), res, 1,
        out(
          L(f1, 'support-palette', SUP('base', 'DS-ICON', fx.where(root, f1, fx.useText(platform, 'icon')))),
          L(f2, 'support-palette', SUP('base', 'DS-ICON', fx.where(root, f2, fx.useText(platform, 'icon')))),
          verdict(2)));
    }
    {
      // sorted with the findings of an entity: `_support` is before `field` in byte order
      const root = tmp(`sck33-sort-${platform}`);
      fx.build(root, platform, { field: { passport: { builtFrom: [] } } });
      const file = fx.putSupport(root, platform, `${DOMAIN}/row`, 'row', ['use:icon']);
      expectRun(P('UI-SCK-33 a support-palette finding is sorted with the others by path'), exec(root), 1,
        out(
          L(file, 'support-palette', SUP('base', 'DS-ICON', fx.where(root, file, fx.useText(platform, 'icon')))),
          L(ENT.field.dir, 'built-from', 'builtFrom differs from the template: missing DS-BUTTON'),
          verdict(2)));
    }

    // not a finding (UI-SCK-31)
    const own = sup({}, `${DOMAIN}/row`, 'row', ['foreign', 'container']);
    expectRun(P('UI-SCK-31 a _support component that draws only its own markup'), own.res, 0, OK);
    {
      const root = tmp(`sck31-support-${platform}`);
      fx.build(root, platform);
      fx.putSupport(root, platform, `${DOMAIN}/inner`, 'inner', ['foreign']);
      const outer = fx.putSupport(root, platform, `${DOMAIN}/outer`, 'outer', platform === 'angular' ? ['raw:<ds-support-inner></ds-support-inner>'] : ['container']);
      if (platform === 'rn') put(root, outer, `import { View } from 'react-native';\nimport { Inner } from '../inner/Inner';\nexport const Outer = () => <View><Inner /></View>;\n`);
      expectRun(P('UI-SCK-31 a _support component that draws another _support component'), exec(root), 0, OK);
    }
    {
      const root = tmp(`sck31-nonc-${platform}`);
      fx.build(root, platform);
      // a directive, a plain helper that imports a palette class and has no template, a spec and a story that draw a palette entity
      put(root, `${DOMAIN}/state.directive.ts`, "import { Directive } from '@angular/core';\n@Directive({ selector: '[dsState]' })\nexport class StateDirective {}\n");
      put(root, `${DOMAIN}/helper.ts`, "import { ButtonComponent } from '../../../base/controls/button/button.component';\nexport const kinds = [ButtonComponent];\n");
      put(root, `${DOMAIN}/row/row.component.spec.ts`, "import { Component } from '@angular/core';\n@Component({ selector: 'ds-support-spec', template: `<ds-icon></ds-icon>` })\nexport class S {}\n");
      put(root, `${DOMAIN}/row/row.component.stories.ts`, "import { Component } from '@angular/core';\n@Component({ selector: 'ds-support-story', template: `<ds-icon></ds-icon>` })\nexport class S {}\n");
      put(root, `${DOMAIN}/row/types.d.ts`, "export declare const x: string;\n");
      put(root, `${DOMAIN}/row/Row.test.tsx`, "import { Icon } from '../../../../base/controls/icon/Icon';\nexport const T = () => <Icon />;\n");
      put(root, `${DOMAIN}/row/Row.stories.tsx`, "import { Icon } from '../../../../base/controls/icon/Icon';\nexport const T = () => <Icon />;\n");
      // a _support folder anywhere but directly in a group or a domain folder is not read
      fx.putSupport(root, platform, 'src/features/core/_support/row', 'row', ['use:icon']);
      fx.putSupport(root, platform, 'src/lib/_support/row', 'row', ['use:icon']);
      fx.putSupport(root, platform, `${DOMAIN}/node_modules/dep`, 'dep', ['use:icon']);
      expectRun(P('UI-SCK-31 a directive, a plain helper, a spec, a story, a declaration and a _support folder elsewhere are no finding'), exec(root), 0, OK);
    }

    // an unreadable template of a _support component is a `template` finding, with the path of the component file
    {
      const root = tmp(`sck31-bad-${platform}`);
      fx.build(root, platform);
      const bad = platform === 'angular'
        ? { file: `${DOMAIN}/row/row.component.ts`, text: "import { Component } from '@angular/core';\n\n@Component({\n  selector: 'ds-support-row',\n  templateUrl: URL,\n})\nexport class X {}\n", reason: 'templateUrl is not a string literal' }
        : { file: `${DOMAIN}/row/Row.tsx`, text: "export const X = 1;\n\nconst s = 'never closed;\n", reason: 'unterminated string' };
      put(root, bad.file, bad.text);
      const res = exec(root);
      expectRun(P('UI-SCK-31 UI-SCK-15 a _support template that cannot be read is a `template` finding'), res, 1,
        out(L(bad.file, 'template', `cannot be read: ${bad.reason} at ${bad.file}:${platform === 'angular' ? 5 : 3}`), verdict(1)));
    }
    // UI-SCK-32: a folder named design below _support/ is read like any other, at any depth
    for (const dir of [`${DOMAIN}/design`, `${DOMAIN}/row/design`, `${GROUP}/design/deeper`]) {
      const g = sup({}, dir, 'row', ['use:icon']);
      expectRun(P(`UI-SCK-30 UI-SCK-32 a component in ${dir} is read like any other`), g.res, 1,
        out(L(g.file, 'support-palette', SUP('base', 'DS-ICON', fx.where(g.root, g.file, fx.useText(platform, 'icon')))), verdict(1)));
    }
    // a React Native component that reaches an entity through a re-export, named and star
    if (platform === 'rn') {
      const root = tmp('sck30-reexport');
      fx.build(root, platform);
      put(root, 'src/ui/index.ts', "export { Icon } from './base/controls/icon/Icon';\n");
      put(root, 'src/ui/blocks/forms/index.ts', "export * from '../../base/controls/button/Button';\n");
      const file = `${DOMAIN}/row/Row.tsx`;
      put(root, file, "import { View } from 'react-native';\nimport { Icon } from '../../../../index';\nimport { Button } from '../../index';\nexport const Row = () => <View><Icon /><Button /></View>;\n");
      expectRun(P('UI-SCK-30 UI-SCK-5 a _support component that reaches entities through a named and a star re-export'), exec(root), 1,
        out(
          L(file, 'support-palette', SUP('base', 'DS-BUTTON', `${file}:4`)),
          L(file, 'support-palette', SUP('base', 'DS-ICON', `${file}:4`)),
          verdict(2)));
    }
    // a source file of _support/ that exists and cannot be read (UI-SCK-31): the checker runs in a child process with a preload
    // that makes fs.readFileSync throw EACCES for that one path, so the case holds on every platform and for root too
    {
      const root = tmp(`sck31-eacces-${platform}`);
      fx.build(root, platform);
      const file = fx.putSupport(root, platform, `${DOMAIN}/row`, 'row', ['use:icon']);
      const preload = path.join(tmp('sck31-preload'), 'deny-read.cjs');
      fs.writeFileSync(preload, "const fs = require('fs');\nconst path = require('path');\nconst real = fs.readFileSync;\nconst deny = path.resolve(process.env.DENY_READ);\nfs.readFileSync = function (p, ...rest) {\n  if (typeof p === 'string' && path.resolve(p) === deny) { const e = new Error('EACCES: permission denied'); e.code = 'EACCES'; throw e; }\n  return real.call(this, p, ...rest);\n};\n");
      const r = cp.spawnSync(process.execPath, ['--require', preload, SCRIPT, 'check', '--root', root], { encoding: 'utf8', env: Object.assign({}, process.env, { DENY_READ: path.join(root, ...file.split('/')) }) });
      expectRun(P('UI-SCK-31 a file of _support/ that cannot be read is a `template` finding, never a silent pass'), r, 1,
        out(L(file, 'template', `cannot be read: the file cannot be read: EACCES: permission denied at ${file}:1`), verdict(1)));
    }
    // a templateUrl file: the place is the template file, and the finding is still at the component file
    if (platform === 'angular') {
      const root = tmp('sck30-url');
      fx.build(root, platform);
      const file = `${DOMAIN}/row/row.component.ts`;
      put(root, file, "import { Component } from '@angular/core';\n@Component({ selector: 'ds-support-row', templateUrl: './row.component.html' })\nexport class RowComponent {}\n");
      put(root, `${DOMAIN}/row/row.component.html`, '<div>\n  <ds-icon></ds-icon>\n</div>\n');
      expectRun(P('UI-SCK-30 a templateUrl file of a _support component: the place is the template file'), exec(root), 1,
        out(L(file, 'support-palette', SUP('base', 'DS-ICON', `${DOMAIN}/row/row.component.html:2`)), verdict(1)));
    }
    // the problems of the discovery do not switch the rule off
    {
      const root = tmp(`sck31-problem-${platform}`);
      fx.build(root, platform, { icon: { passport: { level: 'block' } } });
      const file = fx.putSupport(root, platform, `${DOMAIN}/row`, 'row', ['use:icon']);
      const res = exec(root);
      check(P('UI-SCK-31 the rule runs whatever the problems of the discovery'), res.stdout.includes(`${file}: [ui-structure/support-palette] draws the block DS-ICON at ${fx.where(root, file, fx.useText(platform, 'icon'))}; `) && res.stdout.includes('[ui-structure/entity]'), res.stdout);
      eq(P('UI-SCK-31 and the exit code is 1'), 1, res.status);
    }
    // UI-SCK-33: no config key and no opt-out
    {
      const r = projectWith(platform, {}, { supportPalette: false });
      eq(P('UI-SCK-33 there is no config key for the rule: exit code'), 2, r.res.status);
      check(P('UI-SCK-33 there is no config key for the rule: the key is unknown'), r.res.stderr.includes('unknown key supportPalette'), r.res.stderr);
    }
  }

  // ---- UI-SCK-8: the printed lines -----------------------------------------------------------------------------------------------------------------
  {
    // two findings in two entities are sorted by path; one place reported by two identical entries is printed once
    const files = platform === 'angular'
      ? { files: { 'home.component.ts': "import { Component } from '@angular/core';\n@Component({ selector: 'app-home', template: `<ds-login-form></ds-login-form><p></p><p></p>` })\nexport class X {}\n" } }
      : { files: { 'Home.tsx': "import { View, Text } from 'react-native';\nimport { LoginForm } from '../../../../ui/blocks/forms/login-form/LoginForm';\nexport const X = () => <View><LoginForm /><Text /><Text /></View>;\n" } };
    const { root, res } = project(platform, { home: files, button: { tpl: ['use:icon'] } });
    const f = fx.fileOf(platform, 'home');
    expectRun(P('UI-SCK-8 sorted by path, an identical line once, the count of the lines'), res, 1,
      out(
        L(ENT.home.dir, 'composition', `element ${foreignName} is neither a block nor a layout container, at ${here(root, 'home', platform === 'angular' ? '<p>' : '<Text')}`),
        L(ENT.button.dir, 'base-palette', `uses the palette entity DS-ICON (${ENT.icon.dir}) at ${here(root, 'button', fx.useText(platform, 'icon'))}`),
        verdict(2),
      ));
  }
}

// ---- UI-SCK-7: the command line ---------------------------------------------------------------------------------------------------------------------
{
  const root = tmp('sck7');
  fx.build(root, 'angular');
  const snapshot = () => JSON.stringify(fs.readdirSync(root, { recursive: true }).sort());
  const before = snapshot();
  const ok = run(SCRIPT, ['check'], { cwd: root });
  expectRun('UI-SCK-7 --root defaults to the current directory', ok, 0, OK);
  put(root, '.claude/ui-linkage.json', '{{{ not json');
  expectRun('UI-SCK-7 a broken config of another tool is not read', exec(root), 0, OK);
  fs.rmSync(path.join(root, '.claude'), { recursive: true });
  eq('UI-SCK-7 the script writes nothing', before, snapshot());

  for (const [label, args] of [
    ['an unknown command', ['bogus']],
    ['no command', []],
    ['an unknown option', ['check', '--nope']],
    ['a second command', ['check', 'check']],
    ['--root without a directory', ['check', '--root']],
    ['a --root that is not a directory', ['check', '--root', path.join(root, 'tsconfig-absent')]],
  ]) {
    const r = run(SCRIPT, args, { cwd: root });
    eq(`UI-SCK-7 ${label}: exit code 2`, 2, r.status);
    eq(`UI-SCK-7 ${label}: nothing on standard output`, '', r.stdout);
    check(`UI-SCK-7 ${label}: the message is on standard error`, /^ui-structure: /.test(r.stderr), r.stderr);
  }
  put(root, 'src/features/core/pages/old.ts', 'export {};\n');
  const old = exec(root);
  eq('UI-SCK-7 a directory of the old layout: exit code 2', 2, old.status);
  eq('UI-SCK-7 a directory of the old layout: nothing on standard output', '', old.stdout);
  check('UI-SCK-7 a directory of the old layout: the message names the directory and the migration section', old.stderr.includes('src/features/core/pages') && old.stderr.includes('Migrating from the old layout'), old.stderr);
}

// ---- UI-SCK-22, UI-SCK-24: the config errors -----------------------------------------------------------------------------------------------------
{
  const root = tmp('sck22');
  fx.build(root, 'angular');
  const refuse = (label, text) => {
    put(root, '.claude/ui-structure.json', text);
    const r = exec(root);
    eq(`UI-SCK-22 ${label}: exit code 2`, 2, r.status);
    eq(`UI-SCK-22 ${label}: nothing on standard output`, '', r.stdout);
    return r.stderr;
  };
  check('UI-SCK-22 a file that is no JSON: the message names the file', refuse('a file that is no JSON', '{{{ not json').startsWith('ui-structure: .claude/ui-structure.json cannot be read as JSON: '));
  for (const [label, text, tail] of [
    ['a JSON array', '[]', ' must be a JSON object'],
    ['a JSON string', '"x"', ' must be a JSON object'],
    ['null', 'null', ' must be a JSON object'],
    ['an unknown key', '{"partElement": []}', ': unknown key partElement (known: partElements, domainWords, failRepeatedNotes)'],
    ['a value that is no array', '{"partElements": "DS-BUTTON"}', ': partElements must be an array of palette element IDs'],
    ['an entry that is no string', '{"partElements": [1]}', ': partElements entry 1 must match DS-[A-Z0-9]+(-[A-Z0-9]+)*'],
    ['an entry that is no ID', '{"partElements": ["button"]}', ': partElements entry "button" must match DS-[A-Z0-9]+(-[A-Z0-9]+)*'],
    ['a domainWords value that is no array', '{"domainWords": "ACME"}', ': domainWords must be an array of words'],
    ['an empty domain word', '{"domainWords": ["ACME", ""]}', ': domainWords: invalid word ""'],
    ['a domain word with a dash', '{"domainWords": ["A-B"]}', ': domainWords: invalid word "A-B"'],
    ['a domain word that is a number', '{"domainWords": [7]}', ': domainWords: invalid word 7'],
    ['an ID that names no element (UI-SCK-24)', '{"partElements": ["DS-BUTTON", "DS-BUTON"]}', ': partElements: unknown palette element DS-BUTON'],
  ]) {
    eq(`UI-SCK-22 ${label}: the message`, `ui-structure: .claude/ui-structure.json${tail}\n`, refuse(label, text));
  }
  // a part element may be a base element or a block
  put(root, '.claude/ui-structure.json', '{"partElements": ["DS-BUTTON", "DS-FIELD"]}');
  expectRun('UI-SCK-24 a base element and a block are both known IDs', exec(root), 0, OK);
  eq('UI-SCK-24 every unknown ID is named', 'ui-structure: .claude/ui-structure.json: partElements: unknown palette element DS-BUTON\n.claude/ui-structure.json: partElements: unknown palette element DS-FILD\n',
    refuse('two unknown IDs', '{"partElements": ["DS-BUTON", "DS-FILD"]}'));
}

// ---- UI-SCK-46 to UI-SCK-48: repeated-note
require('./ui-structure-note-cases.cjs')();

// ---- UI-SCK-16: the CI job -------------------------------------------------------------------------------------------------------------------------
{
  const text = fs.readFileSync(path.join(repo, 'stack', 'ui', 'ci', 'ui-structure.yml'), 'utf8');
  const doc = yaml.parseFragment(text);
  eq('UI-SCK-16 UI-SCK-29 the fragment defines exactly the job ui-structure-check, one for both platforms', 'ui-structure-check', Object.keys(doc).join(' '));
  const job = doc['ui-structure-check'];
  eq('UI-SCK-16 the job is in the verify stage', 'verify', job.stage);
  eq('UI-SCK-16 the job runs on the base image variable', '$AGENT_CORE_BASE_IMAGE', job.image);
  eq('UI-SCK-16 the job is interruptible', true, job.interruptible);
  eq('UI-SCK-16 the job runs the script from the repository root', 'node .claude/stack/ui/tooling/ui-structure.cjs check $UI_STRUCTURE_ARGS', [].concat(job.script).join('\n'));
  const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  check('UI-SCK-16 the job is blocking, installs nothing and has no input filter', !/allow_failure|apk add|^\s*changes:/m.test(code), code);
  const resolved = rules.resolveJob(doc, 'ui-structure-check');
  const decide = (vars) => rules.evaluate(resolved, { vars });
  const args = (vars) => {
    const r = decide(vars);
    return { rule: r.rule, flag: r.rule === null ? null : ((resolved.rules[r.rule].variables || {}).UI_STRUCTURE_ARGS || '') };
  };
  const rel = 'chore/release-v1.2.3';
  const cases = [
    ['a push to a release branch', { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: rel }, 0, '--release'],
    ['a merge request pipeline from a release branch', { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: rel }, 1, '--release'],
    ['a version tag pipeline', { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: 'v1.2.3' }, 2, '--release'],
    ['a merge request pipeline from a task branch', { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'task/1178-x' }, 3, ''],
    ['a push to the default branch', { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'master' }, 3, ''],
    ['a push to a task branch', { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'task/1178-x' }, 3, ''],
    ['a tag that is no version', { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_TAG: 'nightly' }, 3, ''],
    ['a branch that only looks like a release branch', { CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: 'chore/release-v1.2' }, 3, ''],
    ['a scheduled pipeline', { CI_PIPELINE_SOURCE: 'schedule', CI_COMMIT_BRANCH: 'master' }, 3, ''],
  ];
  for (const [label, vars, rule, flag] of cases) {
    const got = args(vars);
    eq(`UI-SCK-16 ${label}: the rule that decides`, rule, got.rule);
    eq(`UI-SCK-16 ${label}: the checks run ${flag === '' ? 'without' : 'with'} --release`, flag, got.flag);
  }
  eq('UI-SCK-16 the last rule has no condition', 'undefined', String(resolved.rules[resolved.rules.length - 1].if));
  check('UI-SCK-29 the layer manifest declares the config file of UI-SCK-22', JSON.parse(fs.readFileSync(path.join(repo, 'stack', 'ui', 'layer.json'), 'utf8')).projectFiles.includes('.claude/ui-structure.json'));
  eq('UI-SCK-29 the layer manifest declares no local check for the job', false, JSON.parse(fs.readFileSync(path.join(repo, 'stack', 'ui', 'layer.json'), 'utf8')).localChecks.some((c) => /ui-structure/.test(c.name + c.command)));
}

finish('every structure check of the Angular and the React Native adapter has a passing and a failing fixture; the release checkpoint, the command line and the CI job hold');
