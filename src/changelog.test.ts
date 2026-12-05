import assert from "node:assert/strict";
import test from "node:test";
import { promoteUnreleased, releaseNotes, unreleasedEntries } from "./changelog.ts";

const changelog = `# Changelog

## Unreleased

### Fixed

- Fix a sync bug.

## 0.3.0 - 2026-11-28

### Changed

- Declarative settings.

## 0.2.0 - 2026-11-28

### Added

- First release.
`;

test("promotes the unreleased entries to a dated version section", () => {
	assert.equal(promoteUnreleased(changelog, "0.3.1", "2026-12-05"), `# Changelog

## Unreleased

## 0.3.1 - 2026-12-05

### Fixed

- Fix a sync bug.

## 0.3.0 - 2026-11-28

### Changed

- Declarative settings.

## 0.2.0 - 2026-11-28

### Added

- First release.
`);
});

test("promotes when Unreleased is the only section", () => {
	assert.equal(
		promoteUnreleased("# Changelog\n\n## Unreleased\n\n- New.\n", "0.1.0", "2026-12-05"),
		"# Changelog\n\n## Unreleased\n\n## 0.1.0 - 2026-12-05\n\n- New.\n",
	);
});

test("refuses to promote an empty, missing, or duplicate section", () => {
	assert.throws(() => promoteUnreleased("# Changelog\n\n## Unreleased\n\n## 0.1.0 - 2026-01-01\n\n- Old.\n", "0.2.0", "2026-12-05"), /is empty/);
	assert.throws(() => promoteUnreleased("# Changelog\n", "0.2.0", "2026-12-05"), /no "## Unreleased"/);
	assert.throws(() => promoteUnreleased(changelog, "0.3.0", "2026-12-05"), /already has a section for 0.3.0/);
});

test("reads the unreleased entries before a release", () => {
	assert.equal(unreleasedEntries(changelog), "### Fixed\n\n- Fix a sync bug.");
	assert.throws(() => unreleasedEntries("# Changelog\n\n## Unreleased\n"), /is empty/);
	assert.throws(() => unreleasedEntries("# Changelog\n\n## Unreleased\n\n### Fixed\n\n## 0.1.0 - 2026-01-01\n\n- Old.\n"), /is empty/);
});

test("extracts the notes of one version", () => {
	assert.equal(releaseNotes(changelog, "0.3.0"), "### Changed\n\n- Declarative settings.");
	assert.equal(releaseNotes(changelog, "0.2.0"), "### Added\n\n- First release.");
});

test("matches the version exactly and rejects missing or empty sections", () => {
	assert.throws(() => releaseNotes(changelog, "0.3"), /no section for 0.3/);
	assert.throws(() => releaseNotes(changelog, "0x3x0"), /no section/);
	assert.throws(() => releaseNotes("## Unreleased\n\n## 0.4.0 - 2026-12-05\n", "0.4.0"), /is empty/);
	assert.throws(() => releaseNotes("## Unreleased\n\n## 0.4.0 - 2026-12-05\n\n### Fixed\n", "0.4.0"), /is empty/);
});
