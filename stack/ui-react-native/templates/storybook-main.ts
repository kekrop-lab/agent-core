// storybook-main.ts — the main configuration of the coder palette (facts UI-RN-15, UI-RN-17, UI-RN-19).
//
// Copy this file to `.storybook/main.ts` and add the `framework` of your project. It is written without type
// annotations on purpose, so that it is plain JavaScript with a `.ts` name and a test can run it.
//
// 1. react-native-web: a React Native component imports `react-native`, which a browser cannot run. Whatever
//    builder the framework uses, `react-native` resolves to `react-native-web`, so a story renders in the DOM
//    and the screenshot jobs can capture it. Only the hook of your builder is called; both are listed.
// 2. The stories: the components' `<stem>.stories.tsx` files, and the file `.ui-rn-samples/samples.stories.tsx`
//    that the screenshot jobs generate (ui-rn-samples.cjs) so that the Designer's `*.sample.tsx` files render
//    too. Change the first glob if your components do not live under `src`. The directory `.ui-rn-samples` is
//    generated: list it in your .gitignore.

const toArray = (alias) => (Array.isArray(alias) ? alias : Object.entries(alias || {}).map(([find, replacement]) => ({ find, replacement })));

export default {
  stories: ['../src/**/*.stories.@(ts|tsx)', '../.ui-rn-samples/*.stories.tsx'],

  // Vite-based frameworks.
  viteFinal: async (config) => ({
    ...config,
    resolve: {
      ...config.resolve,
      alias: [...toArray(config.resolve && config.resolve.alias), { find: /^react-native$/, replacement: 'react-native-web' }],
    },
  }),

  // webpack-based frameworks.
  webpackFinal: async (config) => ({
    ...config,
    resolve: {
      ...config.resolve,
      alias: { ...((config.resolve && config.resolve.alias) || {}), 'react-native$': 'react-native-web' },
    },
  }),
};
