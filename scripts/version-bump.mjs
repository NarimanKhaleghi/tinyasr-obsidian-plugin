// Bumps manifest.json (and package.json) to the given version and records the mapping in versions.json.
//   node scripts/version-bump.mjs 1.2.0
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const next = process.argv[2];
if (!next || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(next)) {
	console.error("usage: node scripts/version-bump.mjs <major.minor.patch>");
	process.exit(2);
}
const read = f => JSON.parse(readFileSync(join(root, f), "utf8"));
const manifest = read("manifest.json");
const pkg = read("package.json");
const versions = read("versions.json");
if (versions[next]) { console.error(`${next} already exists in versions.json`); process.exit(1); }
manifest.version = next;
pkg.version = next;
versions[next] = manifest.minAppVersion;
writeFileSync(join(root, "manifest.json"), JSON.stringify(manifest, null, "\t") + "\n");
writeFileSync(join(root, "package.json"), JSON.stringify(pkg, null, "\t") + "\n");
writeFileSync(join(root, "versions.json"), JSON.stringify(versions, null, "\t") + "\n");
console.log(`version → ${next} (minAppVersion ${manifest.minAppVersion})`);
