// tests/lib/ui-structure-fixture.cjs — the fixture projects of the tests of ui-composition.cjs and ui-structure.cjs
// (the UI-SCK facts). Node core only. One project of seven entities (two base elements, two blocks, a layout and two
// screens) is written for either platform: for `angular` as component files with an inline template, for `rn` as
// `.tsx` files that import what they use. Each entity is described by what its template holds, so a case changes one
// entity and the other platform gets the same change.
//
//   ENT                    the entities: level, folder, ID, component name, Angular selector
//   build(root, platform, over) -> writes the project; `over` replaces the default of an entity:
//                          {tpl: [items], passport: {key: value | undefined}, code: false, noPassport: true}
//                          files: {path below the folder: text} written in place of the generated code;
//                          platform: 'angular' | 'rn' for this entity only (a root may hold both)
//     tpl items:          'use:<key>' an element of another entity; 'foreign' an element of no entity (<p> / <Text>);
//                          'container' a layout container; 'slot' the place of a screen (Angular: router-outlet);
//                          'raw:<text>' the text as it is, inside the container
//   putSupport(root, platform, dir, name, items) -> writes a component below a `_support/` folder, returns its file
//   where(root, file, needle) -> `<file>:<line>` of the first line of the file that holds the needle
//
// The default project passes every structure check, with and without --release.

'use strict';

const path = require('path');
const { put } = require('./ui-assert.cjs');

const ENT = {
  button: { level: 'base', dir: 'src/ui/base/controls/button', name: 'button', id: 'DS-BUTTON', comp: 'Button', sel: 'ds-button' },
  icon: { level: 'base', dir: 'src/ui/base/controls/icon', name: 'icon', id: 'DS-ICON', comp: 'Icon', sel: 'ds-icon' },
  field: { level: 'block', dir: 'src/ui/blocks/forms/field', name: 'field', id: 'DS-FIELD', comp: 'Field', sel: 'ds-field' },
  form: { level: 'block', dir: 'src/ui/blocks/forms/login-form', name: 'login-form', id: 'DS-LOGIN-FORM', comp: 'LoginForm', sel: 'ds-login-form' },
  main: { level: 'layout', dir: 'src/app/layouts/main', name: 'main', id: null, comp: 'Main', sel: 'app-layout-main' },
  home: { level: 'screen', dir: 'src/features/core/screens/home', name: 'home', id: null, comp: 'Home', sel: 'app-home' },
  other: { level: 'screen', dir: 'src/features/core/screens/other', name: 'other', id: null, comp: 'Other', sel: 'app-other' },
};

const DEFAULT_TPL = {
  button: ['foreign'],
  icon: [],
  field: ['use:button'],
  form: ['use:field', 'use:button'],
  main: ['use:form', 'slot'],
  home: ['use:form'],
  other: ['use:field'],
};

const DEFAULT_PASSPORT = {
  button: {},
  icon: {},
  field: { builtFrom: ['DS-BUTTON'] },
  form: { builtFrom: ['DS-BUTTON', 'DS-FIELD'] },
  main: { slots: [{ name: 'header', blocks: ['DS-LOGIN-FORM'] }, { name: 'content', blocks: [] }] },
  home: { builtFrom: ['DS-LOGIN-FORM'], layout: 'main' },
  other: { builtFrom: ['DS-FIELD'], layout: 'main' },
};

function passport(root, e, over) {
  const sample = `${e.dir}/design/samples/default.html`;
  put(root, sample, '<p></p>');
  let doc;
  if (e.level === 'base' || e.level === 'block') {
    put(root, `${e.dir}/design/${e.name}.css`, '/* s */');
    doc = {
      level: e.level, id: e.id, version: 1, sizes: ['regular'], variants: [], states: [{ name: 'default', sample }],
      events: [], textSlots: [], styles: [`${e.dir}/design/${e.name}.css`],
    };
  } else {
    doc = { level: e.level, states: [{ name: 'default', sample }] };
    if (e.level === 'screen') doc.route = `/${e.name}`;
  }
  for (const [k, v] of Object.entries(Object.assign({}, DEFAULT_PASSPORT[Object.keys(ENT).find((x) => ENT[x] === e)], over))) {
    if (v === undefined) delete doc[k]; else doc[k] = v;
  }
  put(root, `${e.dir}/design/${e.name}.json`, JSON.stringify(doc, null, 2));
}

