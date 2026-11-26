<!-- machine-facing: auto-read by every role's SKILL.md#start rule. No prose here — see README.md for that. -->
# UI React Native Layer — Role Index

| role | file | when |
|---|---|---|
| coder | style.md | on-demand: when creating or changing a React Native component, a story or a style file, or when `ui-react-native-lint`, `ui-react-native-tokens`, `ui-react-native-format` or `ui-react-native-screenshots` is red, or when `ui-react-native-lint` reports `ui-rn/screen-markup` or `ui-rn/screen-style-props`; style.md#rules for what a style file may import and hold, style.md#stories for the story format and the `testID`, style.md#screenshots for the findings, style.md#format for the formatter, style.md#screens for the screen rules |
| reviewer | style.md | on-demand: when the diff touches a component's styles, a story, a screen component or a screen stylesheet, or `ui-react-native-lint` reports `ui-rn/screen-markup` or `ui-rn/screen-style-props`; style.md#ownership for what a component may carry, style.md#platform for the judgements that are not checks, style.md#format for what is not a finding, style.md#screens for what a screen may render and its stylesheet hold |
| designer | style.md | on-demand: when writing a style file or the design tokens; style.md#rules for what a style file may import and hold, style.md#format for the formatter |
| designer | a11y.md | on-demand: when drawing a state that can take focus, an animation or a control; a11y.md#focus for the focused look, a11y.md#motion for reduced motion, a11y.md#size for the touch target and the font scale |
| coder | a11y.md | on-demand: when `ui-react-native-a11y` or `ui-react-native-a11y-release` is red, or when a React Native screen or component is created or changed; a11y.md#findings for what each finding line means and what clears it, a11y.md#names for the accessible name, role and state |
| reviewer | a11y.md | on-demand: when the diff touches a screen or a component; a11y.md#names for the name, role and state, a11y.md#focus for the order, the way out and the focused look, a11y.md#motion for reduced motion |
| qa | a11y.md | on-demand: when verifying the accessibility or the keyboard behaviour of an interface; a11y.md#walk for what the keyboard walk judges, a11y.md#self-test for what the self-test guards |
