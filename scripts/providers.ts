// Provider build/pin/verify lifecycle for project-owned Prebind providers.
// Usage: bun scripts/providers.ts <build|pins|verify|check-source|hash-inputs|install> [provider...]
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { createHash } from "node:crypto";
import {
  BUNDLE_FILE,
  MAX_COMPANION_BYTES,
  MAX_MANIFEST_BYTES,
  asciiFold,
  assertRegularNoSymlink,
  COMPANION_PATTERN,
  copyCompanionMaterialized,
  exeName,
  hashFileSha256,
  hostTarget,
  isHexPin,
  isSafeBundleName,
  parseBundleManifest,
  readBoundedRegular,
  renderBundleManifest,
} from "./lib/prebind-assets.ts";
import { providerConsumers } from "./lib/provider-consumers.ts";

const root = process.cwd();
const providersDir = join(root, "providers");

// Providers whose distribution is known to carry companion shared libraries
// (ORT/WebGPU). Only these ship vetted companions, so unrelated providers
// never silently ship every DLL found in the shared Cargo target directory;
// for them a missing companion manifest is a hard validation error, never a
// silent "no-DLL build".
const bundledProviders = new Set(["moderation-d1", "tts-engine"]);

// Domain-prefixed input hashing: every hashed entry carries its full
// domain-qualified path (`crate:<name>/...`, `wire:crates/...`,
// `dep:crates/...`) so identical bytes in different roles can never collide
// into the same cache identity. Extra inputs are explicit per provider —
// tiktools-audio-rodio is shared with the sibling audio-rodio provider, and
// the wire source is shared with the thin consumer — so a change in either
// must invalidate the tts-engine build identity.
const extraInputs: Record<string, [string, string][]> = {
  "tts-engine": [
    ["wire", "crates/tiktools-provider-wire.rs"],
    ["wire", "crates/tiktools-provider-exchange.rs"],
    ["dep", "crates/tiktools-audio-rodio"],
  ],
  "sonicboom-engine": [
    ["wire", "crates/tiktools-provider-wire.rs"],
    ["wire", "crates/tiktools-provider-exchange.rs"],
  ],
  "event-gateway-engine": [
    ["wire", "crates/tiktools-provider-wire.rs"],
    ["wire", "crates/tiktools-provider-exchange.rs"],
  ],
  "sonora-engine": [
    ["wire", "crates/tiktools-provider-wire.rs"],
    ["wire", "crates/tiktools-provider-exchange.rs"],
  ],
  "remote-control-planner": [
    ["plan", "crates/tiktools-remote-plan.rs"],
    ["wire", "crates/tiktools-provider-wire.rs"],
    ["wire", "crates/tiktools-provider-exchange.rs"],
  ],
};

function hashTreeInto(hash: ReturnType<typeof createHash>, dir: string, prefix: string) {
  const walk = (d: string, rel: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (entry.name === "target") continue;
      const p = join(d, entry.name);
      const qualified = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(p, qualified);
      else if (entry.isFile()) { hash.update(qualified); hash.update(readFileSync(p)); }
    }
  };
  walk(dir, prefix);
}

function inputHash(p: string): string {
  const hash = createHash("sha256");
  hashTreeInto(hash, join(providersDir, "crates", p), `crate:${p}`);
  for (const [domain, rel] of extraInputs[p] ?? []) {
    const abs = join(root, rel);
    if (!existsSync(abs)) throw Error(`${p}: missing hash input ${rel}`);
    if (statSync(abs).isDirectory()) hashTreeInto(hash, abs, `${domain}:${rel}`);
    else { hash.update(`${domain}:${rel}`); hash.update(readFileSync(abs)); }
  }
  return hash.digest("hex");
}
function providers(): string[] {
  return readdirSync(join(providersDir, "crates"), { withFileTypes: true })
    .filter((e) => e.isDirectory()).map((e) => e.name).sort();
}
function run(cmd: string[], cwd = root) {
  const result = Bun.spawnSync(cmd, { cwd, stderr: "inherit", stdout: "inherit" });
  if (!result.success) throw Error(`failed: ${cmd.join(" ")}`);
  return result.stdout;
}

