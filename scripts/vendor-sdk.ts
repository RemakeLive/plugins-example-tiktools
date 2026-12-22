// Verify the vendored Prebind SDK crates against the rc release sdk.json.
// Usage: bun scripts/vendor-sdk.ts verify
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const root = join(process.cwd(), "vendor", "prebind-sdk");
const sdk = JSON.parse(readFileSync(join(root, "sdk.json"), "utf8"));

// rc.3 vendors verbatim: the upstream manifests already carry caret
// minimums, so no divergence is expected or allowed.
const allowlisted = new Set<string>();

let bad = 0;
for (const [file, pin] of Object.entries(sdk.files as Record<string, string>)) {
  if (!file.startsWith("crates/")) continue; // only crate sources are vendored; the CLI binary comes from the release asset
  const path = join(root, file);
  if (!existsSync(path)) { console.error(`missing ${file}`); bad++; continue; }
  const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (digest !== pin) {
    if (allowlisted.has(file)) console.log(`${file}: documented pin-relaxation diff`);
    else { console.error(`${file}: unexpected divergence`); bad++; }
  }
}
if (bad) { console.error(`${bad} unexpected divergence(s)`); process.exit(1); }
console.log("vendored SDK verified verbatim against the rc.3 pin");
