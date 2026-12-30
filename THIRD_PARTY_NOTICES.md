# Third-party notices

This plugin distributes and/or downloads third-party work. The plugin's own source code is MIT-licensed (see `LICENSE`), but the MIT license does **not** apply to third-party materials listed below; those materials remain under their own licenses.

Everything below was verified at the pinned upstream commit on 2026-12-30 and is re-verified by `scripts/verify-assets.mjs` on every CI run.

## TinyASR — library, WebAssembly builds and models

- **Project:** TinyASR — <https://github.com/dkaraush/tinyasr>
- **Author:** Dmytro Karaush (dkaraush); models published by Telegram Messenger (<https://huggingface.co/TelegramMessenger/TinyASR>)
- **Version / commit:** `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` (2026-12-29), engine API/model-file version (ABI) 10
- **License:** Apache License 2.0 (changed from GPL-3.0 on 2026-12-29). Full text: [`licenses/TinyASR-LICENSE`](licenses/TinyASR-LICENSE) (upstream `LICENSE` at the pinned commit, SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`). The full Apache License 2.0 text is also embedded in the generated `main.js` banner so recipients of the distributed binary receive it.
- **What is distributed:** the two unmodified WebAssembly builds are embedded in `main.js` as base64. No Node.js or Electron runtime APIs are used by this plugin.

| File | Bytes | SHA-256 |
|---|---|---|
| `web/tinyasr.wasm` | 885,977 | `feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7` |
| `web/tinyasr-relaxed.wasm` | 881,201 | `02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d` |

- **What is downloaded at run time (not redistributed in this repository's releases):** the model files below, from `raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/…`, each checked against the SHA-256 listed here before use.

| Auxiliary asset | Bytes (gzip) | SHA-256 |
|---|---|---|
| `models/silero_vad.onnx.gz` (Silero VAD v5/v6) | 1,936,861 | `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13` |
| `models/tinylid.bin.gz` (tinylid) | 3,878,012 | `3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79` |
| `models/tinypar.tpar.gz` (tinypar) | 714,848 | `e8b35212b43fd673de7fd86ced813fe44a2b126132a52b1c394d227e04917f4c` |

| Model pack | Bytes (gzip) | SHA-256 | Languages |
|---|---|---|---|
| `models/am.tzf.gz` | 36,730,123 | `51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827` | am |
| `models/ar.tzf.gz` | 31,288,207 | `5fe1ead077de58c3ad899b9ca8f25bf64797872ca8f8a380d41a8ed927e8cbb4` | ar, ar-EG, ar-Levantine, ar-Gulf, ar-IQ, ar-MA, ar-DZ, ar-TN, ar-LY, ar-SD, ar-YE, ar-MR |
| `models/be.tzf.gz` | 36,771,925 | `550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744` | be |
| `models/bg-sr-hr-bs-sl-mk.tzf.gz` | 36,792,926 | `633afa5ce0d5f8395bf340c40d74135e8c688e9039d7a29b2f3793ceb1fe55a9` | bg, sr, sr_latn, hr, bs, sl, mk |
| `models/bn.tzf.gz` | 35,834,382 | `acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791` | bn |
| `models/el.tzf.gz` | 35,845,004 | `d3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361` | el |
| `models/en-es-it-pt.tzf.gz` | 32,201,841 | `7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20` | en, es, it, pt |
| `models/en-fa.tzf.gz` | 30,111,631 | `026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411` | en, fa |
| `models/en-km.tzf.gz` | 30,127,841 | `3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590` | en, km |
| `models/en-ru-uk.tzf.gz` | 33,400,935 | `5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53` | en, ru, uk |
| `models/fa.tzf.gz` | 35,815,700 | `aaec798b1752cac92070a21f76ade1eb5773d118990345006f92891978a81514` | fa |
| `models/fr-de.tzf.gz` | 32,274,593 | `bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226` | fr, de |
| `models/gu-bn-pa-si-or-as.tzf.gz` | 38,290,793 | `5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d` | gu, bn, pa, si, or, as |
| `models/he.tzf.gz` | 37,799,563 | `dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365` | he |
| `models/hi-mr-ur.tzf.gz` | 31,845,599 | `5f537351717b1770462a9d5b5c073e02a8f861b7610afcf517f7b7127cff3840` | hi, hi-Deva, mr, mr-Deva, ur |
| `models/hu-fi-et.tzf.gz` | 37,774,766 | `1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353` | hu, fi, et |
| `models/id-ms.tzf.gz` | 31,307,751 | `6182c427226c7ac59e92690fb86cde8414eba8ecb41af1d048bfb19d0e552756` | id, ms |
| `models/ja.tzf.gz` | 38,764,152 | `a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7` | ja, ja-Hira, ja-Kana |
| `models/ka-hy.tzf.gz` | 36,813,389 | `28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b` | ka, hy |
| `models/kk-ky.tzf.gz` | 37,766,871 | `8cebf29c2f128fbbeed46a93681f47303dc80d0418a723671ba56fe2c2da1f06` | kk, ky |
| `models/ko.tzf.gz` | 37,771,646 | `90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0` | ko |
| `models/ku.tzf.gz` | 36,787,172 | `9036cad19914bbdef6e57e75632c397bfea8a38fa2c247ac07098deb73e4b04a` | ku-Kurmanji, ku-Sorani |
| `models/lt-lv.tzf.gz` | 36,807,639 | `908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991` | lt, lv |
| `models/mn.tzf.gz` | 36,715,471 | `4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295` | mn |
| `models/my.tzf.gz` | 35,838,550 | `d0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce` | my |
| `models/nl-sv-no-da-is-af.tzf.gz` | 38,278,216 | `f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234` | nl, sv, no-Bokmål, no-Nynorsk, da, is, af |
| `models/pl-cs-sk.tzf.gz` | 31,813,790 | `571550b959e5214de3d8426db75cf108eda63bb532795200c32f0838fbb91849` | pl, cs, sk |
| `models/ro-sq.tzf.gz` | 36,809,390 | `3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91` | ro, sq |
| `models/ta-te-kn-ml.tzf.gz` | 38,749,394 | `650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853` | ta, te, kn, ml |
| `models/tg.tzf.gz` | 36,742,404 | `33eaf337b15c98673606e8865be06aa5847c329aed16fd623ac80cdf46592785` | tg |
| `models/th-lo.tzf.gz` | 36,804,890 | `eb8454822468b5d6b84846cd51ad92b1714278d435cefb818f8b43de68916e5c` | th, lo |
| `models/tk.tzf.gz` | 36,778,359 | `17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967` | tk |
| `models/tr-az.tzf.gz` | 31,313,514 | `84120b4649fa4d0d44888ef149d03cac9e4cdfd895d3dd17739f07cc63c85f67` | tr, az |
| `models/tt-ba.tzf.gz` | 37,754,690 | `ef115fb5378a2dfed47504c39383fb64a57561fdc417044e1732a2959b7feb7c` | tt, ba |
| `models/uz.tzf.gz` | 34,192,850 | `525696fb30a35ca5adb5615faec55553f451b9c2aa5401b33fa15bec2ae833b6` | en, uz-Latn, uz-Latin-Russian, uz-Cyrl |
| `models/vi.tzf.gz` | 36,794,081 | `3181dd5e2382c447fb09e204b90dd43f5cf93d44dab32ee20bb2b162cee139bb` | vi |
| `models/yue.tzf.gz` | 39,728,127 | `8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e` | yue |
| `models/zh.tzf.gz` | 37,248,441 | `5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea` | zh-Hans, zh-Hant |

- **Upstream attributions (as stated by TinyASR):** models were trained primarily on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (ESPnet, CC BY 3.0); voice activity detection uses [Silero VAD](https://github.com/snakers4/silero-vad) (MIT); the Uzbek model was trained in collaboration with kotib.ai.
- This plugin is not affiliated with or endorsed by Telegram Messenger or the TinyASR authors.

## Build-time dependencies

Development dependencies (esbuild, TypeScript, Vitest, ESLint and their plugins, Playwright in CI, the `obsidian` typings) are listed in `package.json` with their licenses; none of them ships in `main.js` except code bundled by esbuild, which is the plugin's own source only.

## Test fixture

The audio fixture used by the tests is **downloaded at test time** from the Open Speech Repository — Harvard Sentences (<https://www.voiptroubleshooter.com/open_speech/american/OSR_us_000_0010_8k.wav>, published for free use in testing) and verified against the SHA-256 recorded in `scripts/fetch-fixture.mjs`; it is not redistributed in this repository.
