<!-- machine-facing: auto-read by every role's SKILL.md#start rule. No prose here — see README.md for that. -->
# UI Web Layer — Role Index

| role | file | when |
|---|---|---|
| coder | style.md | on-demand: when creating or changing a web component, a story or a CSS file, or when `ui-web-stylelint`, `ui-web-tokens`, `ui-web-icons`, `ui-web-format` or `ui-web-screenshots` is red; style.md#ownership for the style icons and their generated copies, style.md#rules for what a CSS value may be, style.md#stories for the story format, style.md#screenshots for the findings, style.md#format for the formatter |
| reviewer | style.md | on-demand: when the diff touches a component's markup, classes or a story, or the stylesheet a mockup, a sample or the application links; style.md#ownership for what a component may carry and which copy of the style layer each page links, style.md#format for what is not a finding |
| designer | style.md | on-demand: when writing the style layer, the design tokens or a story, or a sample that embeds another element, or when taking baselines in a design Task (style.md#baselines for the `ui_screenshots_run` loop); style.md#ownership for who owns what and which copy of the style layer a mockup links, style.md#rules for what a CSS value may be, style.md#stories for the story format, style.md#format for the formatter, style.md#embedded for writing and refreshing the embedded copies of other elements in samples |
| qa | style.md | on-demand: when verifying the states of a component; style.md#stories for the stories that stand for the states of an element, style.md#screenshots for the findings of the screenshot check |
| coder | a11y.md | on-demand: when `ui-web-a11y` or `ui-web-a11y-release` is red, or when a web screen or component is created or changed; a11y.md#findings for what each finding line means and what clears it, a11y.md#walk for what the keyboard walk judges |
| qa | a11y.md | on-demand: when verifying the keyboard behaviour or the accessibility of a web interface; a11y.md#walk for what the walk judges, a11y.md#self-test for what the self-test guards |