const command = Bun.argv[2];
const selected = Bun.argv.slice(3);
const known = providers();
for (const name of selected) {
  if (!known.includes(name)) throw Error(`unknown provider: ${name} (known: ${known.join(", ")})`);
}
const all = known.filter((p) => selected.length === 0 || selected.includes(p));

const DIST_METADATA = ["sha256.txt", "bundle-sha256.txt", "companions.json", BUNDLE_FILE];

/** The dist directory itself must be a real directory, never a symlink. */
function assertRealDirectory(path: string, what: string): void {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw Error(`${what} must not be a symlink: ${path}`);
  if (!stat.isDirectory()) throw Error(`${what} is not a real directory: ${path}`);
}

/**
 * Validates the producer-recorded pins against the staged dist bytes and
 * returns the authoritative pins. Never re-hashes to silently authorize a
 * tampered build: pins are only ever (re)generated inside `build`.
 */
function validateProvider(p: string): { exe: string; pin: string; bundlePin: string | null } {
  const dist = join(providersDir, "dist", p);
  assertRealDirectory(dist, `${p} dist`);
  const exe = join(dist, exeName(p));
  if (!existsSync(exe)) throw Error(`${p}: missing dist binary ${exe}; run build first`);
  assertRegularNoSymlink(exe, `${p} executable`);
  const pinFile = join(dist, "sha256.txt");
  if (!existsSync(pinFile)) throw Error(`${p}: missing sha256.txt; run build first`);
  const recorded = readBoundedRegular(pinFile, 80).toString("utf8").trim();
  if (!isHexPin(recorded)) throw Error(`${p}: sha256.txt does not hold one lowercase hex sha256 pin`);
  const pin = hashFileSha256(exe);
  if (recorded !== pin) {
    throw Error(`${p}: executable pin mismatch, recorded ${recorded} != actual ${pin}; rebuild instead of trusting edited bytes`);
  }
  const bundlePinFile = join(dist, "bundle-sha256.txt");
  const manifestFile = join(dist, BUNDLE_FILE);
  if (!existsSync(bundlePinFile)) {
    if (existsSync(manifestFile)) throw Error(`${p}: ${BUNDLE_FILE} without bundle-sha256.txt is stale metadata; rebuild`);
    if (bundledProviders.has(p)) {
      throw Error(`${p}: companion manifest required for this provider's distribution (WebGPU/ORT libraries); run build and do not hand-edit dist`);
    }
    return { exe, pin, bundlePin: null };
  }
  const bundlePin = readBoundedRegular(bundlePinFile, 80).toString("utf8").trim();
  if (!isHexPin(bundlePin)) throw Error(`${p}: bundle-sha256.txt does not hold one lowercase hex sha256 pin`);
  if (!existsSync(manifestFile)) throw Error(`${p}: bundle pin recorded but ${BUNDLE_FILE} missing`);
  assertRegularNoSymlink(manifestFile, `${p} ${BUNDLE_FILE}`);
  const manifestBytes = readBoundedRegular(manifestFile, MAX_MANIFEST_BYTES);
  // Hash before parsing: the pin covers the exact bytes, whatever they hold.
  const manifestHash = createHash("sha256").update(manifestBytes).digest("hex");
  if (manifestHash !== bundlePin) {
    throw Error(`${p}: ${BUNDLE_FILE} hash ${manifestHash} does not match recorded bundle pin ${bundlePin}`);
  }
  const manifest = parseBundleManifest(manifestBytes);
  const host = hostTarget();
  if (manifest.target !== host) {
    throw Error(`${p}: bundle target ${manifest.target} does not match host ${host}`);
  }
  if (manifest.executableSha256 !== pin) {
    throw Error(`${p}: bundle executable pin ${manifest.executableSha256} does not match the verified executable ${pin}`);
  }
  for (const companion of manifest.companions) {
    const path = join(dist, companion.name);
    if (!existsSync(path)) throw Error(`${p}: declared companion missing from dist: ${companion.name}`);
    assertRegularNoSymlink(path, `${p} companion ${companion.name}`);
    const size = statSync(path).size;
    if (size > MAX_COMPANION_BYTES) {
      throw Error(`${p}: companion ${companion.name} exceeds the 256 MiB cap`);
    }
    const actual = hashFileSha256(path);
    if (actual !== companion.sha256) {
      throw Error(`${p}: companion ${companion.name} pin mismatch, manifest ${companion.sha256} != actual ${actual}`);
    }
  }
  return { exe, pin, bundlePin };
}

