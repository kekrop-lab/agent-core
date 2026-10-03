# Java Stack — TechWriter Role Specifics (Doc-Comment Format & Contract Vocabulary)

Stack-specific instance of the `tech-writer` role's doc-comment format and contract vocabulary
(`core/skills/tech-writer/SKILL.md`, which stays independent of any one format — see its own "Start"
section). The `tech-writer` role reaches this file through this layer's `index.md` (see
`README.md` here); project-specific detail stays in the consumer's own `project_patterns.md` — this
file carries only the Java-stack-generic facts.

## Doc-comment format

* **Javadoc** (`/** ... */`, `@param`, `@return`, `@throws`, etc.) is the in-code documentation format
  for a Java-stack project. Apply the tags and markup called for by `tech-writer/SKILL.md#content` in Javadoc form.

## Contract vocabulary — Builders

* A Java-stack project commonly uses the **Builder pattern** for object construction. Where it does,
  the "fail-fast validation" contract `tech-writer/SKILL.md#content` requires you to document (all exceptions a method
  can throw, and why) applies in particular to a Builder's `build()`/setter methods: document every
  precondition a Builder enforces (e.g. a required field left unset) and the specific exception it
  throws when violated.
