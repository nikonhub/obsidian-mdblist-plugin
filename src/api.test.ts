import assert from "node:assert/strict";
import test from "node:test";
import { MdblistApi } from "./api.ts";

const empty = { movies: [], shows: [] };
const oneMovie = { ...empty, movies: [{ id: 1 }] };

test("accepts an explicitly empty result and rejects an invalid page or list", async () => {
	const api = (body: unknown) => new MdblistApi("test", async () => ({
		status: 200, headers: {}, text: JSON.stringify(body),
	}));
	assert.deepEqual(await api(empty).getWatchlist({}), empty);
	for (const body of [{}, { ...empty, shows: null }, { ...empty, pagination: { next_cursor: 42 } }]) {
		await assert.rejects(api(body).getWatchlist({}), /invalid response/);
	}
	await assert.rejects(api([{ id: 1, name: "A" }, {}]).getLists(), /invalid response/);

	const invalidJson = new MdblistApi("test", async () => ({ status: 200, headers: {}, text: "<html>" }));
	await assert.rejects(invalidJson.getWatchlist({}), /invalid response/);
});

test("accumulates cursor pages through the terminal result", async () => {
	const api = new MdblistApi("test", async ({ url }) => ({
		status: 200,
		headers: {},
		text: JSON.stringify(new URL(url).searchParams.has("cursor")
			? { ...empty, shows: [{ id: 2 }], pagination: { next_cursor: null, total: 2 } }
			: { ...oneMovie, pagination: { next_cursor: "second", total: 2 } }),
	}));
	assert.deepEqual(await api.getWatchlist({}), { movies: [{ id: 1 }], shows: [{ id: 2 }] });
});

test("rejects repeated cursors and a page budget exhausted before completion", async () => {
	for (const repeated of [true, false]) {
		let pages = 0;
		const api = new MdblistApi("test", async () => ({
			status: 200,
			headers: {},
			text: JSON.stringify({ ...oneMovie, pagination: { next_cursor: String(repeated ? 1 : ++pages) } }),
		}));
		await assert.rejects(api.getWatched(), /pagination did not complete/);
	}
});

test("rejects a terminal page that does not account for an earlier reported total", async () => {
	const api = new MdblistApi("test", async ({ url }) => ({
		status: 200,
		headers: {},
		text: JSON.stringify(new URL(url).searchParams.has("cursor")
			? { ...empty, pagination: { next_cursor: null } }
			: { ...oneMovie, pagination: { next_cursor: "second", total: 2 } }),
	}));
	await assert.rejects(api.getWatchlist({}), /pagination did not complete/);
});

test("advances legacy offsets across pages containing only episodes", async () => {
	const offsets: (string | null)[] = [];
	const api = new MdblistApi("test", async ({ url }) => {
		const offset = new URL(url).searchParams.get("offset");
		offsets.push(offset);
		const headers: Record<string, string> = {};
		if (offset === null) headers["X-Has-More"] = "true";
		return {
			status: 200,
			headers,
			text: JSON.stringify(offset === null ? { ...empty, episodes: [{ id: 1 }] } : oneMovie),
		};
	});
	assert.deepEqual(await api.getRatings(), oneMovie);
	assert.deepEqual(offsets, [null, "1"]);
});

test("reports transport and HTTP failures without exposing request URLs or response bodies", async () => {
	const offline = new MdblistApi("secret", async ({ url }) => { throw new Error(url); });
	await assert.rejects(offline.getUser(), { message: "Could not reach MDBList. Check your connection and try again." });
	const limited = new MdblistApi("secret", async () => ({
		status: 429, headers: { "Retry-After": "90" }, text: JSON.stringify({ error: "secret" }),
	}));
	await assert.rejects(limited.getUser(), { message: "MDBList rate limit exceeded. Retry in 2 min." });
});
