// Release tooling only: version-bump.ts and release-notes.ts import this; the plugin bundle does not.

const UNRELEASED_HEADING = /^## Unreleased[ \t]*$/m;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Index of the next "## " heading at or after `from`, or the end of the text. */
function nextSectionStart(changelog: string, from: number): number {
	const heading = /^## /gm;
	heading.lastIndex = from;
	return heading.exec(changelog)?.index ?? changelog.length;
}

/** True when a section has at least one line that is not blank and not a heading such as "### Fixed". */
const hasEntries = (section: string) => section.split("\n").some((line) => line.trim() && !line.trim().startsWith("#"));

function versionSection(changelog: string, version: string): string | undefined {
	const heading = new RegExp(`^## ${escapeRegExp(version)}(?: - .*)?[ \\t]*$`, "m").exec(changelog);
	if (!heading) return undefined;
	const start = heading.index + heading[0].length;
	return changelog.slice(start, nextSectionStart(changelog, start)).trim();
}

/** Returns the entries under "## Unreleased", or throws if the section is missing or empty. */
export function unreleasedEntries(changelog: string): string {
	const heading = UNRELEASED_HEADING.exec(changelog);
	if (!heading) throw new Error("CHANGELOG.md has no \"## Unreleased\" section.");
	const start = heading.index + heading[0].length;
	const entries = changelog.slice(start, nextSectionStart(changelog, start)).trim();
	if (!hasEntries(entries)) throw new Error("The Unreleased section of CHANGELOG.md is empty. Describe the changes in this release first.");
	return entries;
}

/**
 * Moves the entries under "## Unreleased" into a new "## <version> - <date>" section
 * and leaves an empty Unreleased section above it.
 */
export function promoteUnreleased(changelog: string, version: string, date: string): string {
	if (versionSection(changelog, version) !== undefined) {
		throw new Error(`CHANGELOG.md already has a section for ${version}.`);
	}
	const entries = unreleasedEntries(changelog);
	const heading = UNRELEASED_HEADING.exec(changelog)!;
	const end = nextSectionStart(changelog, heading.index + heading[0].length);

	const rest = changelog.slice(end);
	return `${changelog.slice(0, heading.index)}## Unreleased\n\n## ${version} - ${date}\n\n${entries}\n${rest ? `\n${rest}` : ""}`;
}

/** Returns the body of the "## <version>" section, without its heading. */
export function releaseNotes(changelog: string, version: string): string {
	const notes = versionSection(changelog, version);
	if (notes === undefined) throw new Error(`CHANGELOG.md has no section for ${version}.`);
	if (!hasEntries(notes)) throw new Error(`The ${version} section of CHANGELOG.md is empty.`);
	return notes;
}
