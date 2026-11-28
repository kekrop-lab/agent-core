// tests/lib/ui-board-fixture.cjs — the fixture project of the tests of ui-board.cjs (the UI-BRD facts). Node core only.
// Ten entities in neutral names, written for either platform: for `web` as Angular component files with an inline
// template and `.html` samples, for `rn` as `.tsx` files that import what they use and `.sample.tsx` samples.
//
//   base      controls/button, controls/icon, inputs/toggle
//   block     forms/field (built from button), forms/field-wide (extends field, adds the state `wide`),
//             features/profile/blocks/summary (built from icon, no group)
//   layout    main: slots `header` (field) and `content` (the slot for screens); states `default` and `compact`
//   screen    profile/home and profile/settings in the layout `main`, profile/lost in the layout `gone`, which has no entity
//
//   ENT                   the entities by key
//   build(root, platform) writes the project

'use strict';

const path = require('path');
const { put } = require('./ui-assert.cjs');

const ENT = {
  button: { level: 'base', dir: 'src/ui/base/controls/button', name: 'button', id: 'DS-BUTTON', comp: 'Button', sel: 'ds-button', uses: [], foreign: true, states: ['default', 'disabled'] },
  icon: { level: 'base', dir: 'src/ui/base/controls/icon', name: 'icon', id: 'DS-ICON', comp: 'Icon', sel: 'ds-icon', uses: [], states: ['default'] },
  toggle: { level: 'base', dir: 'src/ui/base/inputs/toggle', name: 'toggle', id: 'DS-TOGGLE', comp: 'Toggle', sel: 'ds-toggle', uses: [], states: ['default'] },
  field: { level: 'block', dir: 'src/ui/blocks/forms/field', name: 'field', id: 'DS-FIELD', comp: 'Field', sel: 'ds-field', uses: ['button'], builtFrom: ['DS-BUTTON'], states: ['default', 'error'] },
  wide: { level: 'block', dir: 'src/ui/blocks/forms/field-wide', name: 'field-wide', id: 'DS-FIELD-WIDE', comp: 'FieldWide', sel: 'ds-field-wide', uses: [], builtFrom: ['DS-BUTTON'], extends: 'DS-FIELD@1', states: ['wide'] },
  summary: { level: 'block', dir: 'src/features/profile/blocks/summary', name: 'summary', id: 'DS-SUMMARY', comp: 'Summary', sel: 'ds-summary', uses: ['icon'], builtFrom: ['DS-ICON'], states: ['default'] },
  main: { level: 'layout', dir: 'src/app/layouts/main', name: 'main', comp: 'Main', sel: 'app-layout-main', uses: ['field'], slot: true, states: ['default', 'compact'] },
  home: { level: 'screen', dir: 'src/features/profile/screens/home', name: 'home', comp: 'Home', sel: 'app-home', uses: ['field'], builtFrom: ['DS-FIELD'], layout: 'main', states: ['default', 'empty'] },
  settings: { level: 'screen', dir: 'src/features/profile/screens/settings', name: 'settings', comp: 'Settings', sel: 'app-settings', uses: ['summary'], builtFrom: ['DS-SUMMARY'], layout: 'main', states: ['default'] },
  lost: { level: 'screen', dir: 'src/features/profile/screens/lost', name: 'lost', comp: 'Lost', sel: 'app-lost', uses: ['field'], builtFrom: ['DS-FIELD'], layout: 'gone', states: ['default'] },
};

const sampleText = (platform, e, state) => {
  if (platform === 'web') {
    const slot = e.slot && state === 'default' ? '<main data-ui-slot="content"><p>placeholder</p></main>' : '<main><p>compact</p></main>';
    const body = e.slot ? `<header>top</header>\n${slot}` : `<p>sample ${e.dir} ${state}</p>`;
    return `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<link rel="stylesheet" href="../${e.name}.css">\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
  }
  return e.slot
    ? `import React from 'react';\nexport default function Sample({ children }) {\n  return <>{children}</>;\n}\n`
    : `import React from 'react';\nexport default function Sample() {\n  return null; // ${e.dir} ${state}\n}\n`;
};

const samplePath = (platform, e, state) => `${e.dir}/design/samples/${state}.${platform === 'web' ? 'html' : 'sample.tsx'}`;

function passport(root, platform, key, e) {
  const states = e.states.map((s) => ({ name: s, sample: samplePath(platform, e, s) }));
  for (const s of e.states) put(root, samplePath(platform, e, s), sampleText(platform, e, s));
  put(root, `${e.dir}/design/${e.name}.css`, `.${e.name} { color: inherit; }\n`);
  let doc;
  if (e.level === 'base' || e.level === 'block') {
    doc = { level: e.level, id: e.id, version: 1, sizes: ['regular'], variants: [], states, events: [], textSlots: [], styles: [`${e.dir}/design/${e.name}.css`] };
    if (e.builtFrom) doc.builtFrom = e.builtFrom;
    if (e.extends) doc.extends = e.extends;
  } else if (e.level === 'layout') {
    doc = { level: 'layout', slots: [{ name: 'header', blocks: ['DS-FIELD'] }, { name: 'content', blocks: [] }], states };
  } else {
    doc = { level: 'screen', route: `/${e.name}`, layout: e.layout, builtFrom: e.builtFrom, states };
  }
  put(root, `${e.dir}/design/${e.name}.json`, JSON.stringify(doc, null, 2));
}

function templateWeb(e) {
  const body = [];
  if (e.foreign) body.push('<p></p>');
  for (const u of e.uses) body.push(`<${ENT[u].sel}></${ENT[u].sel}>`);
  if (e.slot) body.push('<router-outlet></router-outlet>');
  return `import { Component } from '@angular/core';\n\n@Component({\n  selector: '${e.sel}',\n  template: \`\n<div>\n${body.join('\n')}\n</div>\`,\n})\nexport class ${e.comp}Component {}\n`;
}

function templateRn(e) {
  const imports = [];
  const body = [];
  if (e.foreign) body.push('<Text />');
  for (const u of e.uses) {
    const t = ENT[u];
    let rel = path.posix.relative(e.dir, t.dir);
    if (!rel.startsWith('.')) rel = `./${rel}`;
    imports.push(`import { ${t.comp} } from '${rel}/${t.comp}';`);
    body.push(`<${t.comp} />`);
  }
  if (e.slot) body.push('{children}');
  return `import React from 'react';\nimport { View, Text } from 'react-native';\n${imports.join('\n')}\nexport function ${e.comp}({ children }) {\n  return (\n    <View>\n${body.map((l) => `      ${l}`).join('\n')}\n    </View>\n  );\n}\n`;
}

function build(root, platform) {
  for (const [key, e] of Object.entries(ENT)) {
    passport(root, platform, key, e);
    if (platform === 'web') put(root, `${e.dir}/${e.name}.component.ts`, templateWeb(e));
    else put(root, `${e.dir}/${e.comp}.tsx`, templateRn(e));
  }
}

module.exports = { ENT, build, samplePath };
