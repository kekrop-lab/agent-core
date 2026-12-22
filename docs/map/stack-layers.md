### MAP-STK-1 — Every stack layer directory contains index.md and README.md
- **kind:** req
- **depends:** VEN-SEAM-5

Each `stack/<name>/` has both `index.md` (the machine-facing routing table) and `README.md` (the human-facing description), whatever else the layer holds (VEN-SEAM-5).

### MAP-STK-7 — A stack layer directory holds index.md, README.md, topic files and optional ci/, tooling/ and templates/ directories
- **kind:** info
- **depends:** MAP-STK-1, VEN-SEAM-5, VEN-SEAM-9, VEN-BOOT-4

`stack/<name>/` has `index.md` and `README.md` (MAP-STK-1), the topic `.md` files the index names, and optionally `ci/<job>.yml`, `tooling/` and `templates/`. The layers are `java`, `docs`, `modules`, `ui`, `ui-web`, `ui-react-native`, `angular` and `requirements`, plus `react` and `container`. What the index and README are: VEN-SEAM-5; the CI fragments: VEN-SEAM-9; layer selection: VEN-BOOT-4.
