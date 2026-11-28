// Pure data helpers: no Obsidian imports here so this file can be unit tested.

export type MediaType = "movie" | "show";

export interface MediaIds {
	imdb?: string;
	tmdb?: number;
	tvdb?: number;
	mdblist?: string;
}

export interface MediaItem extends MediaIds {
	type: MediaType;
	title: string;
	year?: number;
	genres?: string[];
	poster?: string;
	description?: string;
	lists: string[];
	watchlist: boolean;
	watched: boolean;
	watchedAt?: string;
	rating?: number;
	ratedAt?: string;
}

type Raw = Record<string, unknown>;

const TMDB_IMAGE_HOST = "image.tmdb.org";
// Notes show posters 300px wide, so w780 stays sharp on high-density screens
// without the multi-megabyte downloads of `original`.
const TMDB_POSTER_SIZE = "w780";

function isRecord(value: unknown): value is Raw {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function num(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
	return undefined;
}

/** `2025-10-21T12:00:00Z` -> `2025-10-21`, so Obsidian treats it as a date property. */
function day(value: unknown): string | undefined {
	const match = str(value)?.match(/^\d{4}-\d{2}-\d{2}/);
	return match?.[0];
}

function genres(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const names = value
		.map((g) => (isRecord(g) ? str(g.name) ?? str(g.title) ?? str(g.slug) : str(g)))
		.filter((g): g is string => g !== undefined);
	return names.length > 0 ? names : undefined;
}

function poster(value: unknown): string | undefined {
	const input = str(value);
	if (!input) return undefined;
	try {
		const url = new URL(input.startsWith("/") ? `https://${TMDB_IMAGE_HOST}/t/p/${TMDB_POSTER_SIZE}${input}` : input);
		if (url.protocol !== "https:" || url.username || url.password) return undefined;
		// MDBList returns small TMDB thumbnails (w200), which look blurry in notes.
		if (url.hostname === TMDB_IMAGE_HOST) {
			url.pathname = url.pathname.replace(/^\/t\/p\/(?:w\d+|original)\//, `/t/p/${TMDB_POSTER_SIZE}/`);
		}
		return url.href;
	} catch {
		return undefined;
	}
	return undefined;
}

/**
 * Normalizes an API item. List endpoints return flat objects, sync endpoints
 * nest the media under a `movie` / `show` key, so both shapes are accepted.
 */
export function parseItem(raw: unknown, type: MediaType): Partial<MediaItem> & { type: MediaType } | null {
	if (!isRecord(raw)) return null;
	const nested = isRecord(raw[type]) ? raw[type] : undefined;
	const inner = nested ?? raw;
	const ids: Raw = {
		...(isRecord(raw.ids) ? raw.ids : {}),
		...(isRecord(inner.ids) ? inner.ids : {}),
	};

	const parsed = {
		type,
		title: str(inner.title),
		year: num(inner.release_year) ?? num(inner.year),
		imdb: [str(ids.imdb), str(inner.imdb_id)].find((id) => id !== undefined && /^tt\d+$/.test(id)),
		// On flat list items the top-level `id` is the TMDB id.
		tmdb: num(ids.tmdb) ?? (nested ? undefined : num(inner.id)),
		tvdb: num(ids.tvdb) ?? num(inner.tvdb_id),
		mdblist: typeof ids.mdblist === "string" && /^[a-z0-9_-]+$/i.test(ids.mdblist) ? ids.mdblist : undefined,
		// List items name the field `genre`, other endpoints `genres`.
		genres: genres(inner.genres) ?? genres(inner.genre),
		poster: poster(inner.poster),
		description: str(inner.description),
		watchedAt: day(raw.last_watched_at) ?? day(raw.watched_at),
		rating: num(raw.rating),
		ratedAt: day(raw.rated_at),
	};
	return aliases(type, parsed).length > 0 ? parsed : null;
}

/** Every key under which an item can be recognized, most stable first. */
export function aliases(type: MediaType, ids: MediaIds): string[] {
	const out: string[] = [];
	if (ids.imdb) out.push(ids.imdb);
	if (ids.tmdb !== undefined) out.push(`${type}-tmdb-${ids.tmdb}`);
	if (ids.tvdb !== undefined) out.push(`${type}-tvdb-${ids.tvdb}`);
	if (ids.mdblist) out.push(`mdblist-${ids.mdblist}`);
	return out;
}

export function primaryId(item: MediaIds & { type: MediaType }): string {
	return aliases(item.type, item)[0] ?? "";
}

/** Merges the same title coming from several sources (watchlist, lists, history, ratings). */
export class ItemCollection {
	readonly items: MediaItem[] = [];
	private byAlias = new Map<string, MediaItem>();

	upsert(raw: unknown, type: MediaType): MediaItem | null {
		const parsed = parseItem(raw, type);
		if (!parsed) return null;

		// An item can bridge entries seen earlier under different ids (one with only an
		// IMDb id, another with only a TMDB id): fold them all into the first one.
		const matches = [...new Set(aliases(type, parsed).map((k) => this.byAlias.get(k)).filter((i) => i !== undefined))];
		let [item] = matches;
		if (!item) {
			item = { type, title: "", lists: [], watchlist: false, watched: false };
			this.items.push(item);
		}
		for (const other of matches.slice(1)) {
			mergeInto(item, other);
			this.items.splice(this.items.indexOf(other), 1);
			for (const key of aliases(type, other)) this.byAlias.set(key, item);
		}
		fillMissing(item, parsed);
		for (const key of aliases(type, item)) this.byAlias.set(key, item);
		return item;
	}
}

/** Copies fields `target` does not have yet. */
function fillMissing(target: MediaItem, source: Partial<MediaItem>): void {
	const raw = target as unknown as Raw;
	for (const [key, value] of Object.entries(source)) {
		if (value !== undefined && (raw[key] === undefined || raw[key] === "")) raw[key] = value;
	}
}

function mergeInto(target: MediaItem, source: MediaItem): void {
	const { lists, watchlist, watched, ...rest } = source;
	fillMissing(target, rest);
	for (const list of lists) if (!target.lists.includes(list)) target.lists.push(list);
	target.watchlist ||= watchlist;
	target.watched ||= watched;
}
