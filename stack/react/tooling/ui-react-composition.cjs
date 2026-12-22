// ui-react-composition.cjs — the composition adapter of `stack/react` (`compositionAdapter` in its layer.json).
// Not a command: `stack/ui/tooling/ui-composition.cjs` loads it; its header states the contract. Node core only.
//
// Owns the recognition of a React web screen (UI-RCT-10 to UI-RCT-14): the `.tsx` and `.jsx` files of an entity folder,
// read by the shared JSX reader (`readJsx`), the containers, the slot and the import rule. `screens.md#containers` of
// this layer lists the same.

'use strict';

const CONTAINERS = ['div', 'section', 'main', 'nav', 'header', 'footer', 'aside', 'article', 'ul', 'ol', 'li'];
const ROUTERS = ['react-router', 'react-router-dom'];

// {kind: 'nothing' | 'slot' | 'foreign' | 'use' (with the entity path)} for one JSX element. `name` is '' for `<>`;
// `bindings` maps a local name to {source, imported}; `resolveEntity(source, imported)` is the path of the entity the
// import reaches.
function classify(name, bindings, resolveEntity, ownPath) {
  if (name === '' || CONTAINERS.includes(name)) return { kind: 'nothing' };
  if (name === 'React.Fragment') {
    const react = bindings.get('React');
    return react === undefined || react.source === 'react' ? { kind: 'nothing' } : { kind: 'foreign' };
  }
  // A lower-case or hyphenated tag is an HTML, SVG or custom element even where an import carries the same name, and
  // a member or namespaced element is never looked up either.
  if (/^[a-z]/.test(name) || !/^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(name)) return { kind: 'foreign' };
  const b = bindings.get(name);
  if (b === undefined) return { kind: 'foreign' };
  if (b.source === 'react' && b.imported === 'Fragment') return { kind: 'nothing' };
  if (ROUTERS.includes(b.source) && b.imported === 'Outlet') return { kind: 'slot' };
  const owner = resolveEntity(b.source, b.imported);
  if (owner !== null && owner !== ownPath) return { kind: 'use', path: owner };
  return { kind: 'foreign' };
}

function create(shared) {
  return { read: (file, ownPath) => shared.readJsx(file, (name, bindings, entityOf) => classify(name, bindings, entityOf, ownPath)) };
}

module.exports = { extensions: ['.tsx', '.jsx'], containers: CONTAINERS.slice(), classify, create };
