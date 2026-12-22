// storybook-preview.ts — the Angular preview configuration of the coder palette (facts UI-ANG-39, UI-WEB-17, UI-WEB-18, UI-WEB-123).
//
// Copy this file to `.storybook/preview.ts` instead of the one of stack/ui-web. It has no CSS import: the
// Angular builder bundles the `styles` option of the `build-storybook` target and does not apply a CSS import
// written here, so the token CSS and the global stylesheets are loaded by `styles` in angular.json
// (templates/storybook-target.json) and by nothing else.

// With a non-root `appRoot` the copy lies in the application root, and each import of `.claude/` below takes one more `../` per
// folder level (`../../.claude/` for `app`).
//
// 1. The pseudo-locale of the mockups, from the layer's own copy and not from a copy of yours. A story is
//    viewed in it through the button the script adds; it is off after load, which is how the screenshot
//    jobs see every story.
import '../.claude/stack/ui/tooling/ui-pseudo-locale.js';

// 2. The screenshot determinism rules (no animation, no transition), from the layer's own copy and not from a copy of
//    yours. The script applies them before the first story renders and only when a browser automation drives the page
//    (navigator.webdriver), which is how the screenshot jobs see every story; a person browsing keeps the animations.
import '../.claude/stack/ui/tooling/ui-determinism.js';

// The height reporter of the UI board, from the layer's own copy: in a story page that the board shows in a frame it posts the
// page height to the board, which sizes the frame from it. It styles nothing and does nothing in a page that is not framed.
import '../.claude/stack/ui/tooling/ui-board-reporter.js';

// 3. A story that stands for one state of an element names both in its parameters:
//      export const Disabled = { parameters: { ds: 'DS-FIELD-TEXT', state: 'disabled' } };
//    A story that stands for one state of a screen or of a layout, which has no element ID, names its entity path as
//    `screen` instead of `ds`; the UI board renders that state from the story:
//      export const Empty = { parameters: { screen: 'src/features/profile/screens/home', state: 'empty' } };
//    The decorator copies `ds`, `screen` and `state` to the body of the page (data-ui-web-ds, data-ui-web-screen,
//    data-ui-web-state): the screenshot and accessibility jobs read the element state, the UI board reads both kinds.
//    `state` is copied only together with `ds` or `screen`; a story with `screen` and no `ds` is no element story, so
//    those jobs never see it and compare it with no baseline.
//    A story that stands for a set of states of one element, a combination, lists their names in an array; the order
//    does not matter and the screenshot job compares it with the baseline `design/baselines/<names in palette order, joined by comma>.png`:
//      export const SecondaryPressed = { parameters: { ds: 'DS-FIELD-TEXT', state: ['secondary', 'pressed'] } };
//    The decorator copies the names joined by `,`; an array is read only in a story with `ds`.
type StoryContext = { parameters: Record<string, unknown> };

export const decorators = [
  (story: () => unknown, context: StoryContext) => {
    const { ds, screen, state } = context.parameters;
    const body = document.body;
    const set = (name: string, value: unknown) => {
      if (typeof value === 'string') body.setAttribute(name, value);
      else body.removeAttribute(name);
    };
    set('data-ui-web-ds', ds);
    set('data-ui-web-screen', screen);
    // A state means something only with the element or the screen it belongs to.
    // An array of state names (a combination story, with `ds`) is copied as its names joined by `,` in the order written; the readers
    // split and normalise it. An empty array, an array with a name that is no string, and an array with no `ds` are no state.
    const combination = typeof ds === 'string' && Array.isArray(state) && state.length > 0 && state.every((name) => typeof name === 'string');
    set('data-ui-web-state', typeof ds === 'string' || typeof screen === 'string' ? (combination ? state.join(',') : state) : undefined);
    return story();
  },
];

export default { decorators };
