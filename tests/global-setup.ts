/**
 * Vitest global setup: makes sure the audio fixture exists (downloading it once with a SHA-256 check) before the
 * WAV unit test and the engine integration tests run. The fixture is not committed to the repository.
 */
import { ensureFixture } from "../scripts/fetch-fixture.mjs";

export async function setup(): Promise<void> {
	await ensureFixture();
}
