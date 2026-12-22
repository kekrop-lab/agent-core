// storybook-main.ts — the Storybook main configuration of a React web frontend built with Vite (facts UI-RCT-60, UI-RCT-62).
//
// Copy this file to `.storybook/main.ts` of the application root. It is written without type annotations on purpose, so that it
// is plain JavaScript with a `.ts` name and a test can run it.
//
// The stories lie beside their component, `<stem>.stories.tsx` under `src/`. The framework reads your `vite.config.*`, so the
// aliases and plugins of the application apply to the stories. No build script belongs to the layer: the screenshot jobs run
// `npx storybook build -o storybook-static`. The preview is the template of stack/ui-web (its README, step 3).

export default {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  framework: '@storybook/react-vite',
};
