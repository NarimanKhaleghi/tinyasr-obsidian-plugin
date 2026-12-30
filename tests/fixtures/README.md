# Test fixtures

| File | Source | License / terms | Use |
|---|---|---|---|
| `harvard-osr_us_000_0010_8k.wav` | Open Speech Repository, "Harvard Sentences", `OSR_us_000_0010_8k.wav` — https://www.voiptroubleshooter.com/open_speech/american/OSR_us_000_0010_8k.wav | The Open Speech Repository publishes these recordings for free use in testing. | English smoke test: 33.6 s, 8 kHz mono 16-bit PCM (also exercises upsampling to 16 kHz). |

Reference transcript (Harvard sentences 1–10 of set 000-0010):

> The birch canoe slid on the smooth planks. Glue the sheet to the dark blue background. It's easy to tell the depth of a well. These days a chicken leg is a rare dish. Rice is often served in round bowls. The juice of lemons makes fine punch. The box was thrown beside the parked truck. The hogs were fed chopped corn and garbage. Four hours of steady work faced us. A large size in stockings is hard to sell.

The WAV is **not committed to git**: run `node scripts/fetch-fixture.mjs` (or `npm run fixture`) to download it once; Vitest's global setup and the browser harness do this automatically and verify the SHA-256 `a4bf9bec…`.

Do not add personal recordings, names or private content here. Synthetic tones for unit tests are generated in code.
