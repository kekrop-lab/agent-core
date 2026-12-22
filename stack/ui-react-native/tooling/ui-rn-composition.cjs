// ui-rn-composition.cjs — the composition adapter of `stack/ui-react-native` (`compositionAdapter` in its layer.json).
// Not a command: `stack/ui/tooling/ui-composition.cjs` loads it; its header states the contract. Node core only.
//
// Owns the React Native recognition (UI-SCK-5, UI-SCK-18, UI-SCK-41): the `.tsx` and `.jsx` files of an entity folder,
// read by the shared JSX reader (`readJsx`), the containers and the import rule. A change of the platform lint's rule is a change here.

'use strict';

const RN_CONTAINERS = ['View', 'ScrollView', 'SafeAreaView', 'KeyboardAvoidingView', 'FlatList', 'SectionList'];
// SafeAreaView is also the export of the safe-area package, which most projects use instead of the react-native one.
const RN_CONTAINER_SOURCES = ['react-native', 'react-native-safe-area-context'];

// 'nothing' | 'use' (with the entity path) | 'foreign' for one JSX element. `name` is '' for `<>`; `bindings` maps a
// local name to {source, imported}; `resolveEntity(source, imported)` is the path of the entity the import reaches.
function classifyRnElement(name, bindings, resolveEntity, ownPath) {
  if (name === '') return { kind: 'nothing' };
  const simple = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(name);
  if (name === 'React.Fragment') {
    const react = bindings.get('React');
    return react === undefined || react.source === 'react' ? { kind: 'nothing' } : { kind: 'foreign' };
  }
  if (!simple) return { kind: 'foreign' }; // a member element (Animated.View), a namespaced one
  const b = bindings.get(name);
  if (b === undefined) return { kind: 'foreign' };
  if (b.source === 'react' && b.imported === 'Fragment') return { kind: 'nothing' };
  if (RN_CONTAINER_SOURCES.includes(b.source) && RN_CONTAINERS.includes(b.imported)) return { kind: 'nothing' };
  const owner = resolveEntity(b.source, b.imported);
  if (owner !== null && owner !== ownPath) return { kind: 'use', path: owner };
  return { kind: 'foreign' };
}

function create(shared) {
  return { read: (file, ownPath) => shared.readJsx(file, (name, bindings, entityOf) => classifyRnElement(name, bindings, entityOf, ownPath)) };
}

module.exports = { extensions: ['.tsx', '.jsx'], containers: RN_CONTAINERS.slice(), create };
