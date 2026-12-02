#!/usr/bin/env node
// generate-fixture.cjs - the generator of the synthetic Storybook project of the render measurement (Task #1210, parent #1206).
//
// WHY A SYNTHETIC PROJECT. The bare fixture of tests-playwright costs ~260 ms per story (Task #1207) because it has no web
// fonts, no images and no framework bundle. A real consumer project has all three, so a measurement on the bare fixture would
// show a floor, not the cost. This generator writes a project of the same kind in neutral UI vocabulary: ~170 entities (base
// elements, blocks, one layout, screens) with a passport and a sample per state, a React component and one story per state,
// web fonts, PNG images drawn as CSS background images, SVG icons drawn as CSS mask images, and a Storybook (framework
// builder: react-vite, the Storybook version of the table of stack/ui-web/README.md) whose preview bundle is framework sized.
// It is a fixture: nothing here is a product, and nothing of a consumer is in it.
//
// Two commands, so that the dependency install between them is the one a consumer job runs (`npm ci` from a lockfile):
//   node generate-fixture.cjs skeleton --out <dir>   package.json + package-lock.json (copied from ./project/) and tsconfig.json
//   node generate-fixture.cjs content  --out <dir> [--entities <n>] [--no-assets]
//        everything else: .storybook/, design/style (tokens, base, fonts, images, icons), the entity folders, the story files and
//        entities.json (the manifest the measurement reads). Fonts are copied from node_modules/@fontsource of <dir>, so `content`
//        runs after the install; --no-assets writes no font, image or icon (the entity sources alone, which need no install).
// The output is a pure function of the arguments: a second run writes the same bytes.
//
// Entity counts for --entities N (default 170): bases = N - 60, blocks = 50, layouts = 1, screens = 9.

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const HERE = __dirname;
const REPO = path.resolve(HERE, '..', '..');

// ---- vocabulary (neutral UI words only)
const NOUNS = ('row list field toolbar panel item card badge chip tab menu tooltip dialog drawer table cell header footer avatar button icon link label input '
  + 'select switch slider tag breadcrumb pagination stepper progress spinner alert banner divider grid stack tree accordion popover toast checkbox radio '
  + 'textarea rating calendar carousel timeline skeleton sidebar navbar tabbar searchbox dropdown combobox datepicker uploader gauge meter kbd code quote '
  + 'figure caption heading paragraph thumbnail gallery lightbox stat legend key hint notice callout ribbon pill swatch handle grip rail track thumb '
  + 'scrollbar splitter pane sheet modal overlay backdrop mask frame tile cluster toggle spacer ornament glyph sprite marker anchor bullet bar cap lid '
  + 'dock deck tray shelf slot lane strip band chunk block cube dot line ring arc wedge pad plate board stage').split(' ');
const GROUPS = ['controls', 'inputs', 'display', 'navigation', 'feedback'];
const BLOCK_HEADS = ['settings', 'search', 'filter', 'user', 'record', 'media', 'status', 'message', 'account', 'report'];
const BLOCK_TAILS = ['panel', 'list', 'card', 'form', 'strip'];
const BLOCK_DOMAINS = { panel: 'panels', list: 'lists', card: 'cards', form: 'forms', strip: 'strips' };
const SCREENS = [['account', 'home'], ['account', 'settings'], ['account', 'profile'], ['records', 'inbox'], ['records', 'search'], ['records', 'review'], ['records', 'history'], ['help', 'help'], ['help', 'about']];
const STATES = ['default', 'hover', 'focus', 'disabled', 'error', 'loading', 'empty'];
const IMAGE_COUNT = 16;
const ICON_COUNT = 24;

const pascal = (s) => s.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
const idOf = (name) => `DS-${name.toUpperCase()}`;

