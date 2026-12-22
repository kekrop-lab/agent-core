// storybook-preview.ts — the preview configuration of the coder palette (facts UI-RN-15, UI-RN-17).
//
// Copy this file to `.storybook/preview.ts` (its import is written for that place). Add nothing that styles a
// story: a story must look as the Designer's samples do, and that is the job of the style objects the components
// import (`*.styles.ts`), not of the preview.
//
// With a non-root `appRoot` the copy lies in the application root, and each import of `.claude/` below takes one more `../` per
// folder level (`../../.claude/` for `app`).
//
// 1. The pseudo-locale of the mockups, from the layer's own copy and not from a copy of yours. A story is viewed
//    in it through the button the script adds; it is off after load, which is how the screenshot jobs see every
//    story.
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
//    The decorator copies the two values to the page, where the screenshot job reads them.
type StoryContext = { parameters: Record<string, unknown> };

export const decorators = [
  (story: () => unknown, context: StoryContext) => {
    const { ds, state } = context.parameters;
    const body = document.body;
    if (typeof ds === 'string' && typeof state === 'string') {
      body.setAttribute('data-ui-rn-ds', ds);
      body.setAttribute('data-ui-rn-state', state);
    } else {
      body.removeAttribute('data-ui-rn-ds');
      body.removeAttribute('data-ui-rn-state');
    }
    return story();
  },
];

export default { decorators };
