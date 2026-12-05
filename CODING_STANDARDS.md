# Coding standards

These rules cover how code is written. [AGENTS.md](AGENTS.md) covers Obsidian APIs, sync behavior, and vault safety.

## Layout and naming

- Keep one concern per module in `src/`: `api.ts` talks to MDBList, `media.ts` parses and merges items, `sync.ts` plans and applies vault changes, `settings.ts` and `preview.ts` hold the UI. Put a test beside the module it covers as `<module>.test.ts`. Root scripts such as `version-bump.ts` are release and build tooling and never ship in `main.js`.
- Import with the `.ts` extension and use `import type` for type-only imports. Node runs tests and scripts by stripping types, so use only erasable syntax: no `enum`, `namespace`, or parameter properties. `tsc` enforces this through `erasableSyntaxOnly` and `verbatimModuleSyntax`.
- Name values for their role and unit: `PAGE_SIZE`, `MAX_PAGES`, `excludedListIds`. A number with a unit carries it in its name: `retryAfterSeconds`, not `retry`. A short name like `result` or `item` is fine only when its type already names the concept and the scope is a few lines.
- Use the MDBList and frontmatter vocabulary consistently: `mdblist_id` (`ID_PROP`) is the note key, `primaryId` picks it, and `aliases` are the fallback IDs. Do not introduce synonyms such as `key` or `externalId`.
- Use verbs that expose side effects: `applyPlan`, `saveSettings`, `migrateLegacyKey`. Keep `get`, `parse`, `plan`, `compile`, and `summarize` for functions that leave their inputs, the vault, and settings unchanged.

## Boundaries and data

- Treat everything from MDBList, `loadData`, and frontmatter as `unknown`. Narrow it with type guards such as `isRecord` and `isUserList`, then hand typed values inward. When a required field is unusable, throw or skip the item and count it as skipped; never guess. An invalid optional field becomes `undefined`.
- Inject what touches the outside world: `MdblistApi` takes a `request` function, and `runSync` takes `api`, `signal`, and `confirm`. Tests replace these and mock the `obsidian` module instead of patching globals.
- Separate deciding from doing: compute a plan first (`planNotes`), then write it (`applyPlan`). Keep parsing, matching, and formatting pure so they can be tested without a vault.
- Copy settings and arrays you depend on at the start of an operation, as `runSync` does. Never mutate `DEFAULT_SETTINGS` or a caller's object.
- Model states that carry different data as a discriminated union, not as optional fields that must agree.

## Control flow and errors

- Keep the main path readable from top to bottom. Handle invalid input and special cases with early returns. Name a non-obvious condition before branching on it.
- In long async work, call `signal.throwIfAborted()` after each `await` that precedes vault or UI changes.
- Write error messages as full sentences that tell the user what failed and, when possible, what to do: "Choose an MDBList API key in the plugin settings first." Build reusable errors with a helper such as `invalidResponse(path)`.
- Catch errors only where they can be reported or recovered, usually at the command or setting handler. Show them through `describeError`, which never displays raw values. Do not wrap code that cannot throw, and do not guard states the types already rule out.
- Use an options object instead of a positional boolean when the call site would not explain itself.

## Structure and comments

- Extract a helper when its name states a rule (`inSyncFolder`), it hides a technical detail (`escapeMarkdown`), or it has a second caller. Search the module for an existing helper before adding one.
- Add an option, generic, or abstraction only when a current caller needs it.
- Comment on what the code cannot show: an MDBList quirk, an invariant, a workaround, or the reason for a constant. If a comment restates the next lines, improve the names and delete it.

## Tests

- Use `node:test` and `node:assert/strict`. Test behavior through the public function of a module, such as `runSync`, `parseItem`, or `promoteUnreleased`, with literal inputs and exact expected outputs.
- Mock only the boundaries: the `obsidian` module and the MDBList `request` function. For sync changes, cover repeat runs, partial or invalid responses, and preserved user edits.
- Name a test after the behavior it proves: "a failed note creation is skipped and the remaining notes are still created".
