import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyCompanionMaterialized, ortCacheDir } from "./lib/prebind-assets";

let work: string;
let savedCacheEnv: string | undefined;

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "prebind-assets-"));
  savedCacheEnv = process.env.ORT_CACHE_DIR;
});

afterEach(() => {
  if (savedCacheEnv === undefined) delete process.env.ORT_CACHE_DIR;
  else process.env.ORT_CACHE_DIR = savedCacheEnv;
  rmSync(work, { recursive: true, force: true });
});

function releaseLib(name: string): { build: string; target: string } {
  const build = join(work, "target", "release");
  mkdirSync(build, { recursive: true });
  return { build, target: join(build, name) };
}

describe("copyCompanionMaterialized", () => {
  test("copies a regular file byte-exactly", () => {
    const { target } = releaseLib("libwebgpu_dawn.so");
    const bytes = Buffer.concat([Buffer.from("real-library-bytes"), Buffer.alloc(128, 7)]);
    writeFileSync(target, bytes);
    const dest = join(work, "dist", "libwebgpu_dawn.so");
 mkdirSync(join(work, "dist"), { recursive: true });
    copyCompanionMaterialized(target, dest);
    expect(readFileSync(dest)).toEqual(bytes);
  });

  test("materializes an ORT-cache symlink as regular bytes under the link name", () => {
    // The real ort-sys layout: the cache holds the actual shared library,
    // the build directory carries only a symlink into it.
    const cache = join(work, "ortcache");
    process.env.ORT_CACHE_DIR = cache;
    const blobDir = join(cache, "dfbin", "x86_64-unknown-linux-gnu", "abc123");
    mkdirSync(blobDir, { recursive: true });
    const bytes = Buffer.concat([Buffer.from("ort-cache-library"), Buffer.alloc(256, 3)]);
    writeFileSync(join(blobDir, "libwebgpu_dawn.so"), bytes);
    const { build } = releaseLib("unused");
    const link = join(build, "libwebgpu_dawn.so");
    symlinkSync(join(blobDir, "libwebgpu_dawn.so"), link);
    expect(ortCacheDir()).toBe(cache);
    const dest = join(work, "dist", "libwebgpu_dawn.so");
 mkdirSync(join(work, "dist"), { recursive: true });
    copyCompanionMaterialized(link, dest);
    expect(readFileSync(dest)).toEqual(bytes);
    // The copy is a regular file, never a symlink.
    expect(realpathSync(dest)).toBe(dest);
  });

  test("materializes a same-build-directory soname symlink", () => {
    const { build } = releaseLib("libonnxruntime.so.1.23.2");
    writeFileSync(join(build, "libonnxruntime.so.1.23.2"), "soname-bytes");
    symlinkSync(join(build, "libonnxruntime.so.1.23.2"), join(build, "libonnxruntime.so"));
    const dest = join(work, "dist", "libonnxruntime.so");
 mkdirSync(join(work, "dist"), { recursive: true });
    copyCompanionMaterialized(join(build, "libonnxruntime.so"), dest);
    expect(readFileSync(dest).toString()).toBe("soname-bytes");
  });

  test("denies a symlink to an unrelated file outside both roots", () => {
    const unrelated = join(work, "elsewhere", "libwebgpu_dawn.so");
    mkdirSync(join(work, "elsewhere"), { recursive: true });
    writeFileSync(unrelated, "not-ort-content");
    process.env.ORT_CACHE_DIR = join(work, "ortcache");
    mkdirSync(join(work, "ortcache"), { recursive: true });
    const { build } = releaseLib("unused");
    const link = join(build, "libwebgpu_dawn.so");
    symlinkSync(unrelated, link);
    const dest = join(work, "dist", "libwebgpu_dawn.so");
    expect(() => copyCompanionMaterialized(link, dest)).toThrow(/provenance/);
  });

  test("denies an ORT-cache symlink when the cache directory does not exist", () => {
    process.env.ORT_CACHE_DIR = join(work, "missing-cache");
    const elsewhere = join(work, "elsewhere", "libwebgpu_dawn.so");
    mkdirSync(join(work, "elsewhere"), { recursive: true });
    writeFileSync(elsewhere, "bytes");
    const { build } = releaseLib("unused");
    const link = join(build, "libwebgpu_dawn.so");
    symlinkSync(elsewhere, link);
    expect(() => copyCompanionMaterialized(link, join(work, "dist", "x.so"))).toThrow(/provenance/);
  });

  test("denies a symlink escaping the cache root through a dotdot chain", () => {
    const cache = join(work, "ortcache");
    process.env.ORT_CACHE_DIR = cache;
    const inner = join(cache, "dfbin");
    mkdirSync(inner, { recursive: true });
    // A target outside the cache must not become allowed via traversal.
    const outside = join(work, "outside.so");
    writeFileSync(outside, "outside-bytes");
    const { build } = releaseLib("unused");
    const link = join(build, "libwebgpu_dawn.so");
    symlinkSync(outside, link);
    expect(() => copyCompanionMaterialized(link, join(work, "dist", "x.so"))).toThrow(/provenance/);
  });
});
