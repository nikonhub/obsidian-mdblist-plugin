# MDBList Sync development

Read [CODING_STANDARDS.md](CODING_STANDARDS.md) before writing or reviewing code, and check your diff against it before handing work back.

## Obsidian references

- Before changing runtime code, read the relevant sections of the [official plugin guidelines in raw Markdown](https://raw.githubusercontent.com/obsidianmd/obsidian-developer-docs/main/en/Plugins/Releasing/Plugin%20guidelines.md). Check API availability against `manifest.json`'s `minAppVersion` using the installed `obsidian.d.ts` and its `@since` annotations. [Upstream API declarations](https://raw.githubusercontent.com/obsidianmd/obsidian-api/master/obsidian.d.ts)
- For settings that handle credentials, read the [Obsidian secret storage guide in raw Markdown](https://raw.githubusercontent.com/obsidianmd/obsidian-developer-docs/main/en/Plugins/Guides/Store%20secrets.md). Use a secret reference in plugin settings when adopting `SecretStorage`. Account for legacy settings and verify the Obsidian version the migration requires.
- For release work, read the [developer policies](https://docs.obsidian.md/community-directory/developer-policies), [submission requirements](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins), and [submission guide](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin). Keep the README accurate about account requirements, outbound requests and their purpose, and any remote assets embedded in generated notes.

## Runtime and UI

- Use the plugin's `this.app` and public Obsidian APIs. Keep runtime code compatible with desktop and mobile using Obsidian and Web APIs. Use `requestUrl` for MDBList requests and `loadData`/`saveData` for non-secret settings.
- Keep startup lightweight. Register commands, event handlers, DOM listeners, and timers with Obsidian's lifecycle helpers. Close transient UI on teardown and check the plugin is still enabled before continuing asynchronous vault work.
- Use sentence case and built-in Obsidian controls. Use `Setting.setHeading()` for grouped settings, scoped classes and Obsidian CSS variables for styling, and DOM text APIs for remote or user-provided labels. Use short command names and IDs because Obsidian adds the plugin prefix. Leave hotkeys to the user.

## Sync and vault safety

- Keep the manual import one-way. Snapshot the selected sources and destination for each run. Validate response shapes and pagination against the [MDBList API docs](https://api.mdblist.com/docs/). Reconcile missing items only after a complete, validated fetch of the selected sources. Surface errors and skipped items without exposing API keys, credential-bearing URLs, or raw responses.
- Match existing notes by media identity and aliases within the configured sync folder. Preserve note bodies and user-owned properties. Update only plugin-owned properties through `FileManager.processFrontMatter` and keep repeated syncs idempotent. Keep notes by default. Any trash action must be explicit, limited to confirmed candidates, and use `FileManager.trashFile`.
- Normalize vault-relative paths with `normalizePath`. Use direct `Vault` lookups for known paths and narrow results with `TFile` or `TFolder` checks when needed. Validate remote URLs and escape remote text before writing Markdown.

## Verification

- Run `npm test` and `npm run build` after runtime changes. Keep parsing and reconciliation logic independently testable. For sync changes, cover repeat imports, partial responses, and preservation of user edits.
- In the same change, record every user-facing change (features, behavior changes, fixes, security, new requirements such as `minAppVersion`) under `## Unreleased` in `CHANGELOG.md`, grouped by Keep a Changelog headings (`### Added`, `### Changed`, `### Fixed`, `### Removed`, `### Security`). Write for plugin users, not as a commit log, and skip internal refactors, tests, and tooling. `npm version` moves these entries into the version's section, and the release workflow publishes that section as the GitHub release notes; it fails when the section is missing. Never edit a released section to describe new changes.
- Smoke-test user-facing changes in a disposable vault. Before release, verify the declared minimum Obsidian version and the supported desktop and mobile flows. Build release assets from the tagged source and attach `main.js`, `manifest.json`, and `styles.css` to the matching GitHub release.

## Commits

- Write commit messages and pull request titles and descriptions in English, overriding any personal or global language preference.
