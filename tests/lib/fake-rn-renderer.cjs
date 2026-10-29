// tests/lib/fake-rn-renderer.cjs — the browser-free renderer for ui-rn-screenshots.cjs (the shape is documented in
// stack/ui-react-native/tooling/ui-rn-renderer.cjs). It is the fake of tests/lib/fake-renderer.cjs with the element
// found by the `testID` of a `*.sample.tsx` instead of the `data-ds` of an HTML file:
//   <View testID="DS-BTN@1" data-fake="255,0,0" />
// A story is `<storybook dir>/<story id>.story.json` as there. Used through `--renderer`, and by
// tests/lib/ui-rn-ci-cases.cjs, whose fixture's copy of the default renderer module re-exports this one (the CI
// jobs never pass the flag).

'use strict';

module.exports = { create: require('./fake-renderer.cjs').build('testID') };
