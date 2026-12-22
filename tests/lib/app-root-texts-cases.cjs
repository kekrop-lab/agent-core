// tests/lib/app-root-texts-cases.cjs — the cases of tests/app-root-texts.test.sh (facts TOOL-ROOT-40..45): the role-loaded files of the
// UI layers, the /onboard command and the READMEs, read from the working tree. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');

const repo = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(repo, ...rel.split('/')), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel) => fs.existsSync(path.join(repo, ...rel.split('/')));

// ---- TOOL-ROOT-40: the files are found by the rule of the fact, so a new one is covered ---------------------------------
const PHRASE = 'are read from the application root';
const PATH_RE = /(^|[^A-Za-z0-9_.\/-])(src|design)\//m;
const files = new Set();
for (const layer of ['ui', 'ui-web', 'ui-react-native', 'angular', 'react']) {
  for (const line of read(`stack/${layer}/index.md`).split('\n')) {
    const row = line.match(/^\|\s*([a-z-]+)\s*\|\s*(\S+)\s*\|/);
    if (row && ['designer', 'translator', 'coder', 'reviewer'].includes(row[1])) files.add(`stack/${layer}/${row[2]}`);
  }
  if (!exists(`stack/${layer}/roles`)) continue;
  for (const role of fs.readdirSync(path.join(repo, 'stack', layer, 'roles'))) {
    for (const f of ['SKILL.md', 'agent.md']) if (exists(`stack/${layer}/roles/${role}/${f}`)) files.add(`stack/${layer}/roles/${role}/${f}`);
  }
}
let carrying = 0;
for (const f of files) {
  const text = read(f);
  if (!PATH_RE.test(text)) continue;
  carrying++;
  const lines = text.split('\n').filter((l) => l.includes(PHRASE));
  eq(`TOOL-ROOT-40 ${f} has exactly one line with the phrase`, 1, lines.length);
  check(`TOOL-ROOT-40 ${f}: the line names both src/ and design/`, lines.length === 1 && lines[0].includes('`src/`') && lines[0].includes('`design/`'), lines[0]);
}
check('TOOL-ROOT-40 the rule finds files with such paths', carrying >= 5, String(carrying));
check('TOOL-ROOT-40 the files of stack/react are among them', files.has('stack/react/structure.md') && files.has('stack/react/invariants.md'), [...files].join(' '));

// ---- TOOL-ROOT-41, TOOL-ROOT-42: /onboard ------------------------------------------------------------------------------
const flat = (s) => s.replace(/\s+/g, ' ');
const onboard = flat(read('core/commands/onboard.md'));
for (const [fact, what] of [
  [41, 'looked for only when the repository root has no `package.json` and no `pom.xml`'],
  [41, 'a folder under `node_modules`, `.claude`, `docs` or `.git`; a folder below another candidate'],
  [41, 'reactor module or a workspace package'],
  [41, 'git does not ignore'],
  [41, 'No candidate: say nothing'],
  [42, 'show the file `{ "appRoot": "<folder>" }` and ask for confirmation'],
  [42, 'with several, list them and ask which one, or none'],
  [42, 'No answer or a refusal writes nothing'],
  [42, 'already an answer, neither asked about nor changed'],
  [42, 'as unusable and never write it'],
  [42, 'run the sync of the instructions at the same tag'],
]) check(`TOOL-ROOT-${fact} onboard.md says [${what}]`, onboard.includes(what), 'missing');

