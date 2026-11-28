import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import type { App } from "obsidian";
import type { MdblistSettings } from "./settings.ts";
import { MdblistApi } from "./api.ts";

const mockUrl = "data:text/javascript," + encodeURIComponent(`
	export class TFolder {}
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
const { runSync } = await import("./sync.ts");
hooks.deregister();

const settings = {
	secretId: "", folder: "Movies", syncWatchlist: true, syncLists: false, syncWatched: false,
	syncRatings: false, excludedListIds: [], knownLists: [], organizeByType: false, fileNameTemplate: "{{title}}",
	extraMetadata: false, language: "", lastSync: null,
} satisfies MdblistSettings;

function syncOptions(request: ConstructorParameters<typeof MdblistApi>[1]) {
	return { api: new MdblistApi("test", request), signal: new AbortController().signal, confirm: async () => true };
}

function mockVault() {
	const file = { path: "Movies/Renamed.md", body: "A personal review" };
	const created: { path: string; body: string }[] = [];
	const frontmatter = {
		mdblist_id: "movie-tmdb-1", tmdb_id: 1, type: "movie", title: "A movie", watchlist: false, custom: "keep",
	};
	let writes = 0;
	const app = {
		vault: {
			getMarkdownFiles: () => [file],
			getAbstractFileByPath: (path: string) => path === file.path ? file : null,
			getFileByPath: (path: string) => path === file.path ? file : null,
			create: async (path: string, body: string) => { created.push({ path, body }); },
		},
		metadataCache: { getFileCache: () => ({ frontmatter }) },
		fileManager: {
			processFrontMatter: async (_file: unknown, update: (props: typeof frontmatter) => void) => {
				writes++;
				update(frontmatter);
			},
		},
	} as unknown as App;
	return { app, file, frontmatter, created, writes: () => writes };
}

test("a bad second page leaves existing notes untouched", async () => {
	const vault = mockVault();
	let page = 0;
	const options = syncOptions(async () => ({
		status: 200,
		headers: {},
		text: JSON.stringify(++page === 1
			? { movies: [{ id: 1, title: "Renamed title" }], shows: [], pagination: { next_cursor: "next" } }
			: { error: "malformed page" }),
	}));
	await assert.rejects(runSync(vault.app, settings, options), /invalid response/);
	assert.equal(vault.frontmatter.title, "A movie");
	assert.equal(vault.writes(), 0);
});

test("repeat syncs preserve user edits even if a known item lacks a title", async () => {
	const vault = mockVault();
	const options = syncOptions(async () => ({ status: 200, headers: {}, text: JSON.stringify({ movies: [{ id: 1 }], shows: [] }) }));
	assert.equal((await runSync(vault.app, settings, options))?.updated, 1);
	assert.equal((await runSync(vault.app, settings, options))?.unchanged, 1);
	assert.equal(vault.writes(), 1);
	assert.equal(vault.frontmatter.watchlist, true);
	assert.equal(vault.frontmatter.title, "A movie");
	assert.equal(vault.frontmatter.custom, "keep");
	assert.equal(vault.file.body, "A personal review");
});

test("preview counts intended writes and cancellation leaves the vault unchanged", async () => {
	const vault = mockVault();
	const options = syncOptions(async () => ({
		status: 200, headers: {},
		text: JSON.stringify({ movies: [{ id: 1 }, { id: 2, title: "New" }], shows: [] }),
	}));
	let previewed = false;
	const result = await runSync(vault.app, { ...settings, folder: "" }, {
		...options,
		confirm: async (preview) => {
			previewed = true;
			assert.equal(preview.created, 1);
			assert.equal(preview.updated, 1);
			assert.equal(vault.writes(), 0);
			assert.equal(vault.created.length, 0);
			return false;
		},
	});
	assert.equal(previewed, true);
	assert.equal(result, null);
	assert.equal(vault.writes(), 0);
	assert.equal(vault.created.length, 0);
});

test("a note absent from the sources is previewed and counted as cleared, not updated", async () => {
	const vault = mockVault();
	vault.frontmatter.watchlist = true;
	const options = syncOptions(async () => ({ status: 200, headers: {}, text: JSON.stringify({ movies: [], shows: [] }) }));
	const result = await runSync(vault.app, settings, {
		...options,
		confirm: async (preview) => {
			assert.equal(preview.cleared, 1);
			assert.equal(preview.updated, 0);
			return true;
		},
	});
	assert.equal(result?.cleared, 1);
	assert.equal(result?.updated, 0);
	assert.equal(vault.frontmatter.watchlist, false);
	assert.equal(vault.frontmatter.custom, "keep");
});

test("aborting before approval prevents writes", async () => {
	const vault = mockVault();
	const controller = new AbortController();
	const options = syncOptions(async () => ({ status: 200, headers: {}, text: JSON.stringify({ movies: [{ id: 1 }], shows: [] }) }));
	await assert.rejects(runSync(vault.app, settings, {
		...options,
		signal: controller.signal,
		confirm: async () => {
			controller.abort();
			return true;
		},
	}), { name: "AbortError" });
	assert.equal(vault.writes(), 0);
});

test("new notes use the filtered filename and keep the original title and escaped description", async () => {
	const vault = mockVault();
	const options = syncOptions(async () => ({
		status: 200, headers: {},
		text: JSON.stringify({
			movies: [{ id: 1, title: "A movie" }, { id: 2, title: "New Title", description: "![[private]]", poster: "https://images.example/(movie).jpg" }],
			shows: [],
		}),
	}));
	const result = await runSync(vault.app, {
		...settings, folder: "", fileNameTemplate: '{{title | downcase | split: " " | join: "-"}}',
	}, options);
	assert.equal(result?.created, 1);
	assert.equal(vault.file.path, "Movies/Renamed.md");
	assert.equal(vault.created[0]?.path, "new-title.md");
	const body = vault.created[0]?.body ?? "";
	assert.ok(body.includes('"title":"New Title"'));
	assert.ok(body.includes(String.raw`\!\[\[private\]\]`));
	assert.ok(body.includes("![poster|300](<https://images.example/(movie).jpg>)"));
});

test("an invalid filename filter stops sync before requesting items", async () => {
	const vault = mockVault();
	const options = syncOptions(async () => assert.fail("a template error should prevent requests"));
	await assert.rejects(runSync(vault.app, { ...settings, fileNameTemplate: "{{title|oops}}" }, options), /undefined filter: oops/);
	assert.equal(vault.writes(), 0);
});
