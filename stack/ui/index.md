<!-- machine-facing: auto-read by every role's SKILL.md#start rule. No prose here — see README.md for that. -->
# UI Layer — Role Index

| role | file | when |
|---|---|---|
| coder | palette.md | on-demand: when creating or changing a UI component, or when `ui-linkage-check` is red; palette.md#declaration for the `implements` comment, palette.md#check for the findings |
| coder | palette.md | on-demand: when `ui-structure-check` is red; palette.md#structure for the model, `ui-structure.cjs check` prints each finding as `<entity path>: [ui-structure/<rule>] <message>` |
| coder | locale.md | on-demand: when `ui-locale-check` is red, or when adding a locale file or a translated string; locale.md#config for the keys, locale.md#findings for the lines |
| coder | interface.md | on-demand: when implementing a screen or the interaction behaviour of a component; interface.md#a1-stability is binding, A2 to A8 are orientation |
| coder | screens.md | on-demand: when implementing a screen; screens.md#screens for what a screen holds and what it never holds |
| reviewer | palette.md | on-demand: when the diff touches a palette element spec or a component's `implements` declaration; palette.md#element-spec for the format, palette.md#ownership for who owns what |
| translator | locale.md | on-demand: when adding, renaming or translating a key, or when `ui-locale-check` is red; locale.md#files for the layouts and plural groups, locale.md#findings for the lines |
| reviewer | locale.md | on-demand: when reviewing the merge request of a `kind::translation` Task; locale.md#review-translation, whose first check is that every diff path lies inside the locale directory and the glossary paths |
| architect | design.md | on-demand: when routing a `kind::design` Task or cutting implementation Tasks from a closed design Task; design.md#routing, design.md#cutting |
| architect | design.md | on-demand: when a merge request's diff changes a baseline, or a Task changes the look of an element, a screen or a layout; design.md#look-acceptance for what the owner is shown and when `mr_look_accept` is called |
| designer | design.md | on-demand: at the start of a design Task; design.md#flow for the flow, design.md#mockup for the estimate, pseudo-locale and write-boundary config |
| designer | interface.md | on-demand: when drawing a mockup; interface.md#a1-stability is binding in design review, interface.md#a2-waiting to interface.md#a8-one-character are orientation |
| designer | design.md | on-demand: when writing the samples of a base element; design.md#review-diff item 15 states the rules the Reviewer applies (UI-DSG-48 to UI-DSG-50) |
| designer | palette.md | on-demand: when creating or changing a palette element spec, or when `ui-linkage-check` is red; palette.md#element-spec for the format, palette.md#ownership for who owns what |
| designer | accessibility.md | on-demand: when drawing a mockup; accessibility.md#wcag-aa is the binding bar, the other anchors are its minimum rules |
| coder | accessibility.md | on-demand: when implementing or changing a screen or a component; accessibility.md#wcag-aa is the binding bar, the other anchors are its minimum rules |
| reviewer | accessibility.md | on-demand: when the diff touches the interface of the product; accessibility.md#wcag-aa is the binding bar, check each anchor against the diff |
| qa | accessibility.md | on-demand: when verifying the behaviour of an interface; accessibility.md#wcag-aa is the binding bar, verify each anchor |
| reviewer | design.md | on-demand: when reviewing the merge request of a `kind::design` Task, or a code merge request that touches the samples or stories of a base element; design.md#review-diff |
| reviewer | interface.md | on-demand: when the diff implements a screen or the interaction behaviour of a component; interface.md#a1-stability is binding in a code merge request too, A2 to A8 are orientation and raise no finding |
| qa | interface.md | on-demand: when verifying the behaviour of an interface; interface.md#a1-stability is binding, measure it in every state and locale, A2 to A8 are orientation and raise no finding |
