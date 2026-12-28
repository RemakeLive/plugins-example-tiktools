/**
 * Packs one Prebind-consuming plugin into a `.plugin` archive, owned by
 * this repository (independent from a RemakeLive Studio checkout). The pinned
 * `.prebind` staging tree produced by `cargo prebind install` is the
 * trusted input: every shipped byte is digest-verified against the lock
 * (and the canonical provider.bundle manifest) BEFORE the packer runs.
 *
 *   bun scripts/package-prebind-plugin.ts --plugin-dir DIR --entry EXE \
 *     --target PLUGIN_TARGET --rust-target RUST_TARGET --output FILE --packer PATH
 *
 * Requires local builds of the new Prebind CLI (bundle-aware install) and
 * the packer (executable runtime files); neither is published yet.
 */
import { existsSync, lstatSync, readdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { parseCliArgs, requiredOption } from "./lib/cli-args.ts";
import {
  BUNDLE_FILE,
  MAX_COMPANION_BYTES,
  MAX_MANIFEST_BYTES,
  assertRegularNoSymlink,
  hashFileSha256,
  isHexPin,
  isSafeBundleName,
  parseBundleManifest,
  readBoundedRegular,
} from "./lib/prebind-assets.ts";

function fail(message: string): never {
  throw new Error(`package-prebind-plugin: ${message}`);
}

const parsed = parseCliArgs(Bun.argv.slice(2), {
  values: ["--plugin-dir", "--prebind-dir", "--entry", "--target", "--rust-target", "--output", "--packer"],
});
const pluginDir = resolve(requiredOption(parsed, "--plugin-dir"));
const entry = resolve(requiredOption(parsed, "--entry"));
const pluginTarget = requiredOption(parsed, "--target");
const rustTarget = requiredOption(parsed, "--rust-target");
const output = resolve(requiredOption(parsed, "--output"));
const packer = resolve(requiredOption(parsed, "--packer"));

if (!/^[A-Za-z0-9_-]{1,128}$/.test(rustTarget)) fail(`--rust-target is malformed: ${rustTarget}`);
if (!existsSync(entry)) fail(`entry binary missing: ${entry}`);
if (!existsSync(packer)) fail(`packer missing: ${packer}`);

const prebindRoot = resolve(parsed.values.get("--prebind-dir") ?? join(pluginDir, ".prebind"));

// The installed layout mirrors the manifest entry path: a plugin whose
// entry is nested (backend/dist/sonicboom-backend) resolves its managed
// `.prebind` tree beside the executable leaf, never at the plugin root.
// Every entry component must be a portable bundle-safe name so the archive
// prefix cannot escape or collide under ASCII folding. The Windows `.exe`
// suffix only ever appends to the leaf, never to this prefix.
const pluginManifest = join(pluginDir, "plugin.json");
const archivedEntry: unknown = JSON.parse(readBoundedRegular(pluginManifest, 1024 * 1024).toString("utf8")).entry;
if (typeof archivedEntry !== "string" || !archivedEntry.split("/").every(isSafeBundleName)) {
  fail("manifest entry must be a portable relative path");
}
const archivePrebind = [...archivedEntry.split("/").slice(0, -1), ".prebind"].join("/");
const lockPath = join(prebindRoot, "prebind.lock");
if (!existsSync(lockPath)) {
  fail(`${lockPath} missing; run bun scripts/providers.ts install (cargo prebind install) first`);
}

// The managed tree must be real directories all the way down: no symlink
// or junction component may redirect what gets packed.
function assertNoSymlinkChain(absolute: string): void {
  if (lstatSync(prebindRoot).isSymbolicLink()) fail(`managed root must not be a symlink: ${prebindRoot}`);
  const relative = absolute.slice(prebindRoot.length + 1);
  let walked = prebindRoot;
  for (const component of relative.split(sep)) {
    walked = join(walked, component);
    if (lstatSync(walked).isSymbolicLink()) fail(`symlink component inside the managed tree: ${walked}`);
  }
}

const MODULE_NAME = /^[a-z][a-z0-9_]{0,63}$/;

// The lock is trusted input: the chain down to it must be free of symlinks
// BEFORE any byte is read, and the read itself is bounded.
assertNoSymlinkChain(lockPath);
const lockBytes = readBoundedRegular(lockPath, 128 * 1024);
let lock: unknown;
try {
  lock = JSON.parse(lockBytes.toString("utf8"));
} catch {
  fail("prebind.lock is not valid JSON");
}
if (!lock || typeof lock !== "object" || Array.isArray(lock)) fail("prebind.lock is not an object");
const index = (lock as Record<string, unknown>).index;
if (!index || typeof index !== "object" || Array.isArray(index)) fail("prebind.lock index is not an object");
if ((index as Record<string, unknown>).target !== rustTarget) {
  fail(`lock target ${(index as Record<string, unknown>).target} does not match --rust-target ${rustTarget}`);
}
const entries: unknown = (index as Record<string, unknown>).entries;
if (!Array.isArray(entries) || entries.length === 0) fail("lock index.entries must be a nonempty array");
if (entries.length > 32) fail("lock index.entries must hold at most 32 entries");

type LockEntry = {
  name: string;
  path: string;
  sha256: string;
  bundleSha256: string | null;
};

const lockEntries: LockEntry[] = entries.map((raw: unknown, position: number) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(`lock entry #${position} is not an object`);
  const record = raw as Record<string, unknown>;
  if (typeof record.name !== "string" || !MODULE_NAME.test(record.name)) {
    fail(`lock entry #${position} name must be a lowercase module identifier: ${String(record.name)}`);
  }
  if (typeof record.path !== "string" || record.path.length === 0) fail(`${record.name}: lock path missing`);
  if (!isHexPin(record.sha256)) fail(`${record.name}: lock sha256 must be lowercase hex`);
  // A present bundle_sha256 key must hold a pin: null or any other shape is
  // malformed metadata, never a silent "not bundled" reading.
  let bundleSha256: string | null = null;
  if ("bundle_sha256" in record) {
    if (!isHexPin(record.bundle_sha256)) fail(`${record.name}: bundle_sha256 must be a lowercase hex pin when present`);
    bundleSha256 = record.bundle_sha256;
  }
  return { name: record.name, path: record.path as string, sha256: record.sha256, bundleSha256 };
});