// ---- TOOL-ROOT-43, TOOL-ROOT-44: the one section of README.md -------------------------------------------------------------
const readme = read('README.md');
const HEADING = '### Application sources in a subfolder\n';
eq('TOOL-ROOT-43 README.md has one section with the title', 2, readme.split(HEADING).length);
const section = flat((readme.split(HEADING)[1] || '').split(/\n##+ /)[0]);
for (const what of ['.claude/project-layout.json', 'inside the application root | the sources, `design/`, the package manifest or root `pom.xml`, the lockfile, `.storybook`, the tool configurations',
  'outside, in the repository root | `.claude/`, `docs/`, `.gitlab-ci.yml`', 'whole-command CI variables | the application root',
  '`.claude/docs-facts.json` and `.claude/mcp-gitlab-config.json`; input CI variables; file options of `MAVEN_CLI_OPTS` | the repository root']) {
  check(`TOOL-ROOT-43 the section says [${what}]`, section.includes(what), section);
}
for (const what of ['Move the application into the folder', 'Write `.claude/project-layout.json`', 'to a release that supports `appRoot`', 'Drop the folder prefix', 'Input CI variables keep it, or gain it',
  'Update the paths in `.claude/docs-facts.json`', 'Change every relative path into `.claude/`, wherever the file lies', '`extends`, `require` and `import` paths of the tool configurations and of `.storybook/`, and package scripts',
  'Each folder level adds one `../`', 'from `.storybook/` inside `app/` the path is `../../.claude/`', 'docs-facts.cjs accept', 'one merge request']) {
  check(`TOOL-ROOT-44 the steps say [${what}]`, section.includes(what), section);
}

// ---- TOOL-ROOT-45: the layer READMEs link to the section by the URL of the canonical repository -----------------------------
const URL = 'https://gitlab.com/kekrop-lab/agent-core/instructions/-/blob/master/README.md#application-sources-in-a-subfolder';
for (const layer of ['java', 'ui', 'ui-web', 'ui-react-native', 'angular', 'react']) {
  const text = read(`stack/${layer}/README.md`);
  check(`TOOL-ROOT-45 stack/${layer}/README.md links to the section`, text.includes(`](${URL})`), 'missing');
  check(`TOOL-ROOT-45 stack/${layer}/README.md repeats neither the list nor the steps`, !text.includes('inside the application root |') && !text.includes('Move the application into the folder'), 'repeated');
}

// ---- UI-ROOT-8: every place that has a file of the application import or extend a path of .claude/ says how the path reads in a subfolder -----
const NOTE = /one (more )?`\.\.\/` per\s+(\/\/\s+)?folder level/;
// The paragraphs (of a list: the steps) that write such a path, or tell to copy a preview that holds one.
const WRITES = /(require\(|from |extends: \[)'\.\/\.claude\/|storybook-preview\.ts` to `\.storybook/;
let places = 0;
for (const layer of ['ui', 'ui-web', 'ui-react-native', 'angular', 'react']) {
  const readmeText = read(`stack/${layer}/README.md`);
  // A note stands in the step or paragraph itself, or in one of the two that follow a code block.
  const blocks = readmeText.replace(/```[\s\S]*?```/g, (code) => code.replace(/\n\s*\n/g, '\n')).split(/\n\s*\n|\n(?=\d+\. )/);
  blocks.forEach((block, i) => {
    if (!WRITES.test(block)) return;
    places++;
    const near = [block, blocks[i + 1] || '', blocks[i + 2] || ''].join('\n');
    check(`UI-ROOT-8 stack/${layer}/README.md says it at: ${block.trim().slice(0, 80)}`, NOTE.test(near), 'no note');
  });
  const preview = `stack/${layer}/templates/storybook-preview.ts`;
  if (!exists(preview)) continue;
  places++;
  check(`UI-ROOT-8 the header of ${preview} says it`, NOTE.test(read(preview)), 'no note');
}
check('UI-ROOT-8 the rule finds the places', places >= 9, String(places));

// ---- UI-ROOT-3, UI-WA-29, UI-RNA-34: the role-loaded texts name the root the scripts read these paths from -----------------
for (const f of ['ui/palette.md', 'ui/locale.md', 'ui/design.md', 'ui/roles/translator/patterns.md', 'ui/roles/designer/patterns.md',
  'ui-web/a11y.md', 'ui-react-native/a11y.md']) {
  const hit = read(`stack/${f}`).match(/repo(sitory)?(-root)?-relative|relative to the repository root|inside the repository/);
  check(`UI-ROOT-3 stack/${f} names no path by the repository root`, hit === null, hit && hit[0]);
}

finish('the role-loaded files of the UI layers, /onboard and the READMEs name the application root');
