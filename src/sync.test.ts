import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import type { App } from "obsidian";
import type { MdblistSettings } from "./settings";

const mockUrl = "data:text/javascript," + encodeURIComponent(`
	export let requestUrl;
	export function setRequest(request) { requestUrl = request; }
	export class Notice { setMessage() {} hide() {} }
	export const normalizePath = (path) => path;
	export const getFrontMatterInfo = () => ({ exists: false });
	export const parseYaml = JSON.parse;
	export const stringifyYaml = JSON.stringify;
`);
const hooks = registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier === "obsidian") return { url: mockUrl, shortCircuit: true };
		return nextResolve(specifier, context);
	},
});
const { setRequest } = await import(mockUrl) as {
	setRequest(request: () => Promise<{ status: number; headers: Record<string, string>; text: string }>): void;
};
const { runSync } = await import("./sync.ts");
hooks.deregister();

const settings = {
	apiKey: "test", folder: "Movies", syncWatchlist: true, syncLists: false, syncWatched: false,
	syncRatings: false, excludedListIds: [], knownLists: [], organizeByType: false, fileNameTemplate: "{{title}}",
	extraMetadata: false, language: "", lastSync: null,
} satisfies MdblistSettings;

function mockVault() {
	const file = { path: "Movies/Renamed.md", body: "A personal review" };
	const frontmatter = {
		mdblist_id: "movie-tmdb-1", tmdb_id: 1, type: "movie", title: "A movie", watchlist: false, custom: "keep",
	};
	let writes = 0;
	const app = {
		vault: { getMarkdownFiles: () => [file] },
		metadataCache: { getFileCache: () => ({ frontmatter }) },
		fileManager: {
			processFrontMatter: async (_file: unknown, update: (props: typeof frontmatter) => void) => {
				writes++;
				update(frontmatter);
			},
		},
	} as unknown as App;
	return { app, file, frontmatter, writes: () => writes };
}

test("a bad second page leaves existing notes untouched", async () => {
	const vault = mockVault();
	let page = 0;
	setRequest(async () => ({
		status: 200,
		headers: {},
		text: JSON.stringify(++page === 1
			? { movies: [{ id: 1, title: "Renamed title" }], shows: [], pagination: { next_cursor: "next" } }
			: { error: "malformed page" }),
	}));
	await assert.rejects(runSync(vault.app, settings), /invalid response/);
	assert.equal(vault.frontmatter.title, "A movie");
	assert.equal(vault.writes(), 0);
});

test("repeat syncs preserve user edits even if a known item lacks a title", async () => {
	const vault = mockVault();
	setRequest(async () => ({ status: 200, headers: {}, text: JSON.stringify({ movies: [{ id: 1 }], shows: [] }) }));
	assert.equal((await runSync(vault.app, settings)).updated, 1);
	assert.equal((await runSync(vault.app, settings)).unchanged, 1);
	assert.equal(vault.writes(), 1);
	assert.equal(vault.frontmatter.watchlist, true);
	assert.equal(vault.frontmatter.title, "A movie");
	assert.equal(vault.frontmatter.custom, "keep");
	assert.equal(vault.file.body, "A personal review");
});
