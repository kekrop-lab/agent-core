<!-- machine-facing: auto-read by every role's SKILL.md#start rule. No prose here — see README.md for that. -->
# UI Layer — Role Index

| role | file | when |
|---|---|---|
| coder | palette.md | on-demand: when creating or changing a UI component, or when `ui-linkage-check` is red; palette.md#declaration for the `implements` comment, palette.md#check for the findings |
| coder | locale.md | on-demand: when `ui-locale-check` is red, or when adding a locale file or a translated string; locale.md#config for the keys, locale.md#findings for the lines |
| reviewer | palette.md | on-demand: when the diff touches a palette element spec or a component's `implements` declaration; palette.md#element-spec for the format, palette.md#ownership for who owns what |
| translator | locale.md | on-demand: when adding, renaming or translating a key, or when `ui-locale-check` is red; locale.md#files for the layouts and plural groups, locale.md#findings for the lines |
| reviewer | locale.md | on-demand: when reviewing the merge request of a `kind::translation` Task; locale.md#review-translation, whose first check is that every diff path lies inside the locale directory and the glossary paths |
| architect | design.md | on-demand: when routing a `kind::design` Task or cutting implementation Tasks from a closed design Task; design.md#routing, design.md#cutting |
| designer | design.md | on-demand: at the start of a design Task; design.md#flow for the flow, design.md#mockup for the estimate, pseudo-locale and write-boundary config |
| designer | palette.md | on-demand: when creating or changing a palette element spec, or when `ui-linkage-check` is red; palette.md#element-spec for the format, palette.md#ownership for who owns what |
| reviewer | design.md | on-demand: when reviewing the merge request of a `kind::design` Task; design.md#review-diff |
