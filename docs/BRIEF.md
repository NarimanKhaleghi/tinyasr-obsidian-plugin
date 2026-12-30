# Brief — TinyASR Dictation project intro site

## Page
- Type: Project intro / landing page for an existing GitHub project (TinyASR Dictation for Obsidian).
- Primary action: Download the latest release from GitHub Releases (`https://github.com/NarimanKhaleghi/tinyasr-obsidian-plugin/releases/latest`). Secondary actions: jump to install, view source/docs.
- Audience: Obsidian users who want private, offline dictation in Persian/English (and other languages), arriving cold from the repository, a release, or a search for offline Obsidian dictation.
- Arrival context: Cold traffic and existing users checking what the plugin does before installing.
- 10-second message: "Offline Persian and English dictation that writes straight into Obsidian notes — no cloud, no account."
- Must-not-miss: The dedicated sidebar panel, live insertion, audio/video transcription, automatic whole-system audio, Persian RTL, and honest tested/untested status.

## Content
- Copy status: Drafted for review from the repository (README, docs/ROADMAP.md, docs/PLATFORM_SUPPORT.md, docs/TESTING.md, CHANGELOG, manifest, package.json). No invented metrics, ratings, testimonials or benchmarks.
- Brand assets: No supplied logo; a waveform mark was created for the page and favicon/icons. Fonts: Vazirmatn and Space Grotesk (self-hosted, SIL OFL 1.1).
- Languages: Full English and Persian versions at `/` and `/fa/`, with a crawlable language switch. The user asked for one page with language switching; two real pages were built so both languages stay indexable and work with JavaScript disabled, while feeling like one page.
- Translation mode: Natural Persian adaptation with full content parity.
- Author/organization: Nariman Khaleghi (GitHub: NarimanKhaleghi).
- Real proof: Screenshots captured from Obsidian 1.16.2 desktop on Linux (English live dictation with a fake audio device; Persian whole-system audio result; Persian MP4 review). Obsidian E2E checks and `76` automated tests passing on 2026-12-30. Platform status is deliberately explicit about what was not tested.
- Drafted content for review: All page copy; the install steps and FAQ answers are grounded in repository docs.

## Deployment
- Final URL: `https://narimankhaleghi.github.io/tinyasr-obsidian-plugin/` (English) and `.../fa/` (Persian).
- Repo type: Project site under `/<repo>/`.
- Publish source: `main` branch → `/docs` folder (GitHub Pages "Deploy from a branch"). The site root is `docs/`, where the existing project docs also live; `_design/` is kept outside `docs/` so it is not deployed.
- Stack: Vanilla multi-file HTML/CSS/JS. No framework, no build step, no third-party requests. Rationale: static content, fastest delivery and loading, native GitHub Pages, and richer motion is achieved with CSS plus a small progressive-enhancement script.
- Constraints: No backend, no forms, no analytics, no secrets. `isDesktopOnly: false` plugin claims are described honestly.
- Community Plugins link: Not listed yet. A visible "not listed yet" card in the install section and a note in the FAQ document this; when accepted, replace the card copy with the Community Plugins URL (`https://obsidian.md/plugins?id=tinyasr-dictation`) and update the FAQ/status text. Search for `Community Plugins` in `docs/index.html` and `docs/fa/index.html`.

## Design preferences
- Mood: Technical, precise, dark-first "Obsidian workspace after hours" with violet accent, balanced between editorial and product UI.
- Density: Balanced; dense feature index, airy hero and spacing.
- Type personality: Grotesque Latin (Space Grotesk) paired with Persian humanist sans (Vazirmatn).
- Color temperature: Cool dark neutrals with one violet accent; light theme uses warm off-white.
- Imagery: Real Obsidian screenshots + CSS/SVG pipeline diagram + restrained waveform motif.
- Motion: Subtle orchestrated entrance (transform only), waveform/scan decoration with a visible pause control, scroll reveals; fully disabled under `prefers-reduced-motion`.
- Likes / dislikes: No specific references supplied; delegated.
- References to avoid: Generic SaaS gradient hero, three identical feature cards, invented social proof, the single-page-site starter's cream/serif/teal demo.
- Previous work/house style to avoid: None known.
- Brand guidelines: None supplied.
- Direction chosen: Delegated to the agent; "Voice in the vault" chosen (see `DESIGN.md`).
- Delegated decisions: Stack (vanilla), visual direction, layout archetypes, typography and palette. Language implementation uses two crawlable pages rather than a single JS toggle.

## Constraints
- Deadline: None stated; aim to ship with the 0.1.0 release update.
- Browsers/devices: Current Chrome, Safari, Firefox, Edge; 320 px to 1440 px.
- Accessibility target: WCAG 2.2 AA.
- SEO target: Technical checklist complete for "TinyASR Dictation", "offline dictation Obsidian", "Persian dictation Obsidian"; no ranking promises.
- Analytics: None.
- Forms/integrations: None; links to GitHub only.
- Legal: Plugin MIT, engine Apache-2.0, fonts OFL; no privacy policy needed because the page collects nothing.
- Maintenance: Maintained by the project author; last-updated date and community link need manual updates when the plugin is accepted.
- Definition of done: Static audit passes, Playwright matrix, Lighthouse targets (or documented waivers), screenshots captured, report written, site files ready under `docs/`.
