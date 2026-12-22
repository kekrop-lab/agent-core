// tests/lib/ui-reexport-cases.cjs — `export ... from` as it is written in a barrel, and the tags a .tsx file may hold, run
// for the React and the React Native adapter by their composition tests. Node core only.
//
//   cases(form) -> [{what, barrel, reached, extra}]: `barrel` is the text of src/shared/index.ts, `form` the path of the
//                  block's component from there; `reached` says whether importing LoginForm from the barrel is a use of
//                  the block; `extra` are files of the block's own folder.

'use strict';

require('./case-guard.cjs');

const cases = (form) => {
  const named = `export { LoginForm } from '${form}';\n`;
  const star = "export * from '../ui/blocks/forms/login-form/Extra';\n";
  const reached = (what, barrel, extra) => ({ what, barrel, reached: true, extra: extra || {} });
  const not = (what, barrel, extra) => ({ what, barrel, reached: false, extra: extra || {} });
  return [
    reached('a line comment before the name in the list', `export {\n  // form\n  LoginForm,\n} from '${form}';\n`),
    reached('a block comment before the name in the list', `export { /* x */ LoginForm } from '${form}';\n`),
    reached('comments between every part of a renaming re-export', `export /* a */ { Missing /* b */ as /* c */ Other, default as /* d */ LoginForm // e\n} /* f */ from /* g */ '${form}';\n`),
    reached('a second statement on the same line', `export const a = 1; export { LoginForm } from '${form}';\n`),
    reached('a name with non-ASCII letters beside it in the list', `export { Éditeur, LoginForm } from '${form}';\n`),
    reached('a quoted export name beside it in the list', `export { helper as 'x y', LoginForm } from '${form}';\n`),
    reached('a quoted name with a comma and a brace beside it', `export { helper as 'a, b }', LoginForm } from '${form}';\n`),
    reached('an export list with non-ASCII letters behind export *', star, { 'Extra.ts': 'const LoginForm = 1; const Éditeur = 2;\nexport { Éditeur, LoginForm };\n' }),
    reached('an export list with a quoted name behind export *', star, { 'Extra.ts': "const LoginForm = 1;\nexport { LoginForm as 'x y', LoginForm };\n" }),
    reached('a comment in export *', `export /* a */ * /* b */ from '${form}';\n`),
    not('a re-export in a block comment', `/*\n${named}*/\n`),
    not('a re-export in a template literal', `export const doc = \`\n${named}\`;\n`),
    reached('a generic arrow and a type assertion of a .ts barrel before it', `const pick = <T>(x: T) => x;\nconst n = <number>pick(1);\n${named}`),
    reached('a declaration with a comment behind export *', star, { 'Extra.ts': 'export /* x */ const /* y */ LoginForm = 1;\n' }),
    reached('an export list with a comment behind export *', star, { 'Extra.ts': 'const LoginForm = 1;\nexport /* x */ { LoginForm };\n' }),
    not('a commented-out declaration behind export *', star, { 'Extra.ts': '// export const LoginForm = 1;\n' }),
    not('a declaration in a string behind export *', star, { 'Extra.ts': "const s = 'export const LoginForm = 1;';\n" }),
  ];
};

// The body of a screen component file whose tags hold comments, with the `<View>`-like container `box`.
const taggedScreen = (box) => `const pick = <T /* c */ extends /* d */ object>(x: T) => x;\nexport function Home() {\n  return <${box}><${box}></${box} /* > { */><LoginForm /></${box} // > {\n  >;\n}\n`;

// Tags whose names are JavaScript identifiers with non-ASCII letters: [{what, local, body, used, foreign}], `local` the name
// the screen imports LoginForm as (null: no import of it), `body` the JSX inside the container.
const letterTags = [
  { what: 'a tag that begins with a non-ASCII letter', local: 'Éditeur', body: '<Éditeur />', used: true, foreign: '' },
  { what: 'a tag with a non-ASCII letter inside, with children', local: 'Logiñ', body: '<Logiñ></Logiñ>', used: true, foreign: '' },
  { what: 'a tag of letters outside the first Unicode plane', local: '𝒳', body: '<𝒳 />', used: true, foreign: '' },
  { what: 'a tag nobody imports', local: null, body: '<Кнопка></Кнопка>', used: false, foreign: 'Кнопка' },
  { what: 'a member tag', local: null, body: '<Form.Éditeur />', used: false, foreign: 'Form.Éditeur' },
  { what: 'a hyphenated tag', local: null, body: '<my-é />', used: false, foreign: 'my-é' },
];

module.exports = { cases, taggedScreen, letterTags };
