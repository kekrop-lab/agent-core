// tests/lib/fake-style-dictionary.mjs — a stand-in for the `style-dictionary` package, installed by
// tests/lib/ui-web-tokens-cases.cjs into a fixture's node_modules (the CI test images have no npm packages).
// It implements only what stack/ui-web/tooling/ui-web-tokens.cjs uses: the constructor with a W3C-format
// config, `StyleDictionary.hooks.transformGroups.css`, and `formatPlatform(name)`, which reads the source
// files, resolves `{a.b}` references, applies the configured name transform and calls the configured format
// with `{dictionary: {allTokens}}`. It throws when the configuration breaks a contract the real package
// holds, so a wrong config fails the test instead of passing silently.

import fs from 'node:fs';

export default class StyleDictionary {
  static hooks = { transformGroups: { css: ['attribute/cti', 'name/kebab', 'color/css'] } };

  constructor(config) {
    if (config.usesDtcg !== true) throw new Error('fake: usesDtcg must be true');
    if (!config.log || config.log.verbosity !== 'silent') throw new Error('fake: the build must be silent');
    this.config = config;
  }

  async formatPlatform(name) {
    const { source, hooks, platforms } = this.config;
    const platform = platforms[name];
    if (platform.transforms.includes('name/kebab')) throw new Error('fake: the kebab name transform was not replaced');
    const all = [];
    const walk = (node, trail) => {
      for (const key of Object.keys(node)) {
        if (key.startsWith('$')) continue;
        const child = node[key];
        if ('$value' in child) all.push({ path: [...trail, key], $value: child.$value, $type: child.$type, original: { $value: child.$value } });
        else walk(child, [...trail, key]);
      }
    };
    for (const file of source) walk(JSON.parse(fs.readFileSync(file, 'utf8')), []);
    const byPath = new Map(all.map((t) => [t.path.join('.'), t]));
    const resolve = (t) => {
      if (typeof t.$value !== 'string') return t.$value;
      return t.$value.replace(/\{([^{}]+)\}/g, (_, ref) => {
        if (!byPath.has(ref)) throw new Error(`Reference Errors: ${ref} could not be found`);
        return resolve(byPath.get(ref));
      });
    };
    for (const t of all) {
      t.$value = resolve(t);
      t.name = hooks.transforms['ui-web/name'].transform(t);
    }
    return platform.files.map((f) => ({ destination: f.destination, output: hooks.formats[f.format]({ dictionary: { allTokens: all }, file: f, platform }) }));
  }
}
