import assert from "node:assert/strict";
import { test } from "node:test";
import { ItemCollection, parseItem } from "./media.ts";

const listMovie = {
	id: 917496,
	title: "Beetlejuice Beetlejuice",
	imdb_id: "tt2049403",
	tvdb_id: null,
	ids: { mdblist: "m917496", imdb: "tt2049403", tmdb: 917496, tvdb: null },
	mediatype: "movie",
	release_year: 2024,
};

test("parses a flat list item", () => {
	const item = parseItem(listMovie, "movie");
	assert.equal(item?.imdb, "tt2049403");
	assert.equal(item?.tmdb, 917496);
	assert.equal(item?.tvdb, undefined);
	assert.equal(item?.year, 2024);
});

test("parses a list item without an ids object", () => {
	const item = parseItem({ id: 258902, title: "English Teacher", imdb_id: "tt20782190", tvdb_id: 421968 }, "show");
	assert.deepEqual([item?.imdb, item?.tmdb, item?.tvdb], ["tt20782190", 258902, 421968]);
});

test("parses a nested sync item", () => {
	const item = parseItem(
		{ watched_at: "2025-10-21T12:00:00Z", movie: { title: "Beetlejuice Beetlejuice", ids: { imdb: "tt2049403", tmdb: 917496 } } },
		"movie",
	);
	assert.equal(item?.title, "Beetlejuice Beetlejuice");
	assert.equal(item?.watchedAt, "2025-10-21");
});

test("rejects items without any id", () => {
	assert.equal(parseItem({ title: "Nope" }, "movie"), null);
	assert.equal(parseItem(null, "movie"), null);
});

test("only accepts HTTPS posters without embedded credentials", () => {
	assert.equal(parseItem({ id: 1, poster: "/movie.jpg" }, "movie")?.poster, "https://image.tmdb.org/t/p/w780/movie.jpg");
	for (const poster of ["https://key@images.example/movie.jpg", "file:///private/movie.jpg", "javascript:noop()"]) {
		assert.equal(parseItem({ id: 1, poster }, "movie")?.poster, undefined);
	}
});

test("merges the same title across sources", () => {
	const collection = new ItemCollection();
	const fromList = collection.upsert(listMovie, "movie");
	const fromRatings = collection.upsert({ rating: 8, rated_at: "2025-10-21T14:00:00Z", movie: { ids: { tmdb: 917496 } } }, "movie");
	assert.equal(fromList, fromRatings);
	assert.equal(collection.items.length, 1);
	assert.equal(collection.items[0]?.rating, 8);
	assert.equal(collection.items[0]?.title, "Beetlejuice Beetlejuice");
});

test("keeps a movie and a show with the same tmdb id apart", () => {
	const collection = new ItemCollection();
	collection.upsert({ id: 1, title: "A" }, "movie");
	collection.upsert({ id: 1, title: "B" }, "show");
	assert.equal(collection.items.length, 2);
});

test("an item carrying both ids merges entries first seen under each id", () => {
	const collection = new ItemCollection();
	collection.upsert({ movie: { title: "Dune", ids: { imdb: "tt1160419" } } }, "movie")?.lists.push("Sci-fi");
	const tmdbOnly = collection.upsert({ movie: { ids: { tmdb: 438631 } } }, "movie");
	assert.ok(tmdbOnly);
	tmdbOnly.watchlist = true;
	assert.equal(collection.items.length, 2);
	const merged = collection.upsert({ movie: { ids: { imdb: "tt1160419", tmdb: 438631 } } }, "movie");
	assert.equal(collection.items.length, 1);
	assert.equal(collection.items[0], merged);
	assert.deepEqual([merged?.title, merged?.lists, merged?.watchlist], ["Dune", ["Sci-fi"], true]);
	assert.equal(collection.upsert({ movie: { ids: { tmdb: 438631 } } }, "movie"), merged);
});

test("upgrades TMDB poster thumbnails to a sharper size", () => {
	const poster = (value: string) => parseItem({ ...listMovie, poster: value }, "movie")?.poster;
	assert.equal(poster("https://image.tmdb.org/t/p/w200/abc.jpg"), "https://image.tmdb.org/t/p/w780/abc.jpg");
	assert.equal(poster("https://image.tmdb.org/t/p/original/abc.jpg"), "https://image.tmdb.org/t/p/w780/abc.jpg");
	assert.equal(poster("/abc.jpg"), "https://image.tmdb.org/t/p/w780/abc.jpg");
	assert.equal(poster("https://images.example/t/p/w200/abc.jpg"), "https://images.example/t/p/w200/abc.jpg");
	assert.equal(poster("http://image.tmdb.org/t/p/w200/abc.jpg"), undefined);
});

test("reads genres from the singular `genre` field of list items", () => {
	const item = parseItem({ ...listMovie, genre: ["comedy", "drama", "biography"] }, "movie");
	assert.deepEqual(item?.genres, ["comedy", "drama", "biography"]);
});
