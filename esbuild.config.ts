import esbuild from "esbuild";
import { builtinModules } from "node:module";
import { readFileSync } from "node:fs";

const prod = process.argv[2] === "production";
const liquidLicense = readFileSync(new URL("./node_modules/liquidjs/LICENSE", import.meta.url), "utf8").trim();

const context = await esbuild.context({
	entryPoints: ["src/main.ts"],
	bundle: true,
	external: [
		"obsidian",
		"electron",
		"@codemirror/*",
		"@lezer/*",
		...builtinModules,
	],
	format: "cjs",
	banner: { js: `/*! LiquidJS\n${liquidLicense}\n*/` },
	target: "es2021",
	logLevel: "info",
	sourcemap: prod ? false : "inline",
	treeShaking: true,
	minify: prod,
	outfile: "main.js",
});

if (prod) {
	await context.rebuild();
	process.exit(0);
} else {
	await context.watch();
}
