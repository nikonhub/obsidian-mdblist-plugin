import assert from "node:assert/strict";
import { test } from "node:test";
import { compileFileName } from "./filename.ts";
import type { MediaItem } from "./media.ts";

const movie = {
	type: "movie", title: "Face/Off", year: 1997, imdb: "tt1", lists: [], watchlist: false, watched: false,
} satisfies MediaItem;

test("expands plain placeholders and keeps filename cleanup and ID fallbacks", () => {
	const format = compileFileName("{{ title }} ({{year}}) [{{type}}] {{imdb}}");
	assert.equal(format(movie), "Face Off (1997) movie tt1");
	assert.equal(compileFileName("{{title}} ({{year}})")({ ...movie, title: "What If...?", year: undefined }), "What If");
	assert.equal(compileFileName("{{title}}")({ ...movie, title: "???" }), "tt1");
	assert.equal(compileFileName("{{title}}")({ ...movie, title: "???", imdb: undefined, tmdb: 5 }), "movie-tmdb-5");
});

test("chains filters in order and sanitizes the result", () => {
	const format = compileFileName('{{ title | strip | downcase | replace: "a", "/" | upcase }} ({{year}})');
	assert.equal(format({ ...movie, title: "  Aha  " }), "H (1997)");
	assert.equal(compileFileName('{{title | replace: "/", "\0"}}')(movie), "Face Off");
	assert.equal(compileFileName("{{title | downcase | remove: '/' | append: '-edition'}}")(movie), "faceoff-edition");
});

test("treats replacement arguments and media text literally", () => {
	const format = compileFileName(String.raw`{{title | replace: "|}}", "$&" | replace: "\"", ""}} {{type|upcase}}`);
	assert.equal(format({ ...movie, title: 'a|}}"b|}}.{{year}}' }), "a$&b$&.{{year}} MOVIE");
});

test("supports native Liquid filters for file names", () => {
	const cases = [
		["{{title | downcase | slugify: 'latin'}}", "Été à Paris", "ete-a-paris"],
		["{{title | capitalize}}", "bACK TO THE FUTURE", "Back to the future"],
		["{{title | normalize_whitespace | replace: ' ', '_'}}", "A \t B", "A_B"],
		["{{title | replace_first: '_', '-'}}", "A_B_C", "A-B_C"],
		["{{title | remove_first: '_'}}", "A_B_C", "AB_C"],
		["{{title | prepend: 'Movie - ' | append: '-edition'}}", "Arrival", "Movie - Arrival-edition"],
		["{{title | truncate: 4, ''}}", "Arrival", "Arri"],
		["{{title | truncatewords: 2, ''}}", "Back to the Future", "Back to"],
		["{{title | split: ' ' | sort | join: '_'}}", "Zulu Alpha", "Alpha_Zulu"],
	] as const;
	for (const [template, title, expected] of cases) {
		assert.equal(compileFileName(template)({ ...movie, title }), expected, template);
	}
	assert.equal(compileFileName("{{title}} ({{year | default: 'undated'}})")({ ...movie, year: undefined }), "Face Off (undated)");
});

test("reports Liquid syntax errors and rejects tags", () => {
	assert.throws(() => compileFileName("{{title|downcas}}"), /undefined filter: downcas/);
	assert.throws(() => compileFileName('{{title|replace("a", "b")}}'), /expected ":" after filter name/);
	assert.throws(() => compileFileName("{{title|downcase"), /not closed/);
	assert.throws(() => compileFileName('{% include "other" %}'), /tag "include" not found/);
});
