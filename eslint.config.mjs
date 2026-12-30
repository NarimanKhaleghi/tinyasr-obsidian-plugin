import js from "@eslint/js";
import ts from "typescript-eslint";
import globals from "globals";
import obsidian from "eslint-plugin-obsidianmd";

export default ts.config(
	{ ignores: ["main.js", "src/generated/**", "node_modules/**", ".upstream-cache/**", "poc/**"] },
	js.configs.recommended,
	...ts.configs.recommended,
	{
		files: ["src/**/*.ts"],
		languageOptions: { globals: { ...globals.browser, ...globals.worker } },
		plugins: { obsidian },
		rules: {
			...obsidian.configs.recommended.rules,
			"@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
			"@typescript-eslint/consistent-type-imports": "error",
			"no-restricted-properties": [
				"error",
				{ property: "innerHTML", message: "ASR output is untrusted; use setText/createEl (spec §11.3)." },
				{ property: "outerHTML", message: "ASR output is untrusted; use setText/createEl (spec §11.3)." },
				{ property: "insertAdjacentHTML", message: "ASR output is untrusted; use setText/createEl (spec §11.3)." },
			],
			"no-restricted-imports": [
				"error",
				{
					paths: [
						{ name: "electron", message: "Desktop-only; the plugin must run on mobile (spec §4.1)." },
						{ name: "fs", message: "Node API; use Vault APIs (spec §4.1)." },
						{ name: "path", message: "Node API; use Vault APIs (spec §4.1)." },
						{ name: "child_process", message: "Node API (spec §4.1)." },
						{ name: "os", message: "Node API (spec §4.1)." },
					],
					patterns: [{ regex: "^node:", message: "Node API; the plugin must run on mobile (spec §4.1)." }],
				},
			],
		},
	},
	{
		files: ["tests/**/*.ts", "tests/**/*.mjs", "tests/**/*.js", "scripts/**/*.mjs", "*.mjs"],
		languageOptions: { globals: { ...globals.node, ...globals.browser } },
		rules: {
			"@typescript-eslint/no-require-imports": "off",
		},
	},
	{
		files: ["docs/**/*.js"],
		languageOptions: { globals: { ...globals.browser } },
		rules: {
			"no-empty": ["error", { allowEmptyCatch: true }],
		},
	},
);
