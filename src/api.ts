import type { RequestUrlParam, RequestUrlResponse } from "obsidian";

const BASE_URL = "https://api.mdblist.com";
const PAGE_SIZE = 1000;
const MAX_PAGES = 200;

export interface UserInfo {
	username?: string;
	name?: string;
	plan?: string;
	api_requests?: number;
	api_requests_count?: number;
	rate_limit?: number;
	rate_limit_remaining?: number;
}

export interface UserList {
	id: number;
	name: string;
	slug?: string;
	items?: number;
}

export interface Buckets {
	movies: unknown[];
	shows: unknown[];
}

type Params = Record<string, string | number | undefined>;
type Request = (options: RequestUrlParam) => Promise<Pick<RequestUrlResponse, "status" | "text" | "headers">>;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isArray(value: unknown): value is unknown[] {
	return Array.isArray(value);
}

function isUserList(value: unknown): value is UserList {
	return isRecord(value) && typeof value.id === "number" && Number.isSafeInteger(value.id)
		&& typeof value.name === "string";
}

function invalidResponse(path: string): Error {
	return new Error(`MDBList returned an invalid response for ${path}.`);
}

function incompletePagination(path: string): Error {
	return new Error(`MDBList pagination did not complete for ${path}.`);
}

export class MdblistApi {
	private readonly apiKey: string;
	private readonly request: Request;

	constructor(apiKey: string, request: Request) {
		this.apiKey = apiKey;
		this.request = request;
	}

	async getUser(): Promise<UserInfo> {
		const path = "/user";
		const { json } = await this.get(path);
		if (!isRecord(json) || (typeof json.username !== "string" && typeof json.name !== "string")) {
			throw invalidResponse(path);
		}
		return {
			username: typeof json.username === "string" ? json.username : undefined,
			name: typeof json.name === "string" ? json.name : undefined,
			api_requests: typeof json.api_requests === "number" ? json.api_requests : undefined,
			api_requests_count: typeof json.api_requests_count === "number" ? json.api_requests_count : undefined,
		};
	}

	async getLists(): Promise<UserList[]> {
		const path = "/lists/user";
		const { json } = await this.get(path);
		if (!Array.isArray(json) || !json.every(isUserList)) throw invalidResponse(path);
		return json;
	}

	getWatchlist(params: Params): Promise<Buckets> {
		return this.getBuckets("/watchlist/items", params);
	}

	getListItems(listId: number, params: Params): Promise<Buckets> {
		return this.getBuckets(`/lists/${listId}/items`, params);
	}

	getWatched(): Promise<Buckets> {
		return this.getBuckets("/sync/watched", {});
	}

	getRatings(): Promise<Buckets> {
		return this.getBuckets("/sync/ratings", {});
	}

	private async getBuckets(path: string, params: Params): Promise<Buckets> {
		const out: Buckets = { movies: [], shows: [] };
		const seenCursors = new Set<string>();
		let page: Params = {};
		let fetched = 0;
		let expectedTotal: number | undefined;

		for (let i = 0; i < MAX_PAGES; i++) {
			const { json, headers } = await this.get(path, { ...params, limit: PAGE_SIZE, ...page });
			if (!isRecord(json) || !isArray(json.movies) || !isArray(json.shows)) {
				throw invalidResponse(path);
			}
			const { movies, shows, seasons, episodes, pagination } = json;
			if ((seasons !== undefined && !Array.isArray(seasons))
				|| (episodes !== undefined && !Array.isArray(episodes))
				|| (pagination !== undefined && !isRecord(pagination))) {
				throw invalidResponse(path);
			}
			const count = movies.length + shows.length + (seasons?.length ?? 0) + (episodes?.length ?? 0);
			fetched += count;
			out.movies.push(...movies);
			out.shows.push(...shows);

			const hasCursorField = (pagination !== undefined && "next_cursor" in pagination) || "next_cursor" in json;
			const cursor = pagination && "next_cursor" in pagination ? pagination.next_cursor : json.next_cursor;
			const total = pagination?.total;
			if ((cursor != null && (typeof cursor !== "string" || cursor.trim() === ""))
				|| (total !== undefined && (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0))) {
				throw invalidResponse(path);
			}
			if (typeof total === "number") {
				if (expectedTotal !== undefined && expectedTotal !== total) throw incompletePagination(path);
				expectedTotal = total;
			}
			if (expectedTotal !== undefined && fetched > expectedTotal) throw incompletePagination(path);
			const more = headers["x-has-more"]?.toLowerCase();
			if (more !== undefined && more !== "true" && more !== "false") throw invalidResponse(path);
			if (typeof cursor === "string") {
				if (seenCursors.has(cursor) || count === 0 || more === "false") throw incompletePagination(path);
				seenCursors.add(cursor);
				page = { cursor };
			} else if (more === "true" || (expectedTotal !== undefined && fetched < expectedTotal)) {
				// Offset is supported by legacy responses. Never switch modes halfway through a cursor scan.
				if (hasCursorField || page.cursor !== undefined || count === 0 || more === "false") {
					throw incompletePagination(path);
				}
				page = { offset: fetched };
			} else {
				return out;
			}
		}
		throw incompletePagination(path);
	}

	private async get(path: string, params: Params = {}): Promise<{ json: unknown; headers: Record<string, string> }> {
		const query = new URLSearchParams({ apikey: this.apiKey });
		for (const [key, value] of Object.entries(params)) {
			if (value !== undefined && value !== "") query.set(key, String(value));
		}

		let response: Awaited<ReturnType<Request>>;
		try {
			response = await this.request({ url: `${BASE_URL}${path}?${query}`, method: "GET", throw: false });
		} catch {
			throw new Error("Could not reach MDBList. Check your connection and try again.");
		}
		const headers: Record<string, string> = {};
		for (const [key, value] of Object.entries(response.headers ?? {})) headers[key.toLowerCase()] = value;
		if (response.status < 200 || response.status >= 300) {
			throw new Error(errorMessage(response.status, headers));
		}

		try {
			const json: unknown = JSON.parse(response.text);
			return { json, headers };
		} catch {
			throw invalidResponse(path);
		}
	}
}

function errorMessage(status: number, headers: Record<string, string>): string {
	if (status === 401 || status === 403) return "MDBList denied access. Check your API key and account permissions.";
	if (status === 429) {
		const retry = Number(headers["retry-after"]);
		const wait = Number.isFinite(retry) && retry > 0 ? ` Retry in ${Math.ceil(retry / 60)} min.` : "";
		return `MDBList rate limit exceeded.${wait}`;
	}
	return `MDBList API returned HTTP ${status}.`;
}