const runtimeFiles: [string, string][] = [];
const runtimeExecutables: [string, string][] = [];

// The lock itself is runtime input for prebind-lite's installed resolution.
runtimeFiles.push([`${archivePrebind}/prebind.lock`, lockPath]);

for (const lockEntry of lockEntries) {
  if (/\\/.test(lockEntry.path)) fail(`${lockEntry.name}: backslash separators are not portable: ${lockEntry.path}`);
  const components = lockEntry.path.split("/");
  if (components.length !== 4 || components.some((c) => c === "" || c === "." || c === "..")) {
    fail(`${lockEntry.name}: artifact path must be artifacts/<target>/<pin>/<leaf>: ${lockEntry.path}`);
  }
  const [artifacts, target, pinDirectory, leaf] = components;
  if (artifacts !== "artifacts") fail(`${lockEntry.name}: artifact path must live under artifacts/: ${lockEntry.path}`);
  if (target !== rustTarget) fail(`${lockEntry.name}: artifact target ${target} != ${rustTarget}`);
  const expectedPin = lockEntry.bundleSha256 ?? lockEntry.sha256;
  if (pinDirectory !== expectedPin) {
    fail(`${lockEntry.name}: artifact pin directory ${pinDirectory} does not match the lock pin ${expectedPin}`);
  }
  const expectedLeaf = `${lockEntry.name}-provider${rustTarget.includes("-windows-") ? ".exe" : ""}`;
  if (leaf !== expectedLeaf) {
    fail(`${lockEntry.name}: artifact leaf must be exactly ${expectedLeaf}, got ${leaf}`);
  }
  if (!isSafeBundleName(leaf)) fail(`${lockEntry.name}: artifact leaf is not a safe basename: ${leaf}`);

  const artifactDir = join(prebindRoot, artifacts, target, pinDirectory);
  const executable = join(artifactDir, leaf);
  assertNoSymlinkChain(executable);
  assertRegularNoSymlink(executable, `${lockEntry.name} provider executable`);
  const executableDigest = hashFileSha256(executable);
  if (executableDigest !== lockEntry.sha256) {
    fail(`${lockEntry.name}: provider digest ${executableDigest} does not match the lock pin ${lockEntry.sha256}; refusing to pack`);
  }
  runtimeExecutables.push([`${archivePrebind}/${lockEntry.path}`, executable]);

  if (lockEntry.bundleSha256) {
    const manifestPath = join(artifactDir, BUNDLE_FILE);
    assertNoSymlinkChain(manifestPath);
    assertRegularNoSymlink(manifestPath, `${lockEntry.name} ${BUNDLE_FILE}`);
    const manifestBytes = readBoundedRegular(manifestPath, MAX_MANIFEST_BYTES);
    const manifestDigest = createHash("sha256").update(manifestBytes).digest("hex");
    if (manifestDigest !== lockEntry.bundleSha256) {
      fail(`${lockEntry.name}: ${BUNDLE_FILE} digest ${manifestDigest} does not match the lock bundle pin ${lockEntry.bundleSha256}`);
    }
    const manifest = parseBundleManifest(manifestBytes);
    if (manifest.target !== rustTarget) {
      fail(`${lockEntry.name}: bundle target ${manifest.target} does not match ${rustTarget}`);
    }
    if (manifest.executableSha256 !== lockEntry.sha256) {
      fail(`${lockEntry.name}: bundle executable pin does not match the lock sha256`);
    }
    runtimeFiles.push([`${archivePrebind}/${artifacts}/${target}/${pinDirectory}/${BUNDLE_FILE}`, manifestPath]);
    const declared = new Set<string>([leaf, BUNDLE_FILE]);
    for (const companion of manifest.companions) {
      if (!isSafeBundleName(companion.name)) fail(`${lockEntry.name}: unsafe companion name ${companion.name}`);
      if (companion.name.toLowerCase() === leaf.toLowerCase()) {
        fail(`${lockEntry.name}: companion ${companion.name} collides with the executable under ASCII folding`);
      }
      const companionPath = join(artifactDir, companion.name);
      assertNoSymlinkChain(companionPath);
      assertRegularNoSymlink(companionPath, `${lockEntry.name} companion ${companion.name}`);
      const size = statSync(companionPath).size;
      if (size > MAX_COMPANION_BYTES) {
        fail(`${lockEntry.name}: companion ${companion.name} exceeds the 256 MiB cap`);
      }
      const digest = hashFileSha256(companionPath);
      if (digest !== companion.sha256) {
        fail(`${lockEntry.name}: companion ${companion.name} digest ${digest} does not match the pinned manifest ${companion.sha256}; refusing to pack`);
      }
      declared.add(companion.name);
      runtimeFiles.push([`${archivePrebind}/${artifacts}/${target}/${pinDirectory}/${companion.name}`, companionPath]);
    }
    // Exact directory membership: undeclared siblings never ship.
    const actual = readdirSync(artifactDir).sort();
    const expected = [...declared].sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      fail(`${lockEntry.name}: bundled artifact directory holds undeclared entries: ${actual.filter((n) => !declared.has(n)).join(", ") || "(missing declared entries)"}`);
    }
  }
}

const argv = [
  packer,
  "pack",
  "--manifest", pluginManifest,
  "--entry", entry,
  "--output", output,
  "--target", pluginTarget,
  ...runtimeExecutables.flatMap(([archive, source]) => ["--runtime-executable", `${archive}=${source}`]),
  ...runtimeFiles.flatMap(([archive, source]) => ["--runtime-file", `${archive}=${source}`]),
];
console.log(`$ ${argv.join(" ")}`);
const result = Bun.spawnSync(argv, { stdout: "inherit", stderr: "inherit" });
if (!result.success) fail(`packer exited with code ${result.exitCode}`);
console.log(`packed: ${output} (${runtimeExecutables.length} provider executable(s), ${runtimeFiles.length} pinned data file(s))`);
