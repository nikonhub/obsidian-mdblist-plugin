import type { App, TAbstractFile } from "obsidian";
import { Notice, TFile, TFolder, Vault, getFrontMatterInfo, normalizePath, parseYaml, stringifyYaml } from "obsidian";
import type { Buckets, MdblistApi } from "./api.ts";
import { compileFileName } from "./filename.ts";
import { ItemCollection, aliases, primaryId } from "./media.ts";
import type { MediaItem } from "./media.ts";
import type { MdblistSettings } from "./settings.ts";

export interface SyncResult {
	total: number;
	created: number;
	updated: number;
	/** Notes absent from every selected source whose source properties are reset. */
	cleared: number;
	unchanged: number;
	missingTitle: number;
	skipped: number;
}

/** `undefined` leaves a property untouched, `null` removes it. */
type Props = Record<string, unknown>;
type Frontmatter = Record<string, unknown>;

interface ManagedNote {
	file: TFile;
	frontmatter: Frontmatter;
}

const ID_PROP = "mdblist_id";

export interface SyncPreview extends Readonly<SyncResult> {
	folder: string;
}

interface SyncOptions {
	api: MdblistApi;
	signal: AbortSignal;
	confirm: (preview: SyncPreview) => Promise<boolean>;
}

export async function runSync(
	app: App, options: MdblistSettings, { api, signal, confirm }: SyncOptions,
): Promise<SyncResult | null> {
	const settings = { ...options, excludedListIds: [...options.excludedListIds] };
	const root = normalizeFolder(settings.folder);
	const formatName = compileFileName(settings.fileNameTemplate);

	const progress = new Notice("MDBList: fetching…", 0);
	const hideProgress = () => progress.hide();
	signal.addEventListener("abort", hideProgress, { once: true });
	try {
		// Validate the entire remote snapshot before planning any vault changes.
		const items = await fetchItems(api, settings, (message) => {
			signal.throwIfAborted();
			progress.setMessage(`MDBList: ${message}`);
		});
		signal.throwIfAborted();
		progress.setMessage("MDBList: preparing preview…");
		const plan = await planNotes(app, settings, items, root, signal, formatName);
		signal.throwIfAborted();
		hideProgress();
		if (!await confirm({ ...plan.result, folder: root })) return null;

		signal.throwIfAborted();
		return await applyPlan(app, plan, root, signal);
	} finally {
		signal.removeEventListener("abort", hideProgress);
		hideProgress();
	}
}

async function fetchItems(
	api: MdblistApi, settings: MdblistSettings, report: (message: string) => void,
): Promise<MediaItem[]> {
	const collection = new ItemCollection();
	const listParams = {
		append_to_response: settings.extraMetadata ? "genres,poster,description" : undefined,
		lang: settings.language.trim() || undefined,
	};
	const each = (buckets: Buckets, apply: (item: MediaItem, raw: unknown) => void) => {
		for (const type of ["movie", "show"] as const) {
			for (const raw of type === "movie" ? buckets.movies : buckets.shows) {
				const item = collection.upsert(raw, type);
				if (!item) throw new Error("MDBList returned a movie or show without a usable ID.");
				apply(item, raw);
			}
		}
	};

	if (settings.syncWatchlist) {
		report("fetching watchlist…");
		each(await api.getWatchlist(listParams), (item) => (item.watchlist = true));
	}

	if (settings.syncLists) {
		report("fetching lists…");
		const lists = (await api.getLists()).filter((l) => !settings.excludedListIds.includes(l.id));
		for (const [index, list] of lists.entries()) {
			report(`fetching list ${index + 1}/${lists.length}…`);
			each(await api.getListItems(list.id, listParams), (item) => {
				if (!item.lists.includes(list.name)) item.lists.push(list.name);
			});
		}
	}

	if (settings.syncWatched) {
		report("fetching watched history…");
		each(await api.getWatched(), (item) => (item.watched = true));
	}

	if (settings.syncRatings) {
		report("fetching ratings…");
		each(await api.getRatings(), () => undefined);
	}

	return collection.items;
}

interface SyncPlan {
	result: SyncResult;
	updates: { note: ManagedNote; props: Props; cleared: boolean }[];
	creates: { path: string; item: MediaItem; props: Props }[];
}

