// ui-angular-shot-key.cjs — what `stack/angular` knows about the Storybook build of an Angular workspace for the key of a kept
// screenshot (facts UI-WEB-634, UI-WEB-637). Not a command: ui-web-shot-key.cjs of stack/ui-web finds it by its name and loads it;
// node core only.
//
// Owns: the framework it answers for, its build command, and the reading of angular.json: what the Storybook build takes from it goes
// into every key, a replacement file counts where the replaced one is reached, the entry of the application build is no file of the
// Storybook build, and a builder or an option that is not on the lists below puts the whole source tree into every key.
//
// API: {framework, buildCommand: RegExp, read(project)} with `project` as the keyer gives it: {readJson(rel), inApp(path), has(rel),
// isPackage(name), widen(why), addFile(rel), named(value, from), addStatic(from, to, why), includePath(rel), replace(from, to)}.

'use strict';

const path = require('path');

// Options whose strings name no file the Storybook build takes: the entry of the application build (UI-WEB-637), what a build writes, the
// folders and targets read by their meaning below, and the files read as such.
const NOT_NAMED = new Set(['browser', 'main', 'server', 'index', 'ssr', 'prerender', 'appShell', 'outputPath', 'outputDir', 'configDir', 'browserTarget',
  'tsConfig', 'assets', 'fileReplacements', 'root', 'sourceRoot', 'baseHref', 'deployUrl', 'webWorkerTsConfig']);

const BUILDERS = new Set(['@angular/build:application', '@angular-devkit/build-angular:application', '@angular-devkit/build-angular:browser',
  '@angular-devkit/build-angular:browser-esbuild', '@storybook/angular:build-storybook', '@storybook/angular:start-storybook']);
// Options of a build or Storybook target that add no file to a story beyond the ones read below.
const OPTIONS = new Set(['configDir', 'browserTarget', 'tsConfig', 'compodoc', 'compodocArgs', 'styles', 'scripts', 'assets', 'polyfills',
  'stylePreprocessorOptions', 'fileReplacements', 'outputDir', 'port', 'host', 'quiet', 'ci', 'statsJson', 'browser', 'main', 'index', 'outputPath',
  'budgets', 'outputHashing', 'optimization', 'extractLicenses', 'sourceMap', 'namedChunks', 'allowedCommonJsDependencies', 'serviceWorker',
  'ngswConfigPath', 'define', 'inlineStyleLanguage', 'aot', 'vendorChunk', 'buildOptimizer', 'deleteOutputPath', 'progress', 'crossOrigin',
  'subresourceIntegrity', 'localize', 'i18nMissingTranslation', 'prerender', 'ssr', 'server', 'outputMode', 'appShell', 'webWorkerTsConfig',
  'preserveSymlinks', 'baseHref', 'deployUrl', 'watch', 'open', 'ssl', 'proxyConfig', 'enableProdMode', 'docs', 'loglevel', 'webpackStatsJson']);

function read(project) {
  const rel = project.inApp('angular.json');
  const json = project.readJson(rel);
  if (!json || typeof json.projects !== 'object') return project.widen(`${rel} cannot be read`);
  const targetsOf = (p) => (json.projects[p] && (json.projects[p].architect || json.projects[p].targets)) || {};
  const names = Object.keys(json.projects).filter((p) => targetsOf(p)['build-storybook']);
  if (names.length === 0) return project.widen(`${rel}: no project has the target build-storybook`);
  const asset = (a) => {
    if (typeof a === 'string') {
      const file = project.inApp(a);
      return project.has(file) ? project.addFile(file) : project.addStatic(file, path.posix.basename(a), rel);
    }
    if (a && typeof a.input === 'string') return project.addStatic(project.inApp(a.input), a.output, rel);
    return project.widen(`${rel}: an entry of "assets" is not read`);
  };
  const options = (o, what) => {
    if (!o) return;
    for (const key of Object.keys(o)) if (!OPTIONS.has(key)) project.widen(`${rel}: the option ${JSON.stringify(key)} of ${what} is not known to add nothing`);
    for (const key of ['styles', 'scripts', 'polyfills']) {
      for (const e of [].concat(o[key] || [])) {
        const file = typeof e === 'string' ? e : e && e.input;
        if (typeof file !== 'string') project.widen(`${rel}: an entry of ${JSON.stringify(key)} is not read`);
        else if (project.has(project.inApp(file))) project.addFile(project.inApp(file));
        else if (!file.startsWith('@') && !project.isPackage(file.split('/')[0]) && !file.split('/').includes('node_modules')) project.widen(`${rel}: ${file} of ${JSON.stringify(key)} is no file of the source tree`);
      }
    }
    // Any other string of an option that names a file is in every key.
    project.named(Object.entries(o).filter(([key]) => !NOT_NAMED.has(key)).map(([, v]) => v), rel);
    for (const a of o.assets || []) asset(a);
    for (const d of (o.stylePreprocessorOptions && o.stylePreprocessorOptions.includePaths) || []) project.includePath(project.inApp(d));
    for (const r of o.fileReplacements || []) {
      const from = r.replace || r.src;
      const to = r.with || r.replaceWith;
      if (typeof from !== 'string' || typeof to !== 'string' || !project.has(project.inApp(to))) project.widen(`${rel}: an entry of "fileReplacements" names no file of the source tree`);
      else project.replace(project.inApp(from), project.inApp(to));
    }
  };
  for (const name of names) {
    const targets = targetsOf(name);
    const storybook = targets['build-storybook'];
    const used = [storybook];
    const browser = storybook.options && storybook.options.browserTarget;
    if (typeof browser === 'string') {
      const [p, t] = browser.split(':');
      if (targetsOf(p)[t]) used.push(targetsOf(p)[t]);
      else project.widen(`${rel}: the browserTarget ${browser} is not there`);
    }
    for (const target of used) {
      if (!BUILDERS.has(target.builder)) project.widen(`${rel}: the builder ${JSON.stringify(target.builder)} is not known`);
      options(target.options, target.builder);
      for (const [configuration, o] of Object.entries(target.configurations || {})) options(o, `the configuration ${configuration}`);
    }
  }
  return undefined;
}

module.exports = { framework: '@storybook/angular', buildCommand: /^(?:(?:npx|pnpm(?: exec)?|yarn(?: run)?) )?ng run [\w@/-]+:build-storybook$/, read };
