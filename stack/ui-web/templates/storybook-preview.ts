// storybook-preview.ts — the preview configuration of the coder palette (facts UI-WEB-16..18).
//
// Copy this file to `.storybook/preview.ts` (its imports are written for that place; if your `style`
// directory is not `design/style`, change the two paths). Do not add CSS anywhere else: a story must
// look as the Designer's samples do, so nothing but the token CSS, the global stylesheets and the element
// stylesheets that the components link styles it.
//
// 1. The token CSS comes first, then the global stylesheets only (the reset, the fonts, the base: the
//    globalBase list), in the order the Designer's samples load them (add one import per file below).
//    Never an element stylesheet: the components link their own.
import '../design/style/tokens.css';
// import '../design/style/base.css';

// 2. The pseudo-locale of the mockups, from the layer's own copy and not from a copy of yours. A story is
//    viewed in it through the button the script adds; it is off after load, which is how the screenshot
//    jobs see every story.
import '../.claude/stack/ui/tooling/ui-pseudo-locale.js';

// 3. The screenshot determinism rules (no animation, no transition), from the layer's own copy and not from a copy of
//    yours. The script applies them before the first story renders and only when a browser automation drives the page
//    (navigator.webdriver), which is how the screenshot jobs see every story; a person browsing keeps the animations.
//    It is the one thing besides the token CSS and the stylesheets above that touches how a story looks, and it does so
//    only under automation.
import '../.claude/stack/ui/tooling/ui-determinism.js';

// 4. A story that stands for one state of an element names both in its parameters:
//      export const Disabled = { parameters: { ds: 'DS-FIELD-TEXT', state: 'disabled' } };
//    The decorator copies the two values to the page, where the screenshot job reads them.
type StoryContext = { parameters: Record<string, unknown> };

export const decorators = [
  (story: () => unknown, context: StoryContext) => {
    const { ds, state } = context.parameters;
    const body = document.body;
    if (typeof ds === 'string' && typeof state === 'string') {
      body.setAttribute('data-ui-web-ds', ds);
      body.setAttribute('data-ui-web-state', state);
    } else {
      body.removeAttribute('data-ui-web-ds');
      body.removeAttribute('data-ui-web-state');
    }
    return story();
  },
];

export default { decorators };
