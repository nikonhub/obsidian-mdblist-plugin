// Run by `npm version <x.y.z>`: copies the new package version into manifest.json and versions.json,
// and turns CHANGELOG.md's Unreleased entries into the new version's section.
import { readFileSync, writeFileSync } from "node:fs";
import { promoteUnreleased } from "./src/changelog.ts";

if (process.argv.includes("--check")) {
	// The preversion script: npm bumps package.json between preversion and version, so every
	// changelog error (empty Unreleased, existing section for the new version) must stop the
	// release here, before any file changes. A dry run of the promotion runs every check.
	try {
		const newVersion = process.env.npm_new_version;
		if (!newVersion) throw new Error("Run this script through `npm version`.");
		promoteUnreleased(readFileSync("CHANGELOG.md", "utf8"), newVersion, "0000-00-00");
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	}
	process.exit(0);
}

const version = process.env.npm_package_version;
if (!version) throw new Error("Run this script through `npm version`.");

const readJson = <T>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;
const writeJson = (file: string, data: unknown) => writeFileSync(file, `${JSON.stringify(data, null, "\t")}\n`);

const today = new Date().toISOString().slice(0, 10);
const changelog = promoteUnreleased(readFileSync("CHANGELOG.md", "utf8"), version, today);

const manifest = readJson<{ version: string; minAppVersion: string }>("manifest.json");
manifest.version = version;
writeJson("manifest.json", manifest);

const versions = readJson<Record<string, string>>("versions.json");
versions[version] = manifest.minAppVersion;
writeJson("versions.json", versions);

writeFileSync("CHANGELOG.md", changelog);
