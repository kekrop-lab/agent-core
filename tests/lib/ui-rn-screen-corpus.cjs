// tests/lib/ui-rn-screen-corpus.cjs — the screen components and screen stylesheets the screen cases judge (facts
// UI-RN-56..59): each item is a source, the file it stands for (relative to the repository root) and the findings the
// rule must report as [line, text the message contains]. Shared by the cases (tests/lib/ui-rn-screen-cases.cjs) and the
// generator of the syntax-tree fixture (tests/lib/ui-rn-screen-asts.gen.cjs). `markup` items are read as .tsx. Node
// core only.

'use strict';

const SCREEN = 'src/screens/Home.tsx';
const RN = "import { SafeAreaView, ScrollView, View, Text, Pressable, TouchableOpacity, Button, Image, TextInput, FlatList, SectionList, KeyboardAvoidingView } from 'react-native';\n";
const PALETTE = "import { PageTitle } from '../components/PageTitle';\n";
// The imports take lines 1 and 2; the markup starts on line 3.
const screen = (body, extra) => `${RN}${PALETTE}${extra || ''}export const Home = () => (\n${body}\n);\n`;
const L = (n) => n + 3; // a line of the body, 1-based, as the file numbers it (the `export const` line is 3)
const mk = (name, body, findings, extra) => ({ name, file: SCREEN, source: screen(body, extra), findings: findings.map(([line, text]) => [extra ? line + extra.split('\n').length - 1 : line, text]) });

const MARKUP = [
  // The oracle fixture: containers and a palette component, text through the palette component's input.
  mk('containers and a palette component', "  <SafeAreaView>\n    <ScrollView>\n      <PageTitle text={t('home.title')} />\n    </ScrollView>\n  </SafeAreaView>", []),
  mk('all six containers, the fragment and accessibilityRole', "  <>\n    <View accessibilityRole=\"header\">\n      <ScrollView><FlatList /><SectionList /></ScrollView>\n      <KeyboardAvoidingView><SafeAreaView /></KeyboardAvoidingView>\n    </View>\n  </>", []),
  mk('React.Fragment and a named Fragment', "  <React.Fragment>\n    <View />\n  </React.Fragment>", [], "import React, { Fragment } from 'react';\n"),
  mk('a text input of a palette component is an input of it', "  <View>\n    <PageTitle label=\"Name\" title=\"x\" placeholder=\"y\" accessibilityLabel=\"z\" />\n  </View>", []),
  mk('another screen', "  <View>\n    <Header />\n  </View>", [], "import { Header } from './Header';\n"),
  mk('the safe-area package container', "  <Safe />", [], "import { SafeAreaView as Safe } from 'react-native-safe-area-context';\n"),
  mk('an expression child is not a literal', "  <View>\n    {items.map((i) => <PageTitle key={i} text={i} />)}\n    {t('home.title')}\n  </View>", []),

  mk('a whitespace string literal child is a finding too', "  <View>\n    {' '}\n  </View>", [[L(2), '" "']]),
  mk('whitespace-only text between elements is allowed', "  <View> <PageTitle /> </View>", []),
  mk('Text with its text', "  <View>\n    <Text>Hi</Text>\n  </View>", [[L(2), '<Text>']]),
  mk('TextInput', "  <View>\n    <TextInput />\n  </View>", [[L(2), '<TextInput>']]),
  mk('Pressable', "  <View>\n    <Pressable />\n  </View>", [[L(2), '<Pressable>']]),
  mk('TouchableOpacity', "  <View>\n    <TouchableOpacity />\n  </View>", [[L(2), '<TouchableOpacity>']]),
  mk('Button', "  <View>\n    <Button title=\"x\" />\n  </View>", [[L(2), '<Button>']]),
  mk('Image', "  <View>\n    <Image source={s} />\n  </View>", [[L(2), '<Image>']]),
  mk('a react-native member element', "  <View>\n    <Animated.View />\n  </View>", [[L(2), '<Animated.View>']], "import { Animated } from 'react-native';\n"),
  mk('a member of a react-native namespace', "  <RN.Text />", [[L(1), '<RN.Text>']], "import * as RN from 'react-native';\n"),
  mk('a container name imported from another package', "  <V2 />", [[L(1), '<V2>']], "import { View as V2 } from 'some-lib';\n"),
  mk('a component that does not resolve', "  <View>\n    <Missing />\n  </View>", [[L(2), '<Missing>']], "import { Missing } from './missing';\n"),
  mk('a component that is not imported', "  <View>\n    <Local />\n  </View>", [[L(2), '<Local>']]),
  mk('a component of a package', "  <View>\n    <Icon />\n  </View>", [[L(2), '<Icon>']], "import { Icon } from 'icon-lib';\n"),
  mk('a component outside the component and screen directories', "  <View>\n    <Widget />\n  </View>", [[L(2), '<Widget>']], "import { Widget } from '../../lib/Widget';\n"),
  mk('a bare text node', "  <View>\n    Hi\n  </View>", [[L(2), '"Hi"']]),
  mk('a text node beside an element', "  <View>\n    <PageTitle />\n    Hello there\n  </View>", [[L(3), '"Hello there"']]),
  mk('a string literal child', "  <View>\n    {'Hi'}\n  </View>", [[L(2), '"Hi"']]),
  mk('a template literal child', "  <View>\n    {`Hi ${name}`}\n  </View>", [[L(2), 'template literal']]),
  mk('a text node in a fragment', "  <>\n    Hi\n  </>", [[L(2), '"Hi"']]),
  mk('text under a palette component', "  <PageTitle>Hi</PageTitle>", [[L(1), '"Hi"']]),
  mk('accessibilityLabel on a container', "  <View accessibilityLabel=\"x\">\n    <PageTitle />\n  </View>", [[L(1), 'accessibilityLabel']]),
  mk('every text prop on a container', "  <ScrollView\n    accessibilityHint=\"a\"\n    placeholder=\"b\"\n    title=\"c\"\n    label=\"d\"\n  />", [[L(2), 'accessibilityHint'], [L(3), 'placeholder'], [L(4), 'title'], [L(5), 'label']]),
  mk('several findings are reported in order', "  <View accessibilityLabel=\"x\">\n    Hi\n    <Pressable />\n  </View>", [[L(1), 'accessibilityLabel'], [L(2), '"Hi"'], [L(3), '<Pressable>']]),
];

