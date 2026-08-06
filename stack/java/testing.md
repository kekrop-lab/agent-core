# Java Stack — Testing Constraints

Stack-specific instance of the testing rules the `qa`, `coder` and `reviewer` roles rely on; those
roles reach this file through this layer's `index.md` (see `README.md` here). Project-specific
execution-oracle detail (e.g. bytecode verification) stays in the consumer's own `project_patterns.md`
— this file carries only the Java/Maven-generic facts.

* **Framework:** JUnit 5 (Jupiter) EXCLUSIVELY. Do not use JUnit 4 or TestNG. All `@Test` annotations
  must be imported from `org.junit.jupiter.api`.
* **Assertions:** AssertJ (`org.assertj.core.api.Assertions.assertThat`). Fluent assertions are
  REQUIRED for verifying deep object structures, chained builder states, and exception messages.
  Avoid standard JUnit assertions (`assertEquals`, `assertTrue`).
* **Mocking (Strict Limits):** Mockito (`org.mockito`) is permitted ONLY for isolating infrastructure
  boundaries (e.g., File I/O, ClassLoaders, network calls). Mocking pure data structures, domain
  models, or Builders is STRICTLY PROHIBITED. Use real instances for model testing.

## Nullability on array types (TYPE_USE annotation trap)

`org.jetbrains.annotations.@NotNull` / `@Nullable` are `TYPE_USE`, so in the modifier position they
bind to the **component** type, not to the array: `@NotNull byte[] b` is read as `(@NotNull byte)[] b`
— the annotation lands on the primitive and the array's nullability is never declared at all. The
array itself MUST be annotated in the **array-type position**: `byte @NotNull [] b`,
`String @Nullable [] s`. This is a compile-time contract only (the erased descriptor is unchanged, so
fixing it is never a breaking change), but in the modifier form the declared contract is silently
absent for IDEs and static analysis. The same applies to reference component types
(`@NotNull String[]` annotates the component type, not the array) — there it is legal and merely means
something else, which makes it the easier of the two to miss.
