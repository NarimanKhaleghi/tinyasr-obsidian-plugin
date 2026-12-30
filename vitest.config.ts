import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
	resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
	test: {
		globalSetup: ["tests/global-setup.ts"],
		include: ["tests/**/*.test.ts"],
		environment: "node",
		testTimeout: 120_000,
		// Integration tests that need the pinned upstream clone set TINYASR_UPSTREAM; skip when absent.
		env: { TINYASR_UPSTREAM: process.env.TINYASR_UPSTREAM ?? "" },
	},
});