// Judged with the real import resolver over a project that has a tsconfig (UI-RN-61): `paths` and `baseUrl` of
// tests/lib/ui-rn-screen-cases.cjs, files src/components/{PageTitle,Card}.tsx and lib/Widget.tsx.
const ALIASED = [
  mk('a palette component through a paths alias', "  <Card />", [], "import { Card } from '@ui/Card';\n"),
  mk('a palette component through baseUrl', "  <Card />", [], "import { Card } from 'components/Card';\n"),
  mk('a relative import of a palette component that exists', "  <PageTitle />", []),
  mk('an alias that resolves outside the component and screen directories', "  <Widget />", [[L(1), '<Widget>']], "import { Widget } from '@lib/Widget';\n"),
  mk('an alias that resolves to nothing', "  <Nope />", [[L(1), '<Nope>']], "import { Nope } from '@nope/Nope';\n"),
];

const STYLE_FILE ='design/style/screens/home.styles.ts';
const IMP = "import { space2, space3 } from '../tokens';\n";
const sty = (name, body, findings, file) => ({ name, file: file || STYLE_FILE, source: `${IMP}${body}`, findings, style: true });

const STYLES = [
  sty('layout properties and tokens', "export const root = { gap: space2, flexDirection: 'row' };\n", []),
  sty('every allowed key', "export const root = {\n  display: 'flex', flex: 1, flexBasis: 0, flexDirection: 'column', flexGrow: 1, flexShrink: 0, flexWrap: 'wrap',\n  justifyContent: 'center', alignItems: 'center', alignSelf: 'stretch', alignContent: 'center', gap: space2, rowGap: space2, columnGap: space2,\n  padding: space2, paddingTop: space2, paddingHorizontal: space2, margin: 0, marginBottom: space3, marginStart: space2,\n  width: '100%', height: 10 * space2, minWidth: 0, maxWidth: '100%', minHeight: 0, maxHeight: '100%', aspectRatio: 1, overflow: 'hidden', direction: 'rtl',\n};\n", []),
  sty('display none', "export const root = { display: 'none' };\n", []),
  sty('named style objects', "export const styles = {\n  header: { padding: space2 },\n  body: { gap: space3, flex: 1 },\n};\n", []),
  sty('an exported default object', "export default { gap: space2 };\n", []),
  sty('as const', "export const root = { gap: space2 } as const;\n", []),
  sty('a background colour', "export const root = { backgroundColor: space2 };\n", [[2, 'backgroundColor']]),
  sty('zIndex', "export const root = { zIndex: 1 };\n", [[2, 'zIndex']]),
  sty('position absolute', "export const root = { position: 'absolute' };\n", [[2, 'position']]),
  sty('position relative is a position too', "export const root = { position: 'relative' };\n", [[2, 'position']]),
  sty('colour, border, shadow, font, opacity, transform', "export const root = {\n  color: space2,\n  borderWidth: space2,\n  borderRadius: space2,\n  shadowOpacity: 1,\n  fontSize: space2,\n  opacity: 1,\n  transform: [],\n  elevation: 2,\n};\n", [[3, 'color'], [4, 'borderWidth'], [5, 'borderRadius'], [6, 'shadowOpacity'], [7, 'fontSize'], [8, 'opacity'], [9, 'transform'], [10, 'elevation']]),
  sty('textShadowOffset is a property too', "export const root = { textShadowOffset: { width: 0, height: 1 } };\n", [[2, 'textShadowOffset']]),
  sty('a key with an object value that is a property', "export const root = { shadowOffset: { width: 0, height: 1 } };\n", [[2, 'shadowOffset']]),
  sty('a bad key inside a named style object', "export const styles = {\n  header: {\n    padding: space2,\n    borderBottomWidth: 1,\n  },\n};\n", [[5, 'borderBottomWidth']]),
  // Every object literal is judged wherever it stands (UI-RN-59, UI-RN-63): no wrapper hides a key.
  sty('a clean Object.freeze', "export const styles = Object.freeze({ root: { gap: space2 } });\n", []),
  sty('a bad key inside Object.freeze', "export const styles = Object.freeze({\n  root: { zIndex: 1, gap: space2 },\n});\n", [[3, 'zIndex']]),
  sty('a bad key inside an exported default Object.freeze', "export default Object.freeze({ backgroundColor: space2 });\n", [[2, 'backgroundColor']]),
  sty('a group wrapped in Object.freeze is judged', "export const styles = {\n  root: Object.freeze({ zIndex: 1 }),\n};\n", [[3, 'zIndex']]),
  sty('a bad key inside StyleSheet.create', "export const styles = StyleSheet.create({\n  root: { zIndex: 1 },\n});\n", [[3, 'zIndex']]),
  sty('a bad key in an array of style objects', "export const styles = [{ gap: space2 }, { zIndex: 1 }];\n", [[2, 'zIndex']]),
  sty('a bad key in a conditional', "export const styles = flag ? { zIndex: 1 } : { gap: space2 };\n", [[2, 'zIndex']]),
  sty('a bad key in a logical expression', "export const styles = flag && { opacity: 1 };\n", [[2, 'opacity']]),
  sty('a bad key in an arrow function return', "export const styles = () => ({ zIndex: 1 });\n", [[2, 'zIndex']]),
  sty('a bad key in a function body return', "export function styles() {\n  return { backgroundColor: space2 };\n}\n", [[3, 'backgroundColor']]),
  sty('a bad key in an object not bound to a name', "foo({ position: 'absolute' });\n", [[2, 'position']]),
  sty('the inside of a flagged key is not a second finding', "export const root = { transform: [{ translateX: space2 }] };\n", [[2, 'transform']]),
  sty('display other than flex or none', "export const root = { display: 'contents' };\n", [[2, 'display']]),
  sty('a platform variant is judged the same', "export const root = { backgroundColor: space2 };\n", [[2, 'backgroundColor']], 'design/style/screens/home.styles.ios.ts'),
  sty('a quoted key is judged by its name', "export const root = { 'zIndex': 1, 'gap': space2 };\n", [[2, 'zIndex']]),
];

module.exports = { MARKUP, ALIASED, STYLES, CORPUS: [...MARKUP, ...ALIASED, ...STYLES], SCREEN };
