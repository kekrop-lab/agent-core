// tests/lib/ui-preview-decorator.cjs — runs the decorator of a Storybook preview template (stack/ui-web/templates/storybook-preview.ts and
// the Angular copy) against a stand-in for the body of the page, so a test asserts on the attributes the page ends with and not on the
// text of the template. Node core only.
//
//   decoratorOf(text)  returns run(parameters, before): the story `parameters` are given to the decorator on a body that already
//                      carries the attributes `before` ({name: value}); the result is the body's attributes afterwards, sorted by name.
//                      The story function the decorator wraps is called once, and its value is not looked at.

'use strict';

function decoratorOf(text) {
  const start = text.indexOf('export const decorators');
  if (start < 0) throw new Error('the template has no `export const decorators`');
  // The template is TypeScript with a handful of annotations; take them out by their exact text, so a new annotation fails here
  // instead of being run as something else.
  const code = text.slice(start)
    .replace('export const decorators', 'const decorators')
    .replace(/export default \{ decorators \};?\s*$/, '')
    .replace('(story: () => unknown, context: StoryContext)', '(story, context)')
    .replace('(name: string, value: unknown)', '(name, value)');
  if (/\b(?:StoryContext|unknown)\b|:\s*string\b/.test(code)) throw new Error(`the template has a TypeScript annotation this reader does not strip:\n${code}`);
  return (parameters, before) => {
    const attrs = new Map(Object.entries(before || {}));
    const body = { setAttribute: (n, v) => attrs.set(n, v), removeAttribute: (n) => attrs.delete(n) };
    const decorators = new Function('document', `${code}\nreturn decorators;`)({ body });
    let calls = 0;
    for (const d of decorators) d(() => { calls++; return null; }, { parameters });
    if (calls !== decorators.length) throw new Error(`a decorator did not call the story: ${calls} of ${decorators.length}`);
    return Object.fromEntries([...attrs].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  };
}

module.exports = { decoratorOf };
