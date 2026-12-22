#!/usr/bin/env node
// ui-web-shot.cjs — renders one HTML file to a PNG for the Designer's own check (fact UI-WEB-21).
//
//   node ui-web-shot.cjs <file.html> --out <dir> [--viewport <WxH>] [--pseudo] [--root <dir>]
//
// Opens the file from file:// at the viewport size (the `viewport` key of `.claude/ui-web.json`, default
// 1280x800, or --viewport), waits for fonts and images, and writes `<dir>/<name>.png` for the full page (the window is grown to the document, never a full-page capture, UI-WEB-28).
// --pseudo switches the pseudo-locale of the page on first (the page includes ui-pseudo-locale.js).
// It writes nothing inside the `design/baselines` folder of any entity (exit 2, the rule of UI-SCB-2): a baseline from a local machine is never
// valid, the CI image produces them (ui-web-screenshots.cjs).
// Exit: 0 written; 1 the browser cannot start (the message names the install command); 2 usage error.

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { UsageError } = require('../../ui/tooling/ui-linkage.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { ConfigError, loadConfig, parseViewport } = require('./ui-web-config.cjs');
const { assertOutOutsideBaselines } = require('../../ui/tooling/ui-screenshots-core.cjs');
const browserLib = require('../../ui/tooling/ui-browser.cjs');

function parseArgs(argv) {
  const o = { root: process.cwd(), file: null, out: null, viewport: null, pseudo: false };
  const value = (i, name) => {
    if (i + 1 >= argv.length) throw new UsageError(`option ${name} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') o.root = path.resolve(value(i++, a));
    else if (a === '--out') o.out = value(i++, a);
    else if (a === '--viewport') o.viewport = parseViewport(value(i++, a), 'option --viewport');
    else if (a === '--pseudo') o.pseudo = true;
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else if (o.file === null) o.file = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (o.file === null) throw new UsageError('missing the HTML file to render');
  if (o.out === null) throw new UsageError('option --out <dir> is required');
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
  o.root = uiRoot.appRootOf(o.root);
  return o;
}

async function run(o) {
  const cfg = loadConfig(o.root);
  // A path that exists from the working directory is taken as written, else it is looked for below the application root.
  const file = uiRoot.argPath(o.root, o.file);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new UsageError(`${JSON.stringify(o.file)} is not a file`);
  const outDir = uiRoot.dirPath(o.root, o.out);
  // The same rule as the screenshot engine (UI-SCB-2): no entity's `design/baselines` folder, whether or not its
  // passport is valid. An old-layout directory under the root is the usage error of the discovery (exit 2).
  assertOutOutsideBaselines(o.root, o.out);
  const target = path.join(outDir, `${path.basename(file, path.extname(file))}.png`);
  const browser = await browserLib.launch();
  try {
    const context = await browserLib.newContext(browser, o.viewport || cfg.viewport);
    const page = await context.newPage();
    await page.goto(pathToFileURL(file).href);
    await browserLib.settle(page);
    if (o.pseudo) {
      const enabled = await page.evaluate(() => {
        if (!window.pseudoLocale) return false;
        window.pseudoLocale.enable();
        return true;
      });
      if (!enabled) throw new UsageError('--pseudo: the page has no pseudo-locale; include ui-pseudo-locale.js in it');
      await browserLib.settle(page);
    }
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(target, await browserLib.shootPage(page));
  } finally {
    await browser.close();
  }
  process.stdout.write(`ui-web-shot: wrote ${target}\n`);
}

async function main() {
  try {
    await run(parseArgs(process.argv.slice(2)));
    process.exitCode = 0;
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`ui-web-shot: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof browserLib.BrowserError) {
      process.stderr.write(`ui-web-shot: ${e.message}\n`);
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();
