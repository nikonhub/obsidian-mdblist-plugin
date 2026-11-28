import { Liquid } from "liquidjs";
import { primaryId } from "./media.ts";
import type { MediaItem } from "./media.ts";

// eslint-disable-next-line no-control-regex -- control characters are invalid in file names.
const ILLEGAL_FILENAME_CHARS = /[\u0000-\u001f\u007f\\/:*?"<>|#^[\]]/g;

export function compileFileName(template: string): (item: MediaItem) => string {
	const liquid = new Liquid({ strictFilters: true, ownPropertyOnly: true });
	// Filename expressions only need filters. Tags can perform file lookups or loops.
	for (const tag of Object.keys(liquid.tags)) delete liquid.tags[tag];

	const parsed = liquid.parse(template);
	return (item) => {
		const { title, year, type, imdb } = item;
		const rendered = String(liquid.renderSync(parsed, { title, year, type, imdb }));
		const name = rendered
			.replace(/\(\s*\)|\[\s*\]/g, "")
			.replace(ILLEGAL_FILENAME_CHARS, " ")
			.replace(/\s+/g, " ")
			.trim()
			// Obsidian cannot open files starting with a dot or ending with one.
			.replace(/^\.+|\.+$/g, "");
		return name || primaryId(item);
	};
}
