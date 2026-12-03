### UI-DSG-60 — The Designer's instructions of the web layer name `ui-web-embed.cjs refresh` as the way to refresh embedded copies after an element's markup changes
- **kind:** req
- **depends:** UI-WEB-150, UI-WEB-151, UI-WEB-152, UI-WEB-160, UI-DSG-39

The text the web layer gives the Designer (`stack/ui-web`, the file its index routes to the designer) names `ui-web-embed.cjs refresh` (UI-WEB-150) as the way to bring the copies of other elements in samples up to date after the markup of an element changes, instead of editing each sample by hand. It also tells the Designer to write `data-ds-state` on every embedded copy it authors (UI-WEB-152), to run `--adopt-state` (UI-WEB-160) once on samples that carry none, and never to take the markup of a sample's own element from that element's own story (UI-WEB-151).

### UI-DSG-61 — The Designer's instructions of the web layer name `ui-web-embed.cjs check` and the screenshot job's use of it, and say that `refresh` clears each of its findings
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-162, UI-WEB-164, UI-WEB-165, UI-DSG-60

The text the web layer gives the Designer (the file its index routes to the designer) names `ui-web-embed.cjs check` (UI-WEB-161) as the command that reports, without writing, the embedded copies that `refresh` would rewrite, to be run where Storybook is built before a sample is committed. It says that the screenshot job runs it (UI-WEB-165), that an `EMBED-DRIFT` fails the job and a `DEBT-EMBED-DRIFT` fails it only in the release run (UI-WEB-164), and that running `refresh` (UI-DSG-60) and committing the result clears them. It also says that a copy with no `data-ds-state` is not judged by `check` (UI-WEB-162), so the check protects only the copies the Designer marked.
