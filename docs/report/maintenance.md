### REP-MAINT-5 — A Task with real commits and an empty dispatches array is prevented by round-boundary declaration
- **kind:** info
- **depends:** REP-DISP-8, REP-SCHEMA-15

The per-round `report_append_dispatch` call used to be a step nothing enforced; round-boundary declaration (REP-DISP-8) now makes an empty array impossible for a dispatchable stage.
A Task that legitimately ships zero commits of its own carries an `outcome` instead (REP-SCHEMA-15).
No script detects the defect any more: the completeness-oracle class that did was removed with the one-off report repair scripts.
