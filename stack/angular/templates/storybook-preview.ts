// storybook-preview.ts — the Angular preview configuration of the coder palette (facts UI-ANG-39, UI-WEB-17, UI-WEB-18).
//
// Copy this file to `.storybook/preview.ts` instead of the one of stack/ui-web. It has no CSS import: the
// Angular builder bundles the `styles` option of the `build-storybook` target and does not apply a CSS import
// written here, so the token CSS and the global stylesheets are loaded by `styles` in angular.json
// (templates/storybook-target.json) and by nothing else.

// 1. The pseudo-locale of the mockups, from the layer's own copy and not from a copy of yours. A story is
//    viewed in it through the button the script adds; it is off after load, which is how the screenshot
//    jobs see every story.
import '../.claude/stack/ui/tooling/ui-pseudo-locale.js';

// 2. The screenshot determinism rules (no animation, no transition), from the layer's own copy and not from a copy of
//    yours. The script applies them before the first story renders and only when a browser automation drives the page
//    (navigator.webdriver), which is how the screenshot jobs see every story; a person browsing keeps the animations.
import '../.claude/stack/ui/tooling/ui-determinism.js';

// 3. A story that stands for one state of an element names both in its parameters:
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
