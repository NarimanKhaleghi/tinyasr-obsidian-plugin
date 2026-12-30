# Submitting TinyASR Dictation to the Obsidian Community directory

The current submission process is **not** a pull request to `obsidianmd/obsidian-releases`.
Plugins are submitted through <https://community.obsidian.md> with an Obsidian account and a linked
GitHub account. Source: <https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin>.

Only the repository owner (`NarimanKhaleghi`) can submit, because the directory verifies repository
ownership through GitHub OAuth.

## What is already ready

- Public repository with `README.md`, `LICENSE` (MIT) and `manifest.json` at the root.
- `manifest.json`: id `tinyasr-dictation`, name `TinyASR Dictation`, version `0.1.0`, description under
  250 characters ending in a period, author/authorUrl set.
- `versions.json` maps `0.1.0` → `1.0.0`.
- GitHub release `0.1.0` with matching tag and the required binary assets: `main.js`, `manifest.json`,
  `styles.css`.
- Release workflow rebuilds, verifies pinned checksums and re-uploads the assets.
- README discloses network use (downloading pinned model files) and explains how to use the plugin.
- No telemetry, no ads, no self-updating, no account requirement.

## One policy point to settle before submitting

The plugin is currently `isDesktopOnly: false`. However, the optional whole-system audio capture in
`src/capture/system-audio-capture.ts` accesses Obsidian's Electron `remote` at run time via
`window.require("electron")`. On mobile and non-Electron hosts it is feature-detected and falls back
to the share dialog or a loopback audio input.

Obsidian's submission requirements say: if a plugin uses Node.js or Electron APIs, `isDesktopOnly`
**must** be `true`. Automated review may flag `main.js` for this even though the call is optional.

Choose one before submitting:

1. **Keep automatic whole-system audio** → set `isDesktopOnly: true`, bump to `0.1.1`, publish a new
   release. The plugin becomes desktop-only in the directory.
2. **Keep `isDesktopOnly: false` and mobile compatibility** → remove the Electron loopback path from
   the public build (keep share-dialog / loopback-device capture), bump to `0.1.1`, publish a new
   release. Automatic whole-system capture is lost on platforms without a monitor device.
3. Submit as-is and wait for the automated review result. If it rejects for this rule, pick 1 or 2.

Do not try to hide the Electron access; the developer policies forbid obfuscating behaviour.

## Step-by-step submission

1. Sign in at <https://community.obsidian.md> with your Obsidian account.
2. Open the profile sidebar → **Connect** under GitHub and authorize read-only access to your public
   profile. This proves you own `NarimanKhaleghi/tinyasr-obsidian-plugin`.
3. Go to **Plugins** → **New plugin**.
4. **GitHub repository URL:** `https://github.com/NarimanKhaleghi/tinyasr-obsidian-plugin`
5. **Owner:** choose yourself (or an organization you belong to).
6. Confirm you follow the developer policies and will maintain the plugin, then select **Submit**.
7. Watch the directory's automated review guidance. To fix findings: update the repo, bump
   `manifest.json` `version`, create a matching GitHub release with `main.js`, `manifest.json` and
   `styles.css`. After acceptance, further releases are read directly from GitHub.
8. Once published, optionally announce it in the Obsidian forum Showcase section and the Discord
   `#updates` channel.

Form reference: <https://docs.obsidian.md/community-directory/set-up-and-claim>
and <https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin>.

## After acceptance

Update the project page and README with the Community Plugins link (for example
`https://community.obsidian.md/plugins?id=tinyasr-dictation` or the directory entry URL):

- `docs/index.html` and `docs/fa/index.html`: replace the "Community Plugins listing — not listed yet"
  card copy with the link, and remove the "not listed yet" FAQ wording.
- `README.md`: add the install-from-community instructions.
- `CHANGELOG.md`: note the listing.

The pages are published from `main` → `/docs` on GitHub Pages.
