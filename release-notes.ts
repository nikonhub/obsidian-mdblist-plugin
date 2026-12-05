// Prints the CHANGELOG.md section for a version, for the GitHub release body: node release-notes.ts 0.3.0
import { readFileSync } from "node:fs";
import { releaseNotes } from "./src/changelog.ts";

const version = process.argv[2];
try {
	if (!version) throw new Error("Usage: node release-notes.ts <version>");
	process.stdout.write(`${releaseNotes(readFileSync("CHANGELOG.md", "utf8"), version)}\n`);
} catch (error) {
	// The ::error:: prefix shows the message as an annotation on the GitHub Actions run.
	console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
}
