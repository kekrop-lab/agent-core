// tests/lib/combination-world.cjs — the fixture project of the cases of the combination stories (tests/lib/ui-web-combination-cases.cjs and
// tests/lib/ui-web-combination-browser-cases.cjs): a toggle with the states `default` (the base state), `secondary` (a class on the root),
// `pressed` and `loud` (each a title on the label, so the last two conflict), an element with no base state, and a component with a story
// file for each. Elements and states are neutral. Node core only.

'use strict';

const { put } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const TOG = 'src/ui/base/controls/tog';
const NB = 'src/ui/base/controls/nb';
const STORY_FILE = 'src/tog/tog.stories.tsx';
const COMPONENT = 'src/tog/tog.tsx';

// A sample page whose root is `<rootTag data-ds=id class=rootClass>` holding a label with `labelAttrs`.
const page = (id, rootClass, labelAttrs, rootTag) => `<!doctype html>\n<html><head><title>t</title><link rel="stylesheet" href="../tog.css"></head><body>\n<p>outside</p>\n<${rootTag || 'div'} data-ds="${id}" class="${rootClass}"><span class="tog-label"${labelAttrs}>Go</span></${rootTag || 'div'}>\n</body></html>\n`;
const SAMPLES = (version) => ({
  default: page(`DS-TOG@${version}`, 'tog', ''),
  secondary: page(`DS-TOG@${version}`, 'tog tog-secondary', ''),
  pressed: page(`DS-TOG@${version}`, 'tog', ' title="p"'),
  loud: page(`DS-TOG@${version}`, 'tog', ' title="l"'),
});

// options: version (of the element), declared (the version the component declares), samples (state -> page text), css (the stylesheet of the toggle).
function world(options) {
  const o = options || {};
  const version = o.version || 1;
  const root = fx.project({ layer: false });
  put(root, '.claude/ui-web.json', { viewport: '640x480', channelTolerance: 0, pixelTolerance: 0 });
  const samples = Object.assign(SAMPLES(version), o.samples || {});
  const names = ['default', 'secondary', 'pressed', 'loud'];
  put(root, `${TOG}/design/tog.json`, {
    level: 'base', id: 'DS-TOG', version, sizes: [], variants: [], events: [], textSlots: [], styles: [`${TOG}/design/tog.css`],
    states: names.map((name) => ({ name, sample: `${TOG}/design/samples/${name}.html` })),
  });
  put(root, `${TOG}/design/tog.css`, o.css === undefined ? '.tog { }\n' : o.css);
  for (const name of names) put(root, `${TOG}/design/samples/${name}.html`, samples[name]);
  // An element with no state named `default` and no `base`: it has no base state to compose against (UI-WEB-224).
  put(root, `${NB}/design/nb.json`, {
    level: 'base', id: 'DS-NB', version: 1, sizes: [], variants: [], events: [], textSlots: [], styles: [`${NB}/design/nb.css`],
    states: ['a', 'b'].map((name) => ({ name, sample: `${NB}/design/samples/${name}.html` })),
  });
  put(root, `${NB}/design/nb.css`, '.nb { }\n');
  for (const name of ['a', 'b']) put(root, `${NB}/design/samples/${name}.html`, `<!doctype html>\n<div data-ds="DS-NB@1" class="nb nb-${name}">x</div>\n`);
  put(root, COMPONENT, `// implements DS-TOG@${o.declared || version}\nexport const Tog = 1;\n`);
  put(root, STORY_FILE, 'export default {};\n');
  put(root, 'src/nb/nb.tsx', '// implements DS-NB@1\nexport const Nb = 1;\n');
  put(root, 'src/nb/nb.stories.tsx', 'export default {};\n');
  return root;
}

module.exports = { TOG, NB, STORY_FILE, COMPONENT, page, SAMPLES, world };
