// tests/lib/ui-app-root-fixture.cjs — the application of the app-root fixtures: a small UI project that gives every check of the
// layers ui, ui-web and angular a finding. Shared by tests/lib/ui-app-root-cases.cjs and tests/lib/app-root-e2e.cjs. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');

function passport(level, id, version, dir, name, extra) {
  return {
    level, id, version, ...extra,
    sizes: ['regular'], variants: [],
    states: [{ name: 'default', sample: `${dir}/design/samples/default.html` }],
    events: [{ name: 'change', meaning: 'the user changed it', payload: 'value' }],
    textSlots: [{ name: 'label', purpose: 'the caption' }],
    styles: [`${dir}/design/${name}.css`],
  };
}

// The files of the application, relative to the application root.
function appFiles() {
  const chip = 'src/ui/base/controls/chip';
  const card = 'src/ui/blocks/forms/card';
  return {
    [`${chip}/design/chip.json`]: passport('base', 'DS-CHIP', 2, chip, 'chip', {}),
    // no @scope block: a class-ownership finding
    [`${chip}/design/chip.css`]: '.chip { margin: 0; }\n',
    [`${chip}/design/samples/default.html`]: '<span data-ds="DS-CHIP" class="chip">chip</span>\n',
    [`${chip}/chip.ts`]: '// implements DS-CHIP@2\nexport const chip = 1;\n',
    [`${card}/design/card.json`]: passport('block', 'DS-CARD', 1, card, 'card', { builtFrom: ['DS-CHIP'] }),
    [`${card}/design/card.css`]: '@scope ([data-ds="DS-CARD"], [data-ds^="DS-CARD@"]) to ([data-ds]) { :scope { margin: 0; } }\n',
    [`${card}/design/samples/default.html`]: '<div data-ds="DS-CARD"><span data-ds="DS-CHIP">x</span></div>\n',
    [`${card}/card.component.ts`]: "// implements DS-CARD@1\n@Component({ selector: 'app-card' })\nexport class CardComponent {}\n",
    // an older declaration is a DEBT line, an unknown element a finding
    'src/legacy/old.ts': '// implements DS-CHIP@1\nexport const old = 1;\n',
    'src/ghost.ts': '// implements DS-GHOST@1\nexport const ghost = 1;\n',
    // code with no design/ subfolder: a structure finding
    'src/ui/base/controls/orphan/orphan.ts': 'export const orphan = 1;\n',
    'src/use.ts': "t('a');\n",
    'locales/en.json': { a: 'x', b: 'y' },
    'locales/de.json': { a: 'x' },
    // a stale tag and an untagged element: estimate findings
    'mockups/m1/index.html': '<div data-ds="DS-CHIP@9">x</div><button>y</button>\n',
    // the style layer: a stylesheet whose icon has no inline copy yet is an icons finding
    'design/style/base.css': '.icon { mask-image: url("icons/x.svg"); }\n',
    'design/style/icons/x.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path d="M0 0h4v4H0z"/></svg>\n',
    'design/tokens/color.json': { color: { fg: { $value: '#000000', $type: 'color' } } },
    'routes.txt': '/home\n',
    'elements.txt': 'DS-CHIP\n',
    'no-elements.txt': '',
    // stand-ins for the packages a core image does not have: the token build and a browser
    'node_modules/style-dictionary/package.json': '{"name":"style-dictionary","version":"0.0.0","type":"module","exports":"./index.mjs"}',
    'node_modules/style-dictionary/index.mjs': fs.readFileSync(path.join(__dirname, 'fake-style-dictionary.mjs'), 'utf8'),
    'node_modules/playwright/package.json': '{"name":"playwright","version":"0.0.0","main":"index.js"}',
    'node_modules/playwright/index.js': fs.readFileSync(path.join(__dirname, 'fake-playwright.cjs'), 'utf8'),
  };
}

module.exports = { appFiles };
