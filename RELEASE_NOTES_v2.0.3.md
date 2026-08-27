# v2.0.3 Release Notes

## Version Summary

**v2.0.3** is a **patch release, documentation only.** It documents two platform facts that were previously unwritten: MCP-tool fixes do not take effect until a session restart (and a dispatched sub-session does not count), and protected release branches may create a dispatch conflict when execution roles are assigned checklist steps that require pushing.

## Documentation

**MCP server module caching:** This release documents that MCP tools are loaded once at process startup and kept in memory for the entire session lifetime. A re-vendor after an MCP-tool fix lands the new code in the consumer's files, but the already-running server keeps executing the old code. A session restart is required for the new code to take effect; a dispatched sub-session in the same parent session does not qualify as a restart.

**Release-branch push authority:** This release documents who pushes to a protected release branch and makes the checklist state it.