async function planNotes(
	app: App, settings: MdblistSettings, items: MediaItem[], root: string, signal: AbortSignal,
	formatName: (item: MediaItem) => string,
): Promise<SyncPlan> {
	const result: SyncResult = {
		total: items.length, created: 0, updated: 0, cleared: 0, unchanged: 0, missingTitle: 0, skipped: 0,
	};
	const updates: SyncPlan["updates"] = [];
	const creates: SyncPlan["creates"] = [];
	// Only the sync folder is read: notes are matched and created there, nowhere else.
	const folderFiles = filesInFolder(app, root);
	// Desktop file systems are usually case-insensitive while vault lookups are not,
	// so `Dune.md` must not be planned next to an existing `dune.md`.
	const takenPaths = new Set(folderFiles.map((file) => file.path.toLowerCase()));
	const notes = await indexNotes(app, folderFiles, signal);
	const byAlias = new Map<string, Set<ManagedNote>>();
	for (const note of notes) {
		for (const key of noteAliases(note.frontmatter)) {
			const owners = byAlias.get(key) ?? new Set<ManagedNote>();
			owners.add(note);
			byAlias.set(key, owners);
		}
	}

	const matched = new Set<ManagedNote>();
	for (const item of items) {
		const candidates = new Set(aliases(item.type, item).flatMap((key) => [...byAlias.get(key) ?? []]));
		const props = { ...staticProps(item), ...dynamicProps(item, settings) };

		if (candidates.size > 1) {
			// Several notes claim this title: updating one would be arbitrary, and
			// leaving them unmatched would clear their source properties.
			for (const note of candidates) matched.add(note);
			result.skipped++;
			continue;
		}
		const [note] = candidates;
		if (note) {
			matched.add(note);
			if (propsChanged(note.frontmatter, props)) updates.push({ note, props, cleared: false });
			else result.unchanged++;
			continue;
		}

		if (!item.title) {
			result.missingTitle++;
			continue;
		}
		const path = newNotePath(settings, root, item, formatName(item), takenPaths);
		if (!path) {
			result.skipped++;
			continue;
		}
		takenPaths.add(path.toLowerCase());
		creates.push({ path, item, props });
	}

	const cleared: MediaItem = { type: "movie", title: "", lists: [], watchlist: false, watched: false };
	const clearedProps = dynamicProps(cleared, settings);
	for (const note of notes) {
		if (!matched.has(note) && propsChanged(note.frontmatter, clearedProps)) {
			updates.push({ note, props: clearedProps, cleared: true });
		}
	}
	result.cleared = updates.filter((update) => update.cleared).length;
	result.updated = updates.length - result.cleared;
	result.created = creates.length;
	return { result, updates, creates };
}

async function applyPlan(app: App, plan: SyncPlan, root: string, signal: AbortSignal): Promise<SyncResult> {
	const result = { ...plan.result, created: 0, updated: 0, cleared: 0 };
	for (const { note, props, cleared } of plan.updates) {
		signal.throwIfAborted();
		if (!inSyncFolder(note.file.path, root) || app.vault.getFileByPath(note.file.path) !== note.file) {
			result.skipped++;
			continue;
		}
		let changed = false;
		let matched = false;
		await app.fileManager.processFrontMatter(note.file, (frontmatter: Frontmatter) => {
			signal.throwIfAborted();
			matched = frontmatter[ID_PROP] === note.frontmatter[ID_PROP];
			if (!matched || !propsChanged(frontmatter, props)) return;
			for (const [key, value] of Object.entries(props)) {
				if (value === undefined) continue;
				if (value === null) delete frontmatter[key];
				else frontmatter[key] = value;
			}
			changed = true;
		});
		if (changed && cleared) result.cleared++;
		else if (changed) result.updated++;
		else if (matched) result.unchanged++;
		else result.skipped++;
	}
	for (const { path, item, props } of plan.creates) {
		signal.throwIfAborted();
		const lastSlash = path.lastIndexOf("/");
		if (lastSlash !== -1) await ensureFolder(app, path.slice(0, lastSlash), signal);
		signal.throwIfAborted();
		if (app.vault.getAbstractFileByPath(path)) {
			result.skipped++;
			continue;
		}
		try {
			await app.vault.create(path, noteContent(item, props));
			result.created++;
		} catch {
			// A conflicting file appeared, or the file system rejected the name.
			// Skip this note and keep creating the others.
			result.skipped++;
		}
	}
	return result;
}

function staticProps(item: MediaItem): Props {
	return {
		[ID_PROP]: primaryId(item),
		title: item.title || undefined,
		type: item.type,
		year: item.year,
		imdb_id: item.imdb,
		tmdb_id: item.tmdb,
		tvdb_id: item.tvdb,
		genres: item.genres,
		poster: item.poster,
	};
}

/** Properties owned by a source are only written while that source is enabled. */
function dynamicProps(item: MediaItem, settings: MdblistSettings): Props {
	const props: Props = {};
	if (settings.syncWatchlist) props.watchlist = item.watchlist;
	if (settings.syncLists) props.lists = [...item.lists].sort((a, b) => a.localeCompare(b));
	if (settings.syncWatched) {
		props.watched = item.watched;
		props.watched_at = item.watchedAt ?? null;
	}
	if (settings.syncRatings) {
		props.rating = item.rating ?? null;
		props.rated_at = item.ratedAt ?? null;
	}
	return props;
}

function propsChanged(frontmatter: Frontmatter, props: Props): boolean {
	return Object.entries(props).some(([key, value]) => {
		if (value === undefined) return false;
		if (value === null) return frontmatter[key] !== undefined && frontmatter[key] !== null;
		return JSON.stringify(frontmatter[key]) !== JSON.stringify(value);
	});
}

