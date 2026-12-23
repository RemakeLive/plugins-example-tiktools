/**
 * Shared Prebind bundle primitives for the provider lifecycle scripts:
 * bounded streaming hashing, the canonical `provider.bundle` manifest
 * format (mirroring the Rust `prebind::provider_bundle` parser exactly)
 * and the dist staging helpers. The Rust CLI remains the canonical parser;
 * this module exists so producer/consumer scripts can validate pinned
 * inputs before invoking any CLI.
 */
import {
  closeSync,
  copyFileSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";

export const BUNDLE_FILE = "provider.bundle";
export const MAX_MANIFEST_BYTES = 16 * 1024;
export const MAX_COMPANION_BYTES = 256 * 1024 * 1024;

const HEX_PIN = /^[0-9a-f]{64}$/;

export function isHexPin(value: unknown): value is string {
  return typeof value === "string" && HEX_PIN.test(value);
}

/** Streaming sha256 with bounded memory regardless of file size. */
export function hashFileSha256(path: string): string {
  const hash = createHash("sha256");
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    for (;;) {
      const read = readSync(fd, buffer, 0, buffer.length, null);
      if (read === 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

/**
 * Reads a pinned metadata file with a hard byte cap: lstat-verified regular
 * file (never a symlink), at most cap+1 bytes read in total, error when the
 * content exceeds the cap. Used for locks, manifests and pin files so a
 * hostile or corrupt input can never exhaust memory.
 */
export function readBoundedRegular(path: string, cap: number): Buffer {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw new Error(`pinned input must not be a symlink: ${path}`);
  if (!stat.isFile()) throw new Error(`pinned input is not a regular file: ${path}`);
  const fd = openSync(path, "r");
  try {
    const chunks: Buffer[] = [];
    let total = 0;
    const buffer = Buffer.alloc(Math.min(cap + 1, 64 * 1024));
    for (;;) {
      const read = readSync(fd, buffer, 0, Math.min(buffer.length, cap + 1 - total), null);
      if (read === 0) break;
      chunks.push(Buffer.from(buffer.subarray(0, read)));
      total += read;
      if (total > cap) throw new Error(`pinned input exceeds the ${cap}-byte cap: ${path}`);
    }
    return Buffer.concat(chunks);
  } finally {
    closeSync(fd);
  }
}

export function exeName(provider: string): string {
  return process.platform === "win32" ? `${provider}.exe` : provider;
}

/** Host rust target triple parsed from `rustc -vV`; fails when absent. */
export function hostTarget(): string {
  const result = Bun.spawnSync(["rustc", "-vV"], { stdout: "pipe", stderr: "pipe" });
  if (!result.success) throw new Error("rustc -vV failed; is the pinned Rust toolchain installed?");
  const match = result.stdout.toString().match(/^host: ([A-Za-z0-9_-]+)\r?$/m);
  if (!match) throw new Error("could not parse the host triple from rustc -vV");
  return match[1];
}

const DOS_NAMES = new Set([
  "con", "prn", "aux", "nul",
  "com0", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
  "lpt0", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
]);

/** ASCII-fold (lowercase) comparison; plain `<`, never locale-aware. */
export function asciiFold(name: string): string {
  return name.toLowerCase();
}

/** Companion/leaf filename rules mirroring the Rust parser exactly. */
export function isSafeBundleName(name: string): boolean {
  if (name.length < 1 || name.length > 128) return false;
  if (!/^[\x20-\x7e]+$/.test(name)) return false; // ASCII only
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return false;
  if (!/^[A-Za-z0-9]/.test(name)) return false;
  if (name.endsWith(".")) return false;
  if (asciiFold(name) === BUNDLE_FILE) return false;
  const stem = name.split(".")[0].toLowerCase();
  if (DOS_NAMES.has(stem)) return false;
  return true;
}

export type BundleCompanion = { name: string; sha256: string };
export type BundleManifest = {
  target: string;
  executableSha256: string;
  companions: BundleCompanion[];
};

/**
 * Canonical `provider.bundle` parser: strict line format, strictly sorted
 * ASCII-folded companion names, duplicate/case-alias rejection. Mirrors
 * `prebind::provider_bundle::Bundle::parse`; keep in sync with it.
 */
export function parseBundleManifest(bytes: Buffer): BundleManifest {
  if (bytes.length > MAX_MANIFEST_BYTES) {
    throw new Error(`${BUNDLE_FILE} exceeds the ${MAX_MANIFEST_BYTES}-byte manifest cap`);
  }
  const text = bytes.toString("utf8");
  if (!text.endsWith("\n")) throw new Error(`${BUNDLE_FILE} must end with a newline`);
  if (/\r/.test(text)) throw new Error(`${BUNDLE_FILE} must use LF line endings`);
  const lines = text.slice(0, -1).split("\n");
  if (lines.length < 3) throw new Error(`${BUNDLE_FILE} is truncated`);
  if (lines[0] !== "prebind-provider-bundle-v1") {
    throw new Error(`${BUNDLE_FILE} has an unknown format header`);
  }
  const target = lines[1];
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(target)) {
    throw new Error(`${BUNDLE_FILE} target is malformed`);
  }
  const executableSha256 = lines[2];
  if (!isHexPin(executableSha256)) {
    throw new Error(`${BUNDLE_FILE} executable pin must be lowercase hex sha256`);
  }
  const companionLines = lines.slice(3);
  if (companionLines.length === 0) throw new Error(`${BUNDLE_FILE} declares no companions`);
  if (companionLines.length > 32) throw new Error(`${BUNDLE_FILE} declares more than 32 companions`);
  const companions: BundleCompanion[] = companionLines.map((line) => {
    const space = line.indexOf(" ");
    if (space !== 64) throw new Error(`${BUNDLE_FILE} companion line is malformed: ${line}`);
    const sha256 = line.slice(0, space);
    const name = line.slice(space + 1);
    if (!isHexPin(sha256)) throw new Error(`${BUNDLE_FILE} companion pin must be lowercase hex sha256`);
    if (!isSafeBundleName(name)) throw new Error(`${BUNDLE_FILE} companion name is not a safe basename: ${name}`);
    return { name, sha256 };
  });
  for (let index = 1; index < companions.length; index += 1) {
    const previous = asciiFold(companions[index - 1].name);
    const current = asciiFold(companions[index].name);
    if (previous === current) {
      throw new Error(`${BUNDLE_FILE} companion names collide under ASCII folding: ${companions[index].name}`);
    }
    if (!(previous < current)) {
      throw new Error(`${BUNDLE_FILE} companions are not strictly sorted: ${companions[index].name}`);
    }
  }
  return { target, executableSha256, companions };
}

/** Renders the canonical manifest bytes for a staged bundle. */
export function renderBundleManifest(
  target: string,
  executableSha256: string,
  companions: BundleCompanion[],
): string {
  const sorted = [...companions].sort((a, b) => {
    const left = asciiFold(a.name);
    const right = asciiFold(b.name);
    if (left === right) throw new Error(`companion names collide under ASCII folding: ${a.name}`);
    return left < right ? -1 : 1;
  });
  let out = `prebind-provider-bundle-v1\n${target}\n${executableSha256}\n`;
  for (const companion of sorted) out += `${companion.sha256} ${companion.name}\n`;
  return out;
}

/** Vetted native companion filename patterns (ORT/WebGPU build outputs). */
export const COMPANION_PATTERN = /^(libwebgpu.*\.so.*|webgpu_dawn\.dll|onnxruntime.*\.(dll|so.*)|libonnxruntime.*\.so.*)$/;

/**
 * The cache root ORT stages its prebuilt download binaries under. An
 * explicit `ORT_CACHE_DIR` wins; otherwise the compiler's own default:
 * `$XDG_CACHE_HOME/ort.pyke.io` (falling back to `~/.cache` when the
 * variable is absent or relative) on Linux and
 * `%LOCALAPPDATA%\ort.pyke.io` on Windows.
 */
export function ortCacheDir(): string {
  if (process.env.ORT_CACHE_DIR) return process.env.ORT_CACHE_DIR;
  if (process.platform === "win32") {
    return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "ort.pyke.io");
  }
  const xdg = process.env.XDG_CACHE_HOME ?? "";
  const base = isAbsolute(xdg) ? xdg : join(homedir(), ".cache");
  return join(base, "ort.pyke.io");
}

function insideOrtCache(resolved: string): boolean {
  let cacheReal: string;
  try {
    cacheReal = realpathSync(ortCacheDir());
  } catch {
    // A missing cache directory cannot contain anything: not allowed.
    return false;
  }
  const rel = relative(cacheReal, resolved);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * Copies one native build output into dist as a regular file. ORT outputs
 * are typically symlinks, either versioned soname chains inside the build
 * directory (`libfoo.so` -> `libfoo.so.1`) or links into the ORT download
 * cache, which is how upstream ort-sys stages prebuilt binaries. A symlink
 * is materialized as the target bytes under the link's own name (the soname
 * the loader looks up) only when its realpath is exactly inside the real
 * build directory or beneath the real ORT cache root; anything else —
 * dangling links, non-file targets, unrelated provenance — is rejected.
 * The invariant is that dist never contains a symlink and every copied byte
 * stream is pinned in the bundle manifest and re-verified before packaging
 * and at spawn time, so provenance cannot silently authorize different
 * content. Regular files and materialized targets must both be regular
 * files within the shared companion size cap before any byte is copied.
 */
export function copyCompanionMaterialized(source: string, destination: string): void {
  const buildDir = realpathSync(dirname(source));
  const stat = lstatSync(source);
  let regular = source;
  if (stat.isSymbolicLink()) {
    const resolved = realpathSync(source);
    if (dirname(resolved) !== buildDir && !insideOrtCache(resolved)) {
      throw new Error(`companion symlink has neither build-tree nor ORT-cache provenance: ${source}`);
    }
    if (!statSync(resolved).isFile()) {
      throw new Error(`companion symlink does not resolve to a regular file: ${source}`);
    }
    regular = resolved;
  } else if (!stat.isFile()) {
    throw new Error(`companion is not a regular file: ${source}`);
  }
  const size = statSync(regular).size;
  if (size > MAX_COMPANION_BYTES) {
    throw new Error(`companion exceeds the ${MAX_COMPANION_BYTES}-byte cap: ${source}`);
  }
  copyFileSync(regular, destination);
}

export function assertRegularNoSymlink(path: string, what: string): void {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw new Error(`${what} must not be a symlink: ${path}`);
  if (!stat.isFile()) throw new Error(`${what} is not a regular file: ${path}`);
}

