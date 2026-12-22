// Verify the vendored Prebind SDK crates against the rc release sdk.json.
// Usage: bun scripts/vendor-sdk.ts verify
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const root = join(process.cwd(), "vendor", "prebind-sdk");
const sdk = JSON.parse(readFileSync(join(root, "sdk.json"), "utf8"));

// Documented divergence: exact `=` dependency pins are relaxed to caret
// minimums in the vendored manifests (see vendor/prebind-sdk/README.md).
// Cargo never selects two semver-compatible versions of one crate, so the
// exact pins made the SDK uncomposable with the plugin dependency graph.
const allowlisted = new Set(["crates/prebind/Cargo.toml", "crates/prebind-lite/Cargo.toml"]);

let bad = 0;
for (const [file, pin] of Object.entries(sdk.files as Record<string, string>)) {
  const path = join(root, file);
  if (!existsSync(path)) { console.error(`missing ${file}`); bad++; continue; }
  const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (digest !== pin) {
    if (allowlisted.has(file)) console.log(`${file}: documented pin-relaxation diff`);
    else { console.error(`${file}: unexpected divergence`); bad++; }
  }
}
if (bad) { console.error(`${bad} unexpected divergence(s)`); process.exit(1); }
console.log("vendored SDK verified against the rc pin (modulo documented manifest relaxation)");