function noteContent(item: MediaItem, props: Props): string {
	const frontmatter: Props = {};
	for (const [key, value] of Object.entries(props)) {
		if (value !== undefined && value !== null) frontmatter[key] = value;
	}

	const body: string[] = [];
	if (item.poster) body.push(`![poster|300](<${item.poster}>)`);
	if (item.description) body.push(escapeMarkdown(item.description));
	const links: string[] = [];
	if (item.imdb) links.push(`[IMDb](https://www.imdb.com/title/${item.imdb}/)`);
	if (item.tmdb !== undefined) links.push(`[TMDB](https://www.themoviedb.org/${item.type === "movie" ? "movie" : "tv"}/${item.tmdb})`);
	if (links.length > 0) body.push(links.join(" · "));
	return `---\n${stringifyYaml(frontmatter)}---\n\n${body.join("\n\n")}\n`;
}

/** Escapes only the characters that can start Markdown or Obsidian syntax, so the source stays readable. */
function escapeMarkdown(text: string): string {
	return text.replace(/[[\]!#*_`<>|\\~=^%$]/g, "\\$&");
}

/** `takenPaths` holds lowercase vault paths, existing and planned. */
function newNotePath(
	settings: MdblistSettings, root: string, item: MediaItem, name: string, takenPaths: Set<string>,
): string | null {
	const subfolder = settings.organizeByType ? (item.type === "movie" ? "Movies" : "Shows") : "";
	const folder = [root, subfolder].filter((part) => part !== "").join("/");

	const candidates = [name, `${name} [${primaryId(item)}]`];
	for (const candidate of candidates) {
		const path = normalizePath(folder ? `${folder}/${candidate}.md` : `${candidate}.md`);
		if (!takenPaths.has(path.toLowerCase())) return path;
	}
	return null;
}

async function ensureFolder(app: App, folder: string, signal: AbortSignal): Promise<void> {
	let current = "";
	for (const segment of folder.split("/").filter((s) => s !== "")) {
		signal.throwIfAborted();
		current = current ? `${current}/${segment}` : segment;
		const existing = app.vault.getAbstractFileByPath(current);
		if (existing && !(existing instanceof TFolder)) {
			throw new Error("A file is blocking the sync folder. Choose another folder.");
		}
		if (!existing) await app.vault.createFolder(current);
	}
}

function normalizeFolder(folder: string): string {
	const trimmed = folder.trim();
	const normalized = trimmed === "" ? "" : normalizePath(trimmed);
	if (normalized.split("/").some((segment) => segment === "." || segment === "..")) {
		throw new Error("Choose a sync folder inside the vault.");
	}
	return normalized === "/" ? "" : normalized;
}

function inSyncFolder(path: string, root: string): boolean {
	return root === "" || path.startsWith(`${root}/`);
}

/** Files and folders inside the sync folder, without the folder itself. */
function filesInFolder(app: App, root: string): TAbstractFile[] {
	const folder = root === "" ? app.vault.getRoot() : app.vault.getFolderByPath(root);
	if (!folder) return [];
	const files: TAbstractFile[] = [];
	Vault.recurseChildren(folder, (file) => {
		if (file !== folder) files.push(file);
	});
	return files;
}

/** Notes previously created by the plugin, recognized by their `mdblist_id` property. */
async function indexNotes(app: App, files: TAbstractFile[], signal: AbortSignal): Promise<ManagedNote[]> {
	const notes: ManagedNote[] = [];
	for (const file of files) {
		signal.throwIfAborted();
		if (!(file instanceof TFile) || file.extension !== "md") continue;
		const frontmatter = await readFrontmatter(app, file);
		if (frontmatter && frontmatter[ID_PROP] !== undefined && frontmatter[ID_PROP] !== null) {
			notes.push({ file, frontmatter });
		}
	}
	return notes;
}

async function readFrontmatter(app: App, file: TFile): Promise<Frontmatter | null> {
	const cache = app.metadataCache.getFileCache(file);
	if (cache) return cache.frontmatter ?? null;

	// Not indexed yet (e.g. created seconds ago by a previous sync): parse it ourselves.
	const info = getFrontMatterInfo(await app.vault.cachedRead(file));
	if (!info.exists) return null;
	try {
		const parsed: unknown = parseYaml(info.frontmatter);
		return typeof parsed === "object" && parsed !== null ? (parsed as Frontmatter) : null;
	} catch {
		return null;
	}
}

function noteAliases(frontmatter: Frontmatter): string[] {
	const type = frontmatter.type === "show" ? "show" : "movie";
	const number = (value: unknown) => (typeof value === "number" ? value : undefined);
	return [
		String(frontmatter[ID_PROP]),
		...aliases(type, {
			imdb: typeof frontmatter.imdb_id === "string" ? frontmatter.imdb_id : undefined,
			tmdb: number(frontmatter.tmdb_id),
			tvdb: number(frontmatter.tvdb_id),
		}),
	];
}

export function summarize(result: SyncResult): string {
	const parts = [`${result.total} items`, `${result.created} created`, `${result.updated} updated`];
	if (result.cleared > 0) parts.push(`${result.cleared} no longer in sources`);
	if (result.missingTitle > 0) parts.push(`${result.missingTitle} skipped (missing title)`);
	if (result.skipped > 0) parts.push(`${result.skipped} skipped (note conflict)`);
	return parts.join(", ");
}
