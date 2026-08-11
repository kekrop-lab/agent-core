---
model: opus
description: Human gate — authorize the Architect to create the Issues/Tasks/labels already named/agreed in this session immediately, skipping the temp_md/ staging draft.
argument-hint: [none]
---
<!-- VENDORED from agent-core@v1.15.1 — do not edit here; open a task in agent-core -->

# /create

**This command IS the authorization.** It is the human gate for the tracker-creation step of
`.claude/workflow.md` §7 (`architect/SKILL.md` §5) — a sibling of the three orchestrated-dispatch gates
(`/dispatch`, `/close`, `/turnkey`, `.claude/workflow.md` §11), same family, but a different step: by
default the Architect never creates an Issue, Task or label directly; it stages the names, parent and
`depends-on` shape in a `temp_md/` scratch file and creates the real items only after an explicit
command given once that draft is on screen. `/create` is the same explicit authorization, but given
**instead of** the staging step: it authorizes creating, **right now**, exactly the items already
named/agreed in the current session, with no `temp_md/` draft in between.

Invoking it means, exactly: **"the items we have just named/agreed in this session are approved —
create them now."** It authorizes nothing else: not dispatching them (that is `/dispatch`), not
inventing further scope beyond what was just discussed, and not a blanket exemption from staging for
any later batch of items.

## What counts as this authorization

The gate is defined by the semantics above, not by a magic phrase. It is open when **either**:

* the user invokes `/create`; **or**
* the user states the same thing in their own words, in any language, unambiguously — an explicit
  "create these now / go ahead and create them, skip the draft" of any phrasing.

It is **NOT** open on: a bare "ok"/"yes" answering some other question, a reaction to a design
argument, or the user merely not objecting. When the intent is not unambiguous, treat the gate as
closed — stage `temp_md/` as usual and ask before creating anything (`manifesto.md` §3).

## Preconditions (verify before creating anything)

1. **The items are already named/agreed in this session** — concrete Issue/Task titles, their parent,
   `depends-on` in its fixed machine-readable form (`depends-on: #12, #15` or `depends-on: none` — every
   work-item kind carries it, an Issue exactly like a Task, `.claude/workflow.md` §2/§7/§11), whether
   that makes the item carry `blocked` at creation (`.claude/workflow.md` §3, §7), intended `status::*`,
   and milestone. Nothing on screen means there is nothing this command could have approved; a
   `temp_md/` draft is not required first, but the equivalent information must already be visible in the
   conversation.
2. **The role is Architect.** Creating tracker items is the Architect's exclusive authority
   (`.claude/workflow.md` §3). If this session carries another role's `[Claude Log | <Role>]` banner,
   refuse per `manifesto.md` §8 and do not create anything.
3. **`module::*` labels, if any are needed, already exist or the user has confirmed creating a new
   one** — a label is never invented silently (`architect/SKILL.md` §5).

## What the Architect does once the gate is open

Follow `.claude/workflow.md` §7 and `architect/SKILL.md` §5 for the mechanics — this file adds none of
its own:

* create the Issues/Tasks/labels directly in the tracker, in the shape already agreed (title, parent,
  `depends-on` in its fixed form, `blocked` where the field names a still-open dependency, intended
  `status::*`, milestone), **without** first writing a `temp_md/` scratch file;
* everything else in §7 stands unchanged: `temp_md/` stays git-ignored and is still the default path
  whenever this gate has not been invoked; description-language formatting (§2) still applies to
  whatever is created;
* report back what was created (titles + iids) so the user can verify against what was agreed.

**The gate does not stay open.** It authorizes creating this one agreed batch. A later batch of items —
even in the same session — needs the plan agreed again and the gate opened again.
