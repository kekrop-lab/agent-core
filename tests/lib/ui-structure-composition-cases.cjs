// tests/lib/ui-structure-composition-cases.cjs — the cases of tests/ui-structure-composition.test.sh (facts UI-SCK-1
// to UI-SCK-6, UI-SCK-18 and UI-SCK-32): the composition parser stack/ui/tooling/ui-composition.cjs, required and never run.
// Every fixture is a project of tests/lib/ui-structure-fixture.cjs in a scratch directory; the Angular adapter is
// held against `.ts` components with an inline template or a templateUrl file, the React Native adapter against
// `.tsx` files read by the text scan. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-structure-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const repo = path.resolve(__dirname, '..', '..');
const MODULE = path.join(stackDir(), 'ui', 'tooling', 'ui-composition.cjs');
const composition = require(MODULE);
// The container lists are the adapters' (UI-SCK-6, UI-SCK-40, UI-SCK-41): the shared module holds none.
const CONTAINERS = {
  angular: require(path.join(repo, 'stack', 'angular', 'tooling', 'ui-angular-composition.cjs')).containers,
  reactNative: require(path.join(repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-composition.cjs')).containers,
};
const discovery = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-entities.cjs'));
const { ENT } = fx;

const compose = (root) => composition.compose(root);
// `entityOf` is the composition record of an entity, `discoveryOf` its discovery entry (UI-SCK-1).
const entryOf = (r, key) => r.entities.find((x) => x.entity.path === ENT[key].dir);
const entityOf = (r, key) => (entryOf(r, key) || {}).composition;
const discoveryOf = (r, key) => (entryOf(r, key) || {}).entity;
const usesOf = (r, key) => entityOf(r, key).uses.map((u) => `${u.path}@${u.file}:${u.line}`);
const pathsOf = (r, key) => entityOf(r, key).uses.map((u) => u.path);

// One Angular component source with the given selector and template (inline) and extra top-level text.
const ng = (selector, template, extra) => `import { Component } from '@angular/core';\n${extra || ''}\n@Component({\n  selector: '${selector}',\n  template: \`${template}\`,\n})\nexport class X {}\n`;

// ---- UI-SCK-1: the one module that reads the templates ----------------------------------------------------------------------------------
for (const platform of ['angular', 'rn']) {
  const root = tmp(`sck1-${platform}`);
  fx.build(root, platform);
  const before = JSON.stringify(fs.readdirSync(root, { recursive: true }).sort());
  const r = compose(root);
  eq(`UI-SCK-1 ${platform}: no problem on the default project`, 0, r.problems.length);
  eq(`UI-SCK-1 ${platform}: one entry per entity, sorted by path in byte order`, Object.values(ENT).map((e) => e.dir).sort().join(' '), r.entities.map((x) => x.entity.path).join(' '));
  const keys = ['name', 'level', 'group', 'path', 'passport', 'data'];
  const lists = ['uses', 'slots', 'foreign', 'unreadable'];
  eq(`UI-SCK-1 UI-SCK-32 ${platform}: the result is exactly {entities, problems, support}, and the default project has no _support component`, 'entities,problems,support 0', `${Object.keys(r).join(',')} ${r.support.length}`);
  eq(`UI-SCK-1 ${platform}: an entry is exactly {entity, composition}`, 'entity,composition', Object.keys(r.entities[0]).join(','));
  check(`UI-SCK-1 ${platform}: entity has the keys of the discovery and no list of the record, composition has the four lists and nothing else`,
    r.entities.every((x) => keys.every((k) => k in x.entity) && ['uses', 'foreign', 'unreadable'].every((k) => !(k in x.entity)) && Object.keys(x.composition).join() === lists.join()), Object.keys(r.entities[0].entity).join(','));
  eq(`UI-SCK-1 ${platform}: entity is the discovery entry as it is`, JSON.stringify(discovery.discover(root).entries), JSON.stringify(r.entities.map((x) => x.entity)));
  eq(`UI-SCK-1 ${platform}: the module writes nothing`, before, JSON.stringify(fs.readdirSync(root, { recursive: true }).sort()));
  eq(`UI-SCK-1 ${platform}: a block is built from what its template uses`, `${ENT.button.dir} ${ENT.field.dir}`, pathsOf(r, 'form').sort().join(' '));
}
{
  // the problems are those of the discovery, and the entity with a problem is still an entry
  const root = tmp('sck1-problem');
  fx.build(root, 'angular');
  put(root, `${ENT.icon.dir}/design/icon.json`, '{ not json');
  const r = compose(root);
  eq('UI-SCK-1 a problem of the discovery is returned', 'malformed', r.problems.map((p) => p.code).join());
  check('UI-SCK-1 the entity with the problem is still an entry', entityOf(r, 'icon') !== undefined);
}
{
  const text = fs.readFileSync(MODULE, 'utf8');
  eq('UI-SCK-1 the module requires only Node core and the siblings ui-entities.cjs and ui-linkage.cjs', "require('./ui-entities.cjs') require('./ui-linkage.cjs') require('fs') require('path') ", (text.match(/require\('[^']*'\)/g) || []).filter((v, i, a) => a.indexOf(v) === i).sort().join(' ') + ' ');
  check('UI-SCK-1 the module is a library: no command line entry', !/require\.main|process\.argv/.test(text));
  // a root of both platforms: each entity is read by the adapter of its own files
  const root = tmp('sck1-mixed');
  fx.build(root, 'angular', { button: { platform: 'rn' }, form: { platform: 'rn', tpl: ['use:button'] }, home: { platform: 'rn' } });
  const r = compose(root);
  eq('UI-SCK-1 a React Native block uses a React Native base element by import', ENT.button.dir, pathsOf(r, 'form').join());
  eq('UI-SCK-1 an Angular block uses an Angular block by selector in the same root', ENT.field.dir, pathsOf(r, 'other').join());
}

// ---- UI-SCK-2: the lists of an entry -----------------------------------------------------------------------------------------------------
{
  const root = tmp('sck2');
  fx.build(root, 'angular', {
    home: { tpl: ['use:form', 'use:field', 'use:form', 'foreign', 'raw:<svg></svg>', 'raw:<router-outlet></router-outlet>'] },
    main: { tpl: ['use:home'] },
    icon: { code: false },
    button: { tpl: ['raw:<ds-button></ds-button>', 'foreign'] },
  });
  const r = compose(root);
  const home = entityOf(r, 'home');
  const file = fx.fileOf('angular', 'home');
  eq('UI-SCK-2 uses are sorted by path and an element used twice is one entry at its first line', `${ENT.field.dir} ${ENT.form.dir}`, pathsOf(r, 'home').join(' '));
  eq('UI-SCK-2 the line of a use is its first line', `${fx.where(root, file, '<ds-login-form>')}`, `${file}:${home.uses.find((u) => u.path === ENT.form.dir).line}`);
  const form = home.uses.find((u) => u.path === ENT.form.dir);
  eq('UI-SCK-2 a use has path, level, id and file', JSON.stringify({ path: ENT.form.dir, level: 'block', id: 'DS-LOGIN-FORM', file }), JSON.stringify({ path: form.path, level: form.level, id: form.id, file: form.file }));
  const main = entityOf(r, 'main');
  eq('UI-SCK-2 the id of a screen is null and its level is kept', 'screen null', `${main.uses[0].level} ${main.uses[0].id}`);
  eq('UI-SCK-2 foreign has the name, the file and the line, sorted by file then line', `p@${fx.where(root, file, '<p>').split(':')[1]} svg@${fx.where(root, file, '<svg>').split(':')[1]}`, home.foreign.map((f) => `${f.name}@${f.line}`).join(' '));
  eq('UI-SCK-2 slots has the file and the line of the router-outlet', JSON.stringify([{ file, line: Number(fx.where(root, file, '<router-outlet>').split(':')[1]) }]), JSON.stringify(home.slots));
  eq('UI-SCK-2 an entity never uses itself', 0, entityOf(r, 'button').uses.length);
  const icon = entityOf(r, 'icon');
  eq('UI-SCK-2 an entity with no template has four empty lists', '0 0 0 0', [icon.uses, icon.slots, icon.foreign, icon.unreadable].map((l) => l.length).join(' '));
}
{
  const root = tmp('sck2-sort');
  fx.build(root, 'angular', {
    home: {
      files: {
        'b.component.ts': ng('app-home-b', '<p></p>\n<svg></svg>'),
        'a.component.ts': ng('app-home-a', '<svg></svg>\n<p></p>'),
      },
    },
  });
  const home = entityOf(compose(root), 'home');
  eq('UI-SCK-2 foreign is sorted by file, then line', `${ENT.home.dir}/a.component.ts svg 5|${ENT.home.dir}/a.component.ts p 6|${ENT.home.dir}/b.component.ts p 5|${ENT.home.dir}/b.component.ts svg 6`, home.foreign.map((f) => `${f.file} ${f.name} ${f.line}`).join('|'));
}

// ---- UI-SCK-3: the Angular adapter -----------------------------------------------------------------------------------------------------
{
  const root = tmp('sck3');
  const tpl = [
    '<div>', // 2 of the template
    '  <!-- <p> in a comment -->',
    '  {{ a < b ? "<p>" : x }}',
    '  <span title="<p>" [attr.a]="x > y">',
    '    @if (a < b) {',
    '      <ds-field></ds-field>',
    '    } @else if (c<d) {',
    '      <i></i>',
    '    } @else {',
    '      text <b>x</b>',
    '    }',
    '    @for (item of items; track item.id) {',
    '      <ds-button />',
    '    }',
    '    @let local = "<q>";',
    '  </span>',
    '</div>',
  ].join('\n');
  fx.build(root, 'angular', { home: { files: { 'home.component.ts': ng('app-home', tpl) } } });
  const home = entityOf(compose(root), 'home');
  const file = fx.fileOf('angular', 'home');
  // the template starts on the backtick line (line 5 of the file), its first line is the rest of that line
  eq('UI-SCK-3 an element is an opening or self-closing tag; text, comments, interpolation, attribute values and control flow are not',
    ['span@8', 'i@12', 'b@14'].join(' '), home.foreign.map((f) => `${f.name}@${f.line}`).join(' '));
  eq('UI-SCK-3 an element of another entity inside control flow is a use at its line', `${ENT.button.dir}@${file}:17 ${ENT.field.dir}@${file}:10`, usesOf(compose(root), 'home').join(' '));
}
{
  // templateUrl: the file is read from the component file's folder, with its own line numbers
  const root = tmp('sck3-url');
  fx.build(root, 'angular', {
    home: {
      files: {
        'home.component.ts': "import { Component } from '@angular/core';\n@Component({ selector: 'app-home', templateUrl: './view/home.html' })\nexport class X {}\n",
        'view/home.html': '<div>\n  <ds-login-form></ds-login-form>\n  <p></p>\n</div>\n',
      },
    },
  });
  const home = entityOf(compose(root), 'home');
  eq('UI-SCK-3 a templateUrl file is read, with its own lines', `${ENT.form.dir}@${ENT.home.dir}/view/home.html:2`, usesOf(compose(root), 'home').join());
  eq('UI-SCK-3 an element of the templateUrl file is foreign at its own line', `p@${ENT.home.dir}/view/home.html:3`, home.foreign.map((f) => `${f.name}@${f.file}:${f.line}`).join());
}
{
  // skipped and unreadable cases
  const root = tmp('sck3-skip');
  fx.build(root, 'angular', {
    home: {
      files: {
        'home.component.ts': ng('app-home', '<ds-login-form></ds-login-form>'),
        'home.component.spec.ts': ng('app-spec', '<p></p>'),
        'home.stories.ts': ng('app-story', '<p></p>'),
        'types.d.ts': ng('app-types', '<p></p>'),
        'commented.ts': "// @Component({ selector: 'app-c', template: '<p></p>' })\n/* @Component({ selector: 'app-d', template: '<p></p>' }) */\nexport const X = 1;\n",
        'design/leftover.component.ts': ng('app-design', '<p></p>'),
      },
    },
    other: {
      files: {
        'a.component.ts': "import { Component } from '@angular/core';\n\n@Component({\n  selector: 'app-other',\n  template: TEMPLATE,\n})\nexport class A {}\n",
        'b.component.ts': "import { Component } from '@angular/core';\n\n@Component({\n  selector: 'app-other-b',\n  templateUrl: URL_CONSTANT,\n})\nexport class B {}\n",
        'c.component.ts': "import { Component } from '@angular/core';\n@Component({ selector: 'app-other-c', template: `<p>${'${x}'}</p>` })\nexport class C {}\n",
        'd.component.ts': "import { Component } from '@angular/core';\n@Component({ selector: 'app-other-d', templateUrl: './absent.html' })\nexport class D {}\n",
      },
    },
  });
  const r = compose(root);
  eq('UI-SCK-3 a spec, a story, a .d.ts, a comment and design/ hold no component', '0', String(entityOf(r, 'home').foreign.length));
  eq('UI-SCK-3 only the template of the real component is read', ENT.form.dir, pathsOf(r, 'home').join());
  const f = `${ENT.other.dir}/`;
  eq('UI-SCK-3 a template or templateUrl that is not a literal is unreadable, with the line of the property; a template with a substitution too; a templateUrl whose file is absent is skipped',
    `${f}a.component.ts:5 template is not a string literal|${f}b.component.ts:5 templateUrl is not a string literal|${f}c.component.ts:2 template is not a string literal`,
    entityOf(r, 'other').unreadable.map((u) => `${u.file}:${u.line} ${u.reason}`).join('|'));
}

// ---- UI-SCK-3, UI-SCK-36: a regular expression literal in a component file blanks nothing after it ------------------------------------
// Each literal holds a backtick, `/*`, a quote or a brace, which read as code would swallow the component below it.
for (const [what, code] of [
  ['a class holding /*', 'const RE = /[/*]/;'],
  ['a backtick', 'const RE = /`/g;'],
  ['a quote and a brace', 'const RE = /["\'{]/;'],
  ['a literal after return', 'const f = (s) => { return /`/.test(s); };'],
  ['a backtick in a substitution of a template', 'const s = `a ${/`/.test(RAW)} b`;'],
]) {
  const root = tmp('sck3-regex');
  fx.build(root, 'angular', { home: { files: { 'home.component.ts': ng('app-home', '<ds-button></ds-button>', code) } } });
  const r = compose(root);
  eq(`UI-SCK-3 UI-SCK-36 ${what}: the component and its template are still read`, ENT.button.dir, pathsOf(r, 'home').join());
}
// a division is no regular expression: the comment behind it stays a comment, and the `@Component(` in it is none
for (const code of ['const a = total! / 2;', 'const b = i++ / 2;', 'const c = (a + b) / 2;', 'const d = this.of / 2;', 'const e = x[0] / 2;']) {
  const root = tmp('sck3-division');
  fx.build(root, 'angular', { home: { files: { 'home.component.ts': ng('app-home', '<ds-button></ds-button>', `${code} // @Component(`) } } });
  const r = compose(root);
  eq(`UI-SCK-3 UI-SCK-36 the comment behind a division is a comment: ${code}`, `0 ${ENT.button.dir}`, `${entityOf(r, 'home').unreadable.length} ${pathsOf(r, 'home').join()}`);
}

// ---- UI-SCK-4: Angular elements --------------------------------------------------------------------------------------------------------
{
  const root = tmp('sck4');
  const items = ['use:button', 'raw:<DS-BUTTON></DS-BUTTON>', 'raw:<DIV></DIV>', 'raw:<ds-attr></ds-attr>', 'raw:<app-unknown></app-unknown>', 'raw:<router-outlet></router-outlet>', 'foreign', 'raw:<svg></svg>', 'raw:<button></button>'];
  fx.build(root, 'angular', {
    home: { tpl: items },
    icon: { files: { 'icon.component.ts': ng('button[ds-attr]', '') } },
  });
  const home = entityOf(compose(root), 'home');
  eq('UI-SCK-4 a tag that is the selector of a component of another entity is a use', ENT.button.dir, home.uses.map((u) => u.path).join());
  eq('UI-SCK-4 the tag is compared case-sensitively; an attribute selector, an unknown component and any other tag are foreign', 'DS-BUTTON ds-attr app-unknown p svg button', home.foreign.map((f) => f.name).join(' '));
  eq('UI-SCK-4 router-outlet is a slot and a container, compared case-insensitively, is nothing', '1', String(home.slots.length));
}
{
  // two entities with the same selector: the path first in byte order
  const root = tmp('sck4-dup');
  fx.build(root, 'angular', {
    home: { tpl: ['raw:<ds-dup></ds-dup>'] },
    field: { files: { 'field.component.ts': ng('ds-dup', '') } },
    button: { files: { 'button.component.ts': ng('ds-dup', '') } },
  });
  eq('UI-SCK-4 the same selector in two entities is a use of the one whose path is first in byte order', ENT.button.dir, pathsOf(compose(root), 'home').join());
}

// ---- UI-SCK-6: the layout containers ---------------------------------------------------------------------------------------------------
{
  eq('UI-SCK-6 UI-SCK-40 the Angular containers are the list of UI-ANG-61', 'div section main nav header footer aside article ul ol li ng-container ng-template', CONTAINERS.angular.join(' '));
  eq('UI-SCK-6 UI-SCK-41 the React Native containers are the six of UI-RN-57', 'View ScrollView SafeAreaView KeyboardAvoidingView FlatList SectionList', CONTAINERS.reactNative.join(' '));
  const root = tmp('sck6-ng');
  const tags = CONTAINERS.angular.map((t) => `raw:<${t}></${t}>`);
  fx.build(root, 'angular', { home: { tpl: [...tags, 'raw:<MAIN></MAIN>', 'raw:<router-outlet></router-outlet>'] } });
  const home = entityOf(compose(root), 'home');
  eq('UI-SCK-6 an Angular container is never a use and never foreign, whatever its case', '0 0', `${home.uses.length} ${home.foreign.length}`);
  eq('UI-SCK-6 router-outlet is not a container but the slot', '1', String(home.slots.length));
}

// ---- UI-SCK-5 and UI-SCK-18: the React Native adapter ----------------------------------------------------------------------------------
const rn = (imports, body, top) => `import React from 'react';\n${imports}\n${top || ''}export function X() {\n  return (\n${body}\n  );\n}\n`;
{
  const root = tmp('sck5');
  const home = rn(
    "import { View } from 'react-native';\nimport { LoginForm } from '../../../../ui/blocks/forms/login-form/LoginForm';",
    '    <View>\n      <LoginForm title="don\'t" />\n      {/* <Field /> */}\n      <Text>it\'s a "quote"</Text>\n      {"<Field />"}\n    </View>',
    "// <Field />\n/* <Field /> */\nconst note = '<Field />';\nconst tpl = `<Field /> ${1 < 2 ? 'a' : 'b'}`;\nconst re = /'<Field />/;\n",
  );
  fx.build(root, 'rn', { home: { files: { 'Home.tsx': home } } });
  const r = compose(root);
  eq('UI-SCK-5 comments, strings, templates, a regular expression and JSX text hold no element', ENT.form.dir, pathsOf(r, 'home').join());
  eq('UI-SCK-5 a Text element that is no use is foreign, at its line', `Text@${fx.where(root, fx.fileOf('rn', 'home'), '<Text>').split(':')[1]}`, entityOf(r, 'home').foreign.map((f) => `${f.name}@${f.line}`).join());
  eq('UI-SCK-5 the use is at the line of its element', fx.where(root, fx.fileOf('rn', 'home'), '<LoginForm'), `${entityOf(r, 'home').uses[0].file}:${entityOf(r, 'home').uses[0].line}`);
}
{
  // files read: .tsx and .jsx outside design/, not a test, a spec or a story; the file of a use is the first in byte order
  const root = tmp('sck5-files');
  const use = (name) => rn("import { Field } from '../../../../ui/blocks/forms/field/Field';", `    <Field name="${name}" />`);
  fx.build(root, 'rn', {
    home: {
      files: {
        'B.jsx': use('b'),
        'A.tsx': use('a'),
        'A.test.tsx': rn("import { Button } from '../../../../ui/base/controls/button/Button';", '    <Button />'),
        'A.spec.tsx': rn("import { Button } from '../../../../ui/base/controls/button/Button';", '    <Button />'),
        'A.stories.tsx': rn("import { Button } from '../../../../ui/base/controls/button/Button';", '    <Button />'),
        'design/Draft.tsx': rn("import { Button } from '../../../../../ui/base/controls/button/Button';", '    <Button />'),
      },
    },
  });
  const home = entityOf(compose(root), 'home');
  eq('UI-SCK-5 only .tsx and .jsx outside design/ and not a test, a spec or a story are read; an element used twice is one use in the first file', `${ENT.field.dir}@${ENT.home.dir}/A.tsx`, home.uses.map((u) => `${u.path}@${u.file}`).join());
}
{
  // a scan that cannot end is unreadable
  const root = tmp('sck5-unreadable');
  const files = {
    'A.tsx': rn('', '    <View />', '/* never closed\n'),
    'B.tsx': rn('', '    <View />', "const s = 'never closed;\n"),
    'C.tsx': rn('', '    <View />', 'const t = `never closed ${1}\n'),
    'D.tsx': rn('', '    <View>\n      <Field>\n'),
  };
  fx.build(root, 'rn', { home: { files } });
  const home = entityOf(compose(root), 'home');
  eq('UI-SCK-5 an unterminated comment, string, template or element is unreadable, with the line where it starts',
    ['A.tsx:3 unterminated comment', 'B.tsx:3 unterminated string', 'C.tsx:3 unterminated template', 'D.tsx:6 unterminated JSX element'].map((s) => `${ENT.home.dir}/${s}`).join('|'),
    home.unreadable.map((u) => `${u.file}:${u.line} ${u.reason}`).join('|'));
}
{
  // import resolution: a relative path, an alias, a renamed import, a barrel with a named and a star re-export
  const root = tmp('sck5-imports');
  put(root, 'tsconfig.json', '{ // comment\n  "compilerOptions": { "baseUrl": ".", "paths": { "@ui/*": ["src/ui/*"] } }\n}\n');
  put(root, 'src/ui/index.ts', "export { Button } from './base/controls/button/Button';\nexport * from './blocks/forms/field/Field';\n");
  put(root, 'src/kit/local.tsx', 'export function Local() { return null; }\n');
  const files = {
    'Home.tsx': rn(
      "import { View } from 'react-native';\nimport { Button as B } from '@ui/base/controls/button/Button';\nimport { Field } from '../../../../ui';\nimport type { LoginForm } from '../../../../ui/blocks/forms/login-form/LoginForm';\nimport { Local } from '../../../../kit/local';\nimport { Icon } from '../../../../ui';",
      '    <View>\n      <B />\n      <Field />\n      <Local />\n      <Icon />\n    </View>',
    ),
  };
  fx.build(root, 'rn', { home: { files } });
  const home = entityOf(compose(root), 'home');
  eq('UI-SCK-5 an alias import, a renamed import and a barrel (named and star re-export) resolve to the entity', `${ENT.button.dir} ${ENT.field.dir}`, pathsOf(compose(root), 'home').join(' '));
  eq('UI-SCK-5 a name that resolves to no entity folder, or that the barrel does not export, is foreign', 'Local Icon', home.foreign.map((f) => f.name).join(' '));
}

{
  const root = tmp('sck18');
  const body = [
    '<View />', '<SafeAreaView />', '<FlatList />', '<>', '</>', '<React.Fragment />', '<Fragment />', '<Wrap />', '<Animated.View />', '<Text />', '<Missing />', '<Field />',
  ].join('\n      ');
  const home = rn(
    "import { View, FlatList, Text } from 'react-native';\nimport { SafeAreaView } from 'react-native-safe-area-context';\nimport { Fragment } from 'react';\nimport { View as Wrap } from 'my-ui-kit';\nimport { Animated } from 'react-native';\nimport { Field } from '../../../../ui/blocks/forms/field/Field';",
    `    <View>\n      ${body}\n    </View>`,
  );
  fx.build(root, 'rn', { home: { files: { 'Home.tsx': home } }, main: { tpl: ['use:form', 'slot'] } });
  const r = compose(root);
  const h = entityOf(r, 'home');
  eq('UI-SCK-18 a container of the platform and the fragment are nothing; a container name from another package, a member element, a primitive and an unresolved name are foreign',
    'Wrap Animated.View Text Missing', h.foreign.map((f) => f.name).join(' '));
  eq('UI-SCK-18 a name that resolves to an entity is a use', ENT.field.dir, pathsOf(r, 'home').join());
  eq('UI-SCK-18 the list slots is empty', '0 0', `${h.slots.length} ${entityOf(r, 'main').slots.length}`);
  eq('UI-SCK-6 UI-SCK-41 the React Native containers and the fragment are neither a use nor foreign', '0', String(entityOf(r, 'main').foreign.length));
}

// ---- UI-SCK-5: valid TSX that looks like an element is no element, and a generic element is one ------------------------------------------
{
  const root = tmp('sck5-generics');
  const home = rn(
    "import { View } from 'react-native';\nimport { LoginForm } from '../../../../ui/blocks/forms/login-form/LoginForm';",
    [
      '    <View>',
      '      <LoginForm<string> a={1} />',
      '      <View><LoginForm<Array<string>>>x</LoginForm></View>',
      '      <LoginForm<() => void> onGo={go} />',
      '    </View>',
    ].join('\n'),
    [
      'const pick = <T extends object>(x: T) => x;',
      'const keep = <T,>(x: T) => x;',
      'const keepConst = <const T,>(x: T) => x;',
      'const withDefault = <T = string,>(x: T) => x;',
      'const both = <K extends keyof P, V extends P[K]>(k: K, v: V) => v;',
      'const st = useState<number>(0);',
      'const ids = new Map<string, number>();',
      'const el = <LoginForm<string> />;',
      '',
    ].join('\n'),
  );
  fx.build(root, 'rn', { home: { files: { 'Home.tsx': home, 'util.ts': 'const a = <Foo>bar;\nconst b = <Foo<Bar>>baz;\n' } } });
  const r = compose(root);
  eq('UI-SCK-5 a generic arrow function, a type argument list and a type assertion are not elements: nothing is unreadable', '', entityOf(r, 'home').unreadable.map((u) => u.reason).join());
  eq('UI-SCK-5 a generic element is a use of its entity, at its first line (here the one before the function)', `${ENT.form.dir}@${fx.where(root, fx.fileOf('rn', 'home'), 'const el = <LoginForm<string> />')}`, usesOf(r, 'home').join());
  eq('UI-SCK-5 only the elements are foreign-checked: no generic arrow leaks in as an element', '', entityOf(r, 'home').foreign.map((f) => f.name).join(' '));
}
{
  // the passport that matches the template passes: a generic element must not turn into a wrong built-from finding
  const root = tmp('sck5-generics-job');
  const files = { 'Home.tsx': "import { View } from 'react-native';\nimport { LoginForm } from '../../../../ui/blocks/forms/login-form/LoginForm';\nconst pick = <T extends object>(x: T) => x;\nexport const X = () => <View><LoginForm<string> a={1} /></View>;\n" };
  fx.build(root, 'rn', { home: { files } });
  const cp = require('child_process');
  const res = cp.spawnSync(process.execPath, [path.join(stackDir(), 'ui', 'tooling', 'ui-structure.cjs'), 'check', '--root', root], { encoding: 'utf8' });
  eq('UI-SCK-5 UI-SCK-12 a generic element and a generic arrow give no template and no built-from finding', 'ui-structure: OK\n', res.stdout);
}

// ---- UI-SCK-18: a container name that is not imported is foreign ---------------------------------------------------------------------
{
  const root = tmp('sck18-unimported');
  fx.build(root, 'rn', { home: { files: { 'Home.tsx': "import React from 'react';\nexport function X() {\n  return <View />;\n}\n" } } });
  const h = entityOf(compose(root), 'home');
  eq('UI-SCK-18 a container name that is not imported is a name that resolves to no entity, so foreign', 'View@3', h.foreign.map((f) => `${f.name}@${f.line}`).join());
}

// ---- UI-SCK-4: a tag that equals the selector of the entity itself is foreign -----------------------------------------------------------
{
  const root = tmp('sck4-own');
  fx.build(root, 'angular', {
    form: { files: { 'form.component.ts': ng('ds-login-form', '<ds-login-form></ds-login-form><ds-field></ds-field>') } },
  });
  const c = entityOf(compose(root), 'form');
  eq('UI-SCK-4 UI-SCK-2 an entity never uses itself: its own selector is foreign and the other entity is a use', `${ENT.field.dir} ds-login-form`, `${c.uses.map((u) => u.path).join()} ${c.foreign.map((f) => f.name).join()}`);
}

// ---- UI-SCK-20: the slots of the record and the slots of the layout passport stay apart ------------------------------------------------
for (const platform of ['angular', 'rn']) {
  const root = tmp(`sck20-${platform}`);
  fx.build(root, platform);
  const r = compose(root);
  const layout = discoveryOf(r, 'main');
  eq(`UI-SCK-20 ${platform}: the layout passport's slots, named with their blocks, are in entity.data.slots`, JSON.stringify([{ name: 'header', blocks: ['DS-LOGIN-FORM'] }, { name: 'content', blocks: [] }]), JSON.stringify(layout.data.slots));
  eq(`UI-SCK-20 ${platform}: the record's slots are the places in the template`, platform === 'angular' ? '1' : '0', String(entityOf(r, 'main').slots.length));
  check(`UI-SCK-20 ${platform}: the entity has no list of file and line in place of the passport's slots`, !Array.isArray(layout.slots) || layout.slots.every((s) => !('line' in s)), JSON.stringify(layout.slots));
  const home = discoveryOf(r, 'home');
  eq(`UI-SCK-20 ${platform}: a screen's record has its own slots list next to its entity`, '0', String(entityOf(r, 'home').slots.length));
  check(`UI-SCK-20 ${platform}: the screen entity has no slots of the record`, home.slots === undefined);
}

// ---- UI-SCK-32: the `support` list ----------------------------------------------------------------------------------------------------------
for (const platform of ['angular', 'rn']) {
  const DOMAIN = 'src/ui/blocks/forms/_support';
  const GROUP = 'src/ui/base/controls/_support';
  const root = tmp(`sck32-${platform}`);
  fx.build(root, platform);
  const zeta = fx.putSupport(root, platform, `${DOMAIN}/zeta`, 'zeta', ['use:icon', 'foreign']);
  const deep = fx.putSupport(root, platform, `${GROUP}/a/b/deep`, 'deep', ['use:field', 'use:home']);
  const own = fx.putSupport(root, platform, `${GROUP}/own`, 'own', ['foreign', 'container']);
  // not entries: a file with no component, a spec, a story, a declaration and a test file, a folder of nothing, a node_modules folder,
  // and a `_support` folder that lies in no group or domain folder
  put(root, `${DOMAIN}/helper.ts`, "import { Icon } from '../../../base/controls/icon/Icon';\nexport const kinds = [Icon];\n");
  put(root, `${DOMAIN}/zeta/zeta.component.spec.ts`, ng('ds-support-spec', '<ds-icon></ds-icon>'));
  put(root, `${DOMAIN}/zeta/zeta.component.stories.ts`, ng('ds-support-story', '<ds-icon></ds-icon>'));
  put(root, `${DOMAIN}/zeta/types.d.ts`, 'export declare const x: string;\n');
  put(root, `${DOMAIN}/zeta/Zeta.test.tsx`, 'export const T = () => <Icon />;\n');
  put(root, `${DOMAIN}/empty/.gitkeep`, '');
  fx.putSupport(root, platform, `${DOMAIN}/node_modules/dep`, 'dep', ['use:icon']);
  fx.putSupport(root, platform, 'src/lib/_support/row', 'row', ['use:icon']);
  fx.putSupport(root, platform, 'src/features/core/_support/row', 'row', ['use:icon']);
  const r = compose(root);
  eq(`UI-SCK-32 ${platform}: one entry per component file at any depth, sorted by file in byte order`, [deep, own, zeta].sort().join(' '), r.support.map((x) => x.file).join(' '));
  eq(`UI-SCK-32 ${platform}: an entry is exactly {file, composition}, the composition has the four lists`, 'file,composition uses,slots,foreign,unreadable', `${Object.keys(r.support[0]).join()} ${Object.keys(r.support[0].composition).join()}`);
  eq(`UI-SCK-32 ${platform}: the _support folder is no entity`, Object.values(ENT).map((e) => e.dir).sort().join(' '), r.entities.map((x) => x.entity.path).join(' '));
  const designFile = fx.putSupport(root, platform, `${DOMAIN}/design/x`, 'x', ['use:icon']);
  const designDeep = fx.putSupport(root, platform, `${GROUP}/row/design`, 'y', ['use:icon']);
  const r2 = compose(root);
  eq(`UI-SCK-32 ${platform}: a folder named design below _support/ is read at any depth`, [designFile, designDeep].sort().join(' '),
    r2.support.map((x) => x.file).filter((f) => f === designFile || f === designDeep).sort().join(' '));
  const of = (file) => r.support.find((x) => x.file === file).composition;
  eq(`UI-SCK-32 ${platform}: the record is the one of UI-SCK-2 for the file alone`, `${ENT.icon.dir}@${fx.where(root, zeta, fx.useText(platform, 'icon'))} ${platform === 'angular' ? 'p' : 'Text'}`,
    `${of(zeta).uses.map((u) => `${u.path}@${u.file}:${u.line}`).join()} ${of(zeta).foreign.map((x) => x.name).join()}`);
  eq(`UI-SCK-32 ${platform}: a block and a screen are uses, with their level and ID`, 'screen null block DS-FIELD',
    of(deep).uses.map((u) => `${u.level} ${u.id}`).join(' '));
  eq(`UI-SCK-32 ${platform}: a component with only its own markup is an entry with no use`, '0', String(of(own).uses.length));
}
{
  // a templateUrl file, an unreadable template, a tag or an import of another _support component, a root of both platforms
  const DOMAIN = 'src/ui/blocks/forms/_support';
  const root = tmp('sck32-url');
  fx.build(root, 'angular');
  put(root, `${DOMAIN}/row/row.component.ts`, "import { Component } from '@angular/core';\n@Component({ selector: 'ds-support-row', templateUrl: './row.component.html' })\nexport class RowComponent {}\n");
  put(root, `${DOMAIN}/row/row.component.html`, '<div>\n  <ds-icon></ds-icon>\n  <ds-support-other></ds-support-other>\n</div>\n');
  put(root, `${DOMAIN}/other/other.component.ts`, ng('ds-support-other', '<p></p>'));
  put(root, `${DOMAIN}/bad/bad.component.ts`, "import { Component } from '@angular/core';\n\n@Component({\n  selector: 'ds-support-bad',\n  templateUrl: URL,\n})\nexport class X {}\n");
  const r = compose(root);
  const row = r.support.find((x) => x.file === `${DOMAIN}/row/row.component.ts`).composition;
  eq('UI-SCK-32 UI-SCK-3 a templateUrl file is read, the place is the template file', `${ENT.icon.dir}@${DOMAIN}/row/row.component.html:2`, row.uses.map((u) => `${u.path}@${u.file}:${u.line}`).join());
  eq('UI-SCK-32 UI-SCK-18 the tag of another _support component is foreign', 'ds-support-other', row.foreign.map((f) => f.name).join());
  eq('UI-SCK-32 an unreadable template is in the unreadable list of its entry', `${DOMAIN}/bad/bad.component.ts:5 templateUrl is not a string literal`,
    r.support.find((x) => x.file === `${DOMAIN}/bad/bad.component.ts`).composition.unreadable.map((u) => `${u.file}:${u.line} ${u.reason}`).join());
  const mixed = tmp('sck32-mixed');
  fx.build(mixed, 'angular', { icon: { platform: 'rn' } });
  put(mixed, `${DOMAIN}/rn/Other.tsx`, "import { View } from 'react-native';\nexport const Other = () => <View />;\n");
  put(mixed, `${DOMAIN}/rn/Rn.tsx`, "import { View } from 'react-native';\nimport { Other } from './Other';\nimport { Icon } from '../../../../base/controls/icon/Icon';\nexport const Rn = () => <View><Other /><Icon /></View>;\n");
  fx.putSupport(mixed, 'angular', `${DOMAIN}/ng`, 'ng', ['foreign']);
  const m = compose(mixed);
  eq('UI-SCK-32 UI-SCK-5 the adapter follows from the file: both platforms in one _support folder', `${DOMAIN}/ng/ng.component.ts ${DOMAIN}/rn/Other.tsx ${DOMAIN}/rn/Rn.tsx`, m.support.map((x) => x.file).join(' '));
  const rn = m.support.find((x) => x.file === `${DOMAIN}/rn/Rn.tsx`).composition;
  eq('UI-SCK-32 UI-SCK-18 an import of another _support component is foreign, the palette import is a use', `${ENT.icon.dir} Other`, `${rn.uses.map((u) => u.path).join()} ${rn.foreign.map((f) => f.name).join()}`);
}

// ---- UI-SCK-5, UI-SCK-36: React Native import statements as they are written ------------------------------------------------------------------------
{
  const form = `'../../../../ui/blocks/forms/login-form/LoginForm'`;
  const seen = (imports, body) => {
    const root = tmp('sck5-imports');
    fx.build(root, 'rn', { home: { files: { 'Home.tsx': `${imports.join('\n')}\nexport function Home() {\n  return (\n    ${body}\n  );\n}\n` } } });
    const r = entityOf(compose(root), 'home');
    return `${r.uses.map((u) => u.path).join()}|${r.foreign.map((f) => f.name).join()}`;
  };
  const view = "import { View } from 'react-native';";
  const use = `${ENT.form.dir}|`;
  const written = [
    ['a line comment before the name of a block', [view, `import {\n  // form\n  LoginForm,\n} from ${form};`], '<View><LoginForm /></View>', use],
    ['a block comment before the name of a block', [view, `import { /* x */ LoginForm } from ${form};`], '<View><LoginForm /></View>', use],
    ['a block comment before a container', ["import { /* x */ View } from 'react-native';", `import { LoginForm } from ${form};`], '<View><LoginForm /></View>', use],
    ['a second import on the same line', [`${view} import { LoginForm } from ${form};`], '<View><LoginForm /></View>', use],
    ['an import in a block comment gives no binding', ["/*\nimport { View } from 'react-native';\n*/"], '<View />', '|View'],
    ['an import in a template literal gives no binding', ["const doc = `\nimport { View } from 'react-native';\n`;"], '<View />', '|View'],
    ['a commented-out import does not replace the real one', [view, "/*\nimport { View } from './old';\n*/"], '<View />', '|'],
  ];
  for (const [what, imports, body, want] of written) eq(`UI-SCK-5 UI-SCK-36 ${what}`, want, seen(imports, body));
}

// ---- UI-SCK-5, UI-SCK-36: React Native re-exports and tags as they are written ----------------------------------------------------------------------
{
  const reexport = require('./ui-reexport-cases.cjs');
  const form = '../ui/blocks/forms/login-form/LoginForm';
  const recordFor = (text, barrel, extra) => {
    const root = tmp('sck5-reexports');
    fx.build(root, 'rn', { home: { files: { 'Home.tsx': text } } });
    if (barrel !== undefined) put(root, 'src/shared/index.ts', barrel);
    for (const [name, content] of Object.entries(extra || {})) put(root, `${ENT.form.dir}/${name}`, content);
    const r = entityOf(compose(root), 'home');
    return `${r.unreadable.length}|${r.uses.map((u) => u.path).join()}|${r.foreign.map((f) => f.name).join()}`;
  };
  const view = "import { View } from 'react-native';\n";
  const screen = `${view}import { LoginForm } from '../../../../shared';\nexport function Home() {\n  return <View><LoginForm /></View>;\n}\n`;
  for (const c of reexport.cases(form)) eq(`UI-SCK-5 UI-SCK-36 ${c.what}`, c.reached ? `0|${ENT.form.dir}|` : '0||LoginForm', recordFor(screen, c.barrel, c.extra));
  const tagged = `${view}import { LoginForm } from '../../../../ui/blocks/forms/login-form/LoginForm';\n${reexport.taggedScreen('View')}`;
  eq('UI-SCK-5 comments in a type constraint and in a closing tag leave the file readable', `0|${ENT.form.dir}|`, recordFor(tagged));
  for (const c of reexport.letterTags) {
    const imports = c.local === null ? '' : `import { LoginForm as ${c.local} } from '${form.replace('../', '../../../../')}';\n`;
    const text = `${view}${imports}export function Home() {\n  return <View>${c.body}</View>;\n}\n`;
    eq(`UI-SCK-5 UI-SCK-36 ${c.what}`, `0|${c.used ? ENT.form.dir : ''}|${c.foreign}`, recordFor(text));
  }
}

finish('the composition parser reads the Angular and the React Native templates into uses, slots, foreign and unreadable lists');
