<!-- machine-facing: auto-read by every role's SKILL.md#start rule. No prose here — see README.md for that. -->
# UI Web Layer — Role Index

| role | file | when |
|---|---|---|
| coder | style.md | on-demand: when creating or changing a web component, a story or a CSS file, or when `ui-web-stylelint`, `ui-web-tokens` or `ui-web-screenshots` is red; style.md#rules for what a CSS value may be, style.md#stories for the story format, style.md#screenshots for the findings |
| reviewer | style.md | on-demand: when the diff touches a component's markup, classes or a story; style.md#ownership for what a component may carry |
| designer | style.md | on-demand: when writing the style layer, the design tokens or a story; style.md#ownership for who owns what, style.md#rules for what a CSS value may be, style.md#stories for the story format |
| qa | style.md | on-demand: when verifying the states of a component; style.md#stories for the stories that stand for the states of an element, style.md#screenshots for the findings of the screenshot check |
| coder | a11y.md | on-demand: when `ui-web-a11y` or `ui-web-a11y-release` is red, or when a web screen or component is created or changed; a11y.md#findings for what each finding line means and what clears it, a11y.md#walk for what the keyboard walk judges |
| qa | a11y.md | on-demand: when verifying the keyboard behaviour or the accessibility of a web interface; a11y.md#walk for what the walk judges, a11y.md#self-test for what the self-test guards |
