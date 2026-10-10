### REP-MAINT-5 — A Task with real commits and an empty dispatches array is prevented by round-boundary declaration
- **kind:** info
- **depends:** REP-DISP-8, REP-SCHEMA-15

Round-boundary declaration (REP-DISP-8) makes an empty array impossible for a dispatchable stage, so the per-round `report_append_dispatch` call is not a step to remember.
A Task that legitimately ships zero commits of its own carries an `outcome` instead (REP-SCHEMA-15).
No script detects the defect.
