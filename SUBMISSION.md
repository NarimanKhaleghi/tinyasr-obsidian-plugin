# Submitting TinyASR Dictation to the Obsidian Community directory

The current submission process is **not** a pull request to `obsidianmd/obsidian-releases`.
Plugins are submitted through <https://community.obsidian.md> with an Obsidian account and a linked
GitHub account. Source: <https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin>.

Only the repository owner (`NarimanKhaleghi`) can submit, because the directory verifies repository
ownership through GitHub OAuth.

## Current release-readiness status

- Public repository with `README.md`, `LICENSE` (MIT, plugin source) and `manifest.json` at the root.
- `manifest.json`: id `tinyasr-dictation`, name `TinyASR Dictation`, version `0.1.1`, min app `1.5.0`,
  description under 250 characters ending in a period, author/authorUrl set, `isDesktopOnly: false`.
- `versions.json` maps `0.1.0` → `1.0.0` and `0.1.1` → `1.5.0`.
- The shipped plugin uses standard Web APIs only (no Node/Electron runtime APIs). CI enforces this.
- GitHub release assets for the submitted version must include `main.js`, `manifest.json`, `styles.css`.
- The release workflow rebuilds, runs checks, verifies pinned checksums and uploads the assets.
- README discloses network use (downloading pinned model files) and explains how to use the plugin.
- No telemetry, no ads, no self-updating, no account requirement.

## Policy point (resolved)

System-audio capture previously contained an optional Electron desktop bridge. That bridge was removed.
The shipped plugin keeps `isDesktopOnly: false` and uses only Web APIs (`getUserMedia`, `getDisplayMedia`)
plus selectable loopback/monitor audio inputs where the host exposes them. Automatic whole-system
Electron loopback is **not** part of the shipped plugin.

## Before submitting

1. Confirm the GitHub release tag matches `manifest.json` version and includes `main.js`, `manifest.json`, `styles.css`.
2. Confirm CI is green for the release commit.
3. Confirm `npm run build` produces a `main.js` with no Node/Electron API usage.
4. Confirm README/PRIVACY/PLATFORM_SUPPORT claims match tested reality (validated: Obsidian 1.16.2 on Linux desktop).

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

Update the project page and README with the Community Plugins link:

- `docs/index.html` and `docs/fa/index.html`: replace the "Community Plugins listing — not listed yet"
  card copy with the listing link.
- `README.md`: add the install-from-community instructions.
- `CHANGELOG.md`: note the listing.