function angularFile(e, items) {
  const body = items.map((it) => {
    if (it.startsWith('use:')) return `<${ENT[it.slice(4)].sel}></${ENT[it.slice(4)].sel}>`;
    if (it === 'foreign') return '<p></p>';
    if (it === 'container') return '<section></section>';
    if (it === 'slot') return '<router-outlet></router-outlet>';
    if (it.startsWith('raw:')) return it.slice(4);
    throw new Error(`unknown item ${it}`);
  });
  return `import { Component } from '@angular/core';\n\n@Component({\n  selector: '${e.sel}',\n  template: \`\n<div>\n${body.join('\n')}\n</div>\`,\n})\nexport class ${e.comp}Component {}\n`;
}

function rnFile(e, items) {
  const imports = new Map();
  const body = items.map((it) => {
    if (it.startsWith('use:')) {
      const t = ENT[it.slice(4)];
      let rel = path.posix.relative(e.dir, t.dir);
      if (!rel.startsWith('.')) rel = `./${rel}`;
      imports.set(t.comp, `import { ${t.comp} } from '${rel}/${t.comp}';`);
      return `<${t.comp} />`;
    }
    if (it === 'foreign') return '<Text />';
    if (it === 'container') return '<ScrollView />';
    if (it === 'slot') return '{children}';
    if (it.startsWith('raw:')) return it.slice(4);
    throw new Error(`unknown item ${it}`);
  });
  return `import React from 'react';\nimport { View, Text, ScrollView } from 'react-native';\n${[...imports.values()].join('\n')}\nexport function ${e.comp}({ children }) {\n  return (\n    <View>\n${body.map((l) => `      ${l}`).join('\n')}\n    </View>\n  );\n}\n`;
}

function build(root, platform, over) {
  const o = over || {};
  for (const [key, e] of Object.entries(ENT)) {
    const c = o[key] || {};
    if (c.noPassport !== true) passport(root, e, c.passport);
    if (c.code === false) continue;
    if (c.files) {
      for (const [rel, text] of Object.entries(c.files)) put(root, `${e.dir}/${rel}`, text);
      continue;
    }
    const items = c.tpl || DEFAULT_TPL[key];
    if ((c.platform || platform) === 'angular') put(root, `${e.dir}/${e.name}.component.ts`, angularFile(e, items));
    else put(root, `${e.dir}/${e.comp}.tsx`, rnFile(e, items));
  }
}

// A component below a `_support/` folder (UI-SCK-32): written for the platform at `dir` with the template items of the
// entities above (`dir` is a folder path; `name` is kebab-case, its selector is `ds-support-<name>`). Returns the
// file written, relative to the root.
function putSupport(root, platform, dir, name, items) {
  const comp = name.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  const e = { dir, name, comp, sel: `ds-support-${name}` };
  const file = platform === 'angular' ? `${dir}/${name}.component.ts` : `${dir}/${comp}.tsx`;
  put(root, file, platform === 'angular' ? angularFile(e, items) : rnFile(e, items));
  return file;
}

// The file of an entity that holds its template, for the platform.
function fileOf(platform, key) {
  const e = ENT[key];
  return platform === 'angular' ? `${e.dir}/${e.name}.component.ts` : `${e.dir}/${e.comp}.tsx`;
}

function where(root, file, needle) {
  const lines = require('fs').readFileSync(path.join(root, ...file.split('/')), 'utf8').split('\n');
  const i = lines.findIndex((l) => l.includes(needle));
  if (i < 0) throw new Error(`${needle} is not in ${file}`);
  return `${file}:${i + 1}`;
}

// The text that stands for a use of the entity in the template of the platform.
const useText = (platform, key) => (platform === 'angular' ? `<${ENT[key].sel}>` : `<${ENT[key].comp} />`);

module.exports = { ENT, build, fileOf, where, useText, putSupport };