if (command === "check-source") {
  // Source Cargo.toml files must never carry generated provider pins: they
  // embed absolute machine-local paths and exact digests that install
  // regenerates. Empty [package.metadata.prebind] is the committed shape.
  for (const { plugin, crateDir, provider } of providerConsumers) {
    if (!all.includes(provider)) continue;
    const path = join(root, "plugins", plugin, crateDir ?? "", "Cargo.toml");
    const manifest = Bun.TOML.parse(readFileSync(path, "utf8")) as {
      package?: { metadata?: { prebind?: Record<string, unknown> } };
    };
    const pinned = manifest.package?.metadata?.prebind;
    if (pinned && Object.keys(pinned).length > 0) {
      throw Error(
        `${plugin}: remove generated Prebind provider pins from the source Cargo.toml before committing`,
      );
    }
  }
  console.log("provider source manifests clean");
} else if (command === "hash-inputs") {
  for (const p of all) {
    console.log(`${p} ${inputHash(p)}`);
  }
} else if (command === "build") {
  // The build honors CARGO_TARGET_DIR, so staging must resolve the real
  // target directory instead of assuming providers/target.
  const metadata = Bun.spawnSync(["cargo", "metadata", "--locked", "--no-deps", "--format-version", "1"], { cwd: providersDir, stdout: "pipe", stderr: "inherit" });
  if (!metadata.success) throw Error("failed to resolve provider Cargo target directory");
  const targetDir: unknown = JSON.parse(metadata.stdout.toString()).target_directory;
  if (typeof targetDir !== "string" || !isAbsolute(targetDir)) throw Error("Cargo metadata did not return an absolute provider target directory");
  const releaseDir = join(targetDir, "release");
  for (const p of all) {
    console.log(`building ${p} (input hash ${inputHash(p)})`);
    // Builds are online by default: the first ORT build must download its
    // prebuilt runtime binaries, and locking that behind a flag produced
    // confusing first-run failures. Set PREBIND_PROVIDER_OFFLINE=1 only
    // for deliberate fully-cached rebuild verification.
    const offline = process.env.PREBIND_PROVIDER_OFFLINE === "1" ? ["--offline"] : [];
    run(["cargo", "build", "--release", "--locked", ...offline, "-p", p], providersDir);
  }
  // Stage binaries + pins into providers/dist/<name>/.
  for (const p of all) {
    const exe = join(releaseDir, exeName(p));
    if (!existsSync(exe)) throw Error(`missing built binary ${exe}`);
    const dist = join(providersDir, "dist", p);
    mkdirSync(dist, { recursive: true });
    assertRealDirectory(dist, `${p} dist`);
    // Clean only metadata and companions this script manages: unrelated
    // files an operator keeps in dist stay untouched.
    const companionsFile = join(dist, "companions.json");
    const managed: string[] = existsSync(companionsFile)
      ? JSON.parse(readFileSync(companionsFile, "utf8"))
      : [];
    for (const companion of managed) {
      // companions.json is producer metadata, not a deletion mandate: only
      // names passing both vetting layers may be removed.
      if (!isSafeBundleName(companion) || !COMPANION_PATTERN.test(companion)) continue;
      rmSync(join(dist, companion), { force: true });
    }
    for (const metadata of DIST_METADATA) {
      rmSync(join(dist, metadata), { force: true });
    }
    copyFileSync(exe, join(dist, exeName(p)));
    // Companion shared libraries hard-NEEDED by the binary (e.g. ort's
    // libwebgpu_dawn). The rpath is $ORIGIN, so they must travel next to
    // the provider everywhere it is staged. Only explicitly bundled
    // providers opt into shipping them.
    const companions: string[] = [];
    if (bundledProviders.has(p)) {
      for (const entry of readdirSync(releaseDir)) {
        if (COMPANION_PATTERN.test(entry)) {
          copyCompanionMaterialized(join(releaseDir, entry), join(dist, entry));
          companions.push(entry);
        }
      }
    }
    if (bundledProviders.has(p) && companions.length === 0) {
      throw Error(`${p}: no native companion outputs found, but this provider's distribution requires them; inspect the build before trusting it`);
    }
    const pin = hashFileSha256(join(dist, exeName(p)));
    writeFileSync(join(dist, "sha256.txt"), pin + "\n");
    writeFileSync(join(dist, "companions.json"), JSON.stringify(companions) + "\n");
    if (companions.length > 0) {
      const host = hostTarget();
      const entries = companions.map((name) => {
        if (!isSafeBundleName(name)) {
          throw Error(`${p}: companion name is not a safe basename: ${name}`);
        }
        const size = statSync(join(dist, name)).size;
        if (size > MAX_COMPANION_BYTES) {
          throw Error(`${p}: companion ${name} exceeds the 256 MiB cap`);
        }
        return { name, sha256: hashFileSha256(join(dist, name)) };
      });
      const manifest = renderBundleManifest(host, pin, entries);
      writeFileSync(join(dist, BUNDLE_FILE), manifest);
      const bundlePin = createHash("sha256").update(manifest).digest("hex");
      writeFileSync(join(dist, "bundle-sha256.txt"), bundlePin + "\n");
      console.log(`${p}: sha256=${pin} bundle=${bundlePin} companions=${entries.map((c) => c.name).sort((a, b) => (asciiFold(a) < asciiFold(b) ? -1 : 1)).join(",")}`);
    } else {
      console.log(`${p}: sha256=${pin}`);
    }
  }
} else if (command === "pins") {
  for (const p of all) {
    const { pin, bundlePin } = validateProvider(p);
    console.log(`${p}=${pin}`);
    if (bundlePin) console.log(`${p}.bundle=${bundlePin}`);
  }
} else if (command === "verify") {
  for (const p of all) {
    const { bundlePin } = validateProvider(p);
    console.log(`${p}: pin verified${bundlePin ? ` (bundle ${bundlePin})` : ""}`);
  }
} else if (command === "install") {
  // Re-run cargo prebind add+install for every consumer plugin so the
  // gitignored .prebind/ staging regenerates on a clean checkout. install
  // only touches consumers whose provider is explicitly selected.
  for (const { plugin, crateDir, provider, module: api } of providerConsumers) {
    if (!all.includes(provider)) continue;
    const manifest = join("plugins", plugin, crateDir ?? "", "Cargo.toml");
    const { exe, pin, bundlePin } = validateProvider(provider);
    const contract = join(providersDir, "crates", provider, "contract.json");
    // add refuses an already-configured target; re-pinning is a deliberate
    // remove+add so CI and clean checkouts converge on the fresh build.
    Bun.spawnSync(["cargo", "prebind", "remove", api, "--manifest-path", manifest], { stderr: "inherit" });
    run(["cargo", "prebind", "add", api, "--manifest-path", manifest,
      "--contract", contract, "--provider", exe, "--sha256", pin,
      ...(bundlePin ? ["--bundle-sha256", bundlePin] : [])]);
    // The bundle-aware installer stages the executable, the pinned manifest
    // and every declared companion itself; no pre-created directories or
    // permission repair happen here.
    run(["cargo", "prebind", "install", "--manifest-path", manifest]);
    console.log(`${api}: installed at pin ${pin}${bundlePin ? ` (bundle ${bundlePin})` : ""}`);
  }
} else {
  console.error("usage: bun scripts/providers.ts <build|pins|verify|check-source|hash-inputs|install> [provider...]");
  process.exit(1);
}
