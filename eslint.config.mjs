import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
	globalIgnores(["node_modules", "main.js", "esbuild.config.mjs", "version-bump.mjs"]),
	...obsidianmd.configs.recommended,
	{
		languageOptions: {
			parserOptions: {
				projectService: {
					allowDefaultProject: ["eslint.config.mjs"],
				},
			},
		},
	},
	{
		// The plugin runs on mobile. TypeScript cannot catch Node globals because
		// LiquidJS's type declarations load @types/node for the whole program.
		files: ["src/**/*.ts"],
		ignores: ["src/**/*.test.ts"],
		rules: {
			"obsidianmd/no-nodejs-modules": "error",
			"no-restricted-globals": ["error",
				...["process", "Buffer", "global", "require", "module", "exports", "__dirname", "__filename", "setImmediate"]
					.map((name) => ({ name, message: "Node.js globals are not available on mobile." })),
			],
		},
	},
	{
		// node:test returns a promise from test(); the runner tracks it.
		files: ["src/**/*.test.ts"],
		rules: {
			"@typescript-eslint/no-floating-promises": "off",
		},
	},
]);