function put(root, rel, text) {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

// A deterministic generator: the same numbers on every run and every machine.
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- PNG (a gradient with a little noise, so that the file is a few hundred KB like a texture of a real project)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf) => {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(width, height, seed) {
  const rnd = prng(seed);
  const rowLen = 1 + width * 3;
  const raw = Buffer.alloc(rowLen * height);
  const hue = [rnd() * 255, rnd() * 255, rnd() * 255];
  for (let y = 0; y < height; y++) {
    raw[y * rowLen] = 0;
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        const base = hue[c] * 0.5 + ((x * (c + 1) + y * (3 - c)) % 255) * 0.5;
        raw[y * rowLen + 1 + x * 3 + c] = Math.max(0, Math.min(255, Math.round(base + (rnd() - 0.5) * 14)));
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- SVG icon (a rounded polygon, drawn as a mask)
function svgIcon(i) {
  const rnd = prng(1000 + i);
  const pts = [];
  const n = 5 + (i % 4);
  for (let k = 0; k < n; k++) {
    const a = (Math.PI * 2 * k) / n;
    const r = 7 + rnd() * 4;
    pts.push(`${(12 + Math.cos(a) * r).toFixed(2)},${(12 + Math.sin(a) * r).toFixed(2)}`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><polygon points="${pts.join(' ')}" fill="#000"/><circle cx="12" cy="12" r="${2 + (i % 3)}" fill="#fff"/></svg>\n`;
}

// ---- the entities
function entityList(total) {
  const baseCount = total - 60;
  if (baseCount < 10 || baseCount > NOUNS.length) throw new Error(`--entities must give between 10 and ${NOUNS.length} base elements (entities - 60); got ${baseCount}`);
  if (new Set(NOUNS).size !== NOUNS.length) throw new Error('the vocabulary holds a duplicate word');
  const list = [];
  const bases = [];
  for (let i = 0; i < baseCount; i++) {
    const name = NOUNS[i];
    const e = { level: 'base', name, id: idOf(name), dir: `src/ui/base/${GROUPS[i % GROUPS.length]}/${name}`, states: STATES.slice(0, 2 + (i % 3)), image: i % IMAGE_COUNT, icon: i % ICON_COUNT, uses: [], title: `Base/${pascal(name)}` };
    list.push(e);
    bases.push(e);
  }
  const blocks = [];
  for (let i = 0; i < 50; i++) {
    const head = BLOCK_HEADS[i % BLOCK_HEADS.length];
    const tail = BLOCK_TAILS[Math.floor(i / BLOCK_HEADS.length)];
    const name = `${head}-${tail}`;
    const a = bases[(i * 7) % bases.length];
    const b = bases[(i * 13 + 3) % bases.length];
    const e = { level: 'block', name, id: idOf(name), dir: `src/ui/blocks/${BLOCK_DOMAINS[tail]}/${name}`, states: STATES.slice(0, 2 + (i % 2)), image: (i + 5) % IMAGE_COUNT, icon: (i + 9) % ICON_COUNT, uses: a === b ? [a] : [a, b], title: `Block/${pascal(name)}` };
    list.push(e);
    blocks.push(e);
  }
  const layout = { level: 'layout', name: 'main', dir: 'src/app/layouts/main', states: ['default', 'compact'], image: 3, icon: 4, uses: [blocks[0]], title: 'Layout/Main' };
  list.push(layout);
  SCREENS.forEach(([feature, name], i) => {
    list.push({ level: 'screen', name, id: null, dir: `src/features/${feature}/screens/${name}`, states: ['default', 'empty'], image: (i + 2) % IMAGE_COUNT, icon: (i + 6) % ICON_COUNT, uses: [blocks[(i * 5 + 1) % blocks.length], blocks[(i * 5 + 2) % blocks.length]], layout: 'main', title: `Screen/${pascal(name)}` });
  });
  return list;
}

const relImport = (fromDir, toDir, file) => {
  let rel = path.posix.relative(fromDir, toDir);
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return `${rel}/${file}`;
};

// ---- the writers of one entity
function sampleHtml(e, state) {
  const slot = e.level === 'layout' && state === 'default' ? '<main data-ui-slot="content"><p>placeholder</p></main>' : '<main><p>content</p></main>';
  const body = e.level === 'layout' ? `<header>top</header>\n${slot}` : `<p>${e.name} ${state}</p>`;
  return `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<link rel="stylesheet" href="../${e.name}.css">\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

function entityCss(e) {
  const c = e.name;
  const img = (n) => `url('/assets/images/tex-${String(n % IMAGE_COUNT).padStart(2, '0')}.png')`;
  const ico = (n) => `url('/assets/icons/ic-${String(n % ICON_COUNT).padStart(2, '0')}.svg')`;
  return `.${c} {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  font-family: var(--font-sans);
  color: var(--text);
  background: var(--surface) ${img(e.image)} center / cover no-repeat;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.${c}--hover { box-shadow: var(--shadow-1); }
.${c}--focus { outline: 2px solid var(--accent); }
.${c}--disabled { opacity: 0.5; }
.${c}--error { border-color: var(--danger); }
.${c}--loading { cursor: progress; }
.${c}--empty { min-height: 80px; }
.${c}__head { display: flex; align-items: center; gap: 8px; font-weight: 600; }
.${c}__icon {
  width: 20px;
  height: 20px;
  background: currentColor;
  -webkit-mask: ${ico(e.icon)} center / contain no-repeat;
  mask: ${ico(e.icon)} center / contain no-repeat;
}
.${c}__body { display: flex; flex-direction: column; gap: 4px; }
.${c}__item { display: flex; align-items: center; gap: 6px; font-family: var(--font-mono); font-size: 12px; }
.${c}__chip { width: 14px; height: 14px; border-radius: 3px; background-image: ${img(e.image + 7)}; background-size: cover; }
.${c}__badge::before {
  content: '';
  display: inline-block;
  width: 10px;
  height: 10px;
  background: var(--accent);
  -webkit-mask-image: ${ico(e.icon + 11)};
  mask-image: ${ico(e.icon + 11)};
}
`;
}

function componentTsx(e) {
  const c = e.name;
  const Name = pascal(c);
  const uses = e.uses.map((u) => `import { ${pascal(u.name)} } from '${relImport(e.dir, u.dir, pascal(u.name))}';`).join('\n');
  const inner = e.uses.map((u) => `      <${pascal(u.name)} state={state} />`).join('\n');
  if (e.level === 'layout') {
    return `import './design/${c}.css';
${uses}

export function ${Name}({ state, children }: { state: string; children?: unknown }) {
  return (
    <div data-ds-layout="${c}" className={\`${c} ${c}--\${state}\`}>
      <header className="${c}__head"><span className="${c}__icon" aria-hidden="true" />Header</header>
${inner}
      <main data-ui-slot="content">{children as never}</main>
    </div>
  );
}
`;
  }
  const root = e.level === 'screen' ? `data-ds-screen="${e.dir}"` : `data-ds="${e.id}"`;
  return `import './design/${c}.css';
${uses}${e.level === 'screen' ? `\nimport { Main } from '${relImport(e.dir, 'src/app/layouts/main', 'Main')}';` : ''}

export function ${Name}({ state }: { state: string }) {
  const inner = (
    <div ${root} className={\`${c} ${c}--\${state}\`}>
      <div className="${c}__head"><span className="${c}__icon" aria-hidden="true" />${Name} {state}</div>
      <div className="${c}__body">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="${c}__item">
            <span className="${c}__chip" />
            <span>Item {i + 1} of ${c}</span>
            <span className="${c}__badge" />
          </div>
        ))}
${inner}
      </div>
    </div>
  );
  return ${e.level === 'screen' ? '<Main state={state}>{inner}</Main>' : 'inner'};
}
`;
}

function storiesTsx(e) {
  const Name = pascal(e.name);
  const params = (state) => (e.level === 'base' || e.level === 'block'
    ? `{ ds: '${e.id}', state: '${state}' }`
    : `{ screen: '${e.dir}', state: '${state}' }`);
  const exports = e.states.map((s) => `export const Is${pascal(s)} = { render: () => <${Name} state="${s}" />, parameters: ${params(s)} };`).join('\n');
  const wrapper = e.level === 'layout' ? `${Name}` : Name;
  return `import { ${wrapper} } from './${Name}';

export default { title: '${e.title}' };

${exports}
`;
}

// The template of the Angular-style component that the board reads the composition from (as in the board test fixture).
function componentTs(e) {
  const sel = (u) => (u.level === 'base' || u.level === 'block' ? `ds-${u.name}` : `app-${u.name}`);
  const body = e.uses.map((u) => `<${sel(u)}></${sel(u)}>`);
  if (e.level === 'layout') body.push('<router-outlet></router-outlet>');
  const selector = e.level === 'layout' ? `app-layout-${e.name}` : e.level === 'screen' ? `app-${e.name}` : `ds-${e.name}`;
  return `import { Component } from '@angular/core';\n\n@Component({\n  selector: '${selector}',\n  template: \`\n<div>\n${body.join('\n')}\n</div>\`,\n})\nexport class ${pascal(e.name)}Component {}\n`;
}

function passport(e, layoutName) {
  const states = e.states.map((s) => ({ name: s, sample: `${e.dir}/design/samples/${s}.html` }));
  if (e.level === 'base' || e.level === 'block') {
    const doc = { level: e.level, id: e.id, version: 1, sizes: ['regular'], variants: [], states, events: [], textSlots: [], styles: [`${e.dir}/design/${e.name}.css`] };
    if (e.level === 'block') doc.builtFrom = e.uses.map((u) => u.id);
    return doc;
  }
  if (e.level === 'layout') return { level: 'layout', slots: [{ name: 'header', blocks: [e.uses[0].id] }, { name: 'content', blocks: [] }], states };
  return { level: 'screen', route: `/${e.name}`, layout: layoutName, builtFrom: e.uses.map((u) => u.id), states };
}

// ---- the project
function skeleton(out) {
  fs.mkdirSync(out, { recursive: true });
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(HERE, 'project', f), path.join(out, f));
  put(out, 'tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', strict: false, skipLibCheck: true, noEmit: true }, include: ['src', '.storybook'] }, null, 2) + '\n');
}

function content(out, total, assets) {
  const list = entityList(total);
  const layoutName = 'main';
  for (const e of list) {
    const Name = pascal(e.name);
    put(out, `${e.dir}/design/${e.name}.json`, JSON.stringify(passport(e, layoutName), null, 2) + '\n');
    for (const s of e.states) put(out, `${e.dir}/design/samples/${s}.html`, sampleHtml(e, s));
    put(out, `${e.dir}/design/${e.name}.css`, entityCss(e));
    put(out, `${e.dir}/${e.name}.component.ts`, componentTs(e));
    // A base element and a block declare the element they implement, as a project's components do (the linkage map, and so the verdict of
    // ui-affected.cjs, is made from these comments): a story that imports a component that declares none is a full run (Task #1213).
    put(out, `${e.dir}/${Name}.tsx`, `${e.level === 'base' || e.level === 'block' ? `// implements ${e.id}@1
` : ''}${componentTsx(e)}`);
    put(out, `${e.dir}/${e.name}.stories.tsx`, storiesTsx(e));
  }
  put(out, 'entities.json', JSON.stringify(list.map((e) => ({ path: e.dir, level: e.level, id: e.id, title: e.title, states: e.states })), null, 1) + '\n');

  // The Storybook configuration: the preview is the template of stack/ui-web with its one commented import switched on.
  const template = fs.readFileSync(path.join(REPO, 'stack', 'ui-web', 'templates', 'storybook-preview.ts'), 'utf8');
  const preview = template.replace("// import '../design/style/base.css';", "import '../design/style/base.css';");
  if (preview === template) throw new Error('the base.css import line of storybook-preview.ts is not where the generator expects it');
  put(out, '.storybook/preview.ts', preview);
  put(out, '.storybook/main.ts', `export default {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  // The fonts, images and icons are plain files served next to the preview, as a project's own static assets are.
  staticDirs: [{ from: '../design/style/assets', to: '/assets' }],
};
`);

  // The token CSS, the global stylesheets and the assets.
  const tokens = [];
  const rnd = prng(7);
  for (let i = 0; i < 60; i++) tokens.push(`  --space-${i}: ${(i * 2) + 2}px;\n  --tone-${i}: hsl(${Math.floor(rnd() * 360)} ${30 + (i % 40)}% ${30 + (i % 50)}%);`);
  put(out, 'design/style/tokens.css', `:root {
  --font-sans: 'Inter', system-ui, sans-serif;
  --font-mono: 'Roboto Mono', ui-monospace, monospace;
  --text: #1c1f24;
  --surface: #fbfbfc;
  --border: #d5d9df;
  --accent: #2f6fed;
  --danger: #c0392b;
  --radius: 6px;
  --shadow-1: 0 2px 6px rgba(0, 0, 0, 0.18);
${tokens.join('\n')}
}
`);
  put(out, 'design/style/base.css', `@font-face { font-family: 'Inter'; font-weight: 400; font-display: swap; src: url('/assets/fonts/inter-400.woff2') format('woff2'); }
@font-face { font-family: 'Inter'; font-weight: 600; font-display: swap; src: url('/assets/fonts/inter-600.woff2') format('woff2'); }
@font-face { font-family: 'Roboto Mono'; font-weight: 400; font-display: swap; src: url('/assets/fonts/roboto-mono-400.woff2') format('woff2'); }
@font-face { font-family: 'Roboto Mono'; font-weight: 600; font-display: swap; src: url('/assets/fonts/roboto-mono-600.woff2') format('woff2'); }
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; padding: 16px; font-family: var(--font-sans); color: var(--text); background: #fff; }
`);
  if (assets) {
    const fonts = [['inter', 'inter-latin-400-normal.woff2', 'inter-400.woff2'], ['inter', 'inter-latin-600-normal.woff2', 'inter-600.woff2'],
      ['roboto-mono', 'roboto-mono-latin-400-normal.woff2', 'roboto-mono-400.woff2'], ['roboto-mono', 'roboto-mono-latin-600-normal.woff2', 'roboto-mono-600.woff2']];
    for (const [pkg, from, to] of fonts) {
      const file = path.join(out, 'node_modules', '@fontsource', pkg, 'files', from);
      if (!fs.existsSync(file)) throw new Error(`the font ${file} is missing: run the dependency install in ${out} before the content command, or pass --no-assets`);
      fs.mkdirSync(path.join(out, 'design', 'style', 'assets', 'fonts'), { recursive: true });
      fs.copyFileSync(file, path.join(out, 'design', 'style', 'assets', 'fonts', to));
    }
    for (let i = 0; i < IMAGE_COUNT; i++) {
      const file = path.join(out, 'design', 'style', 'assets', 'images', `tex-${String(i).padStart(2, '0')}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, png(480, 300, 100 + i));
    }
    for (let i = 0; i < ICON_COUNT; i++) put(out, `design/style/assets/icons/ic-${String(i).padStart(2, '0')}.svg`, svgIcon(i));
  }
  return list;
}

function main() {
  const argv = process.argv.slice(2);
  const command = argv[0];
  let out = null;
  let total = 170;
  let assets = true;
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--out') out = path.resolve(argv[++i]);
    else if (argv[i] === '--entities') total = Number(argv[++i]);
    else if (argv[i] === '--no-assets') assets = false;
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  if (out === null || !Number.isInteger(total) || (command !== 'skeleton' && command !== 'content')) {
    process.stderr.write('usage: node generate-fixture.cjs skeleton|content --out <dir> [--entities <n>] [--no-assets]\n');
    process.exit(2);
  }
  if (command === 'skeleton') {
    skeleton(out);
    process.stdout.write(`generate-fixture: skeleton written to ${out}\n`);
  } else {
    const list = content(out, total, assets);
    const stories = list.reduce((n, e) => n + e.states.length, 0);
    process.stdout.write(`generate-fixture: ${list.length} entities, ${stories} stories written to ${out}\n`);
  }
}

if (require.main === module) main();
module.exports = { entityList, png, svgIcon };
