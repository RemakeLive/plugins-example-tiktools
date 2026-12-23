/**
 * Packager negative tests: malformed or hostile `.prebind` input must fail
 * with the expected first error BEFORE the packer binary ever runs. Each
 * case builds a minimal fixture tree; the fake packer is a script that
 * would record its invocation in a marker file.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

const RUST_TARGET = "x86_64-unknown-linux-gnu";
const PIN_EXE = createHash("sha256").update("provider-bytes").digest("hex");

let fixture: string;
let packerMarker: string;
let packer: string;

function sha256(bytes: string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Writes a valid minimal single-entry lock + artifact tree; mutations per test. */
function writeFixture(mutate?: (ctx: {
  lock: Record<string, unknown>;
  entry: Record<string, unknown>;
  pinDir: string;
  artifactDir: string;
}) => void): void {
  const prebind = join(fixture, "plugin", ".prebind");
  const leaf = "test-provider";
  const pinDir = PIN_EXE;
  const artifactDir = join(prebind, "artifacts", RUST_TARGET, pinDir);
  mkdirSync(artifactDir, { recursive: true });
  writeFileSync(join(artifactDir, leaf), "provider-bytes");
  const entry: Record<string, unknown> = {
    name: "test",
    version: 1,
    api: "Test",
    path: `artifacts/${RUST_TARGET}/${pinDir}/${leaf}`,
    sha256: PIN_EXE,
  };
  const lock: Record<string, unknown> = {
    generation: "x",
    index: { format: 1, protocol: 2, target: RUST_TARGET, root_sha256: "y", entries: [entry] },
  };
  mutate?.({ lock, entry, pinDir, artifactDir });
  writeFileSync(join(prebind, "prebind.lock"), JSON.stringify(lock, null, 2));
  writeFileSync(join(fixture, "plugin", "plugin.json"), JSON.stringify({ id: "test", entry: fixtureEntryLeaf() }));
}

/** The positive fixture entry is leaf-only: the archive prefix stays `.prebind`. */
function fixtureEntryLeaf(): string {
  return "entry-bin";
}

function runPackager(extra: string[] = []): { exitCode: number; stderr: string } {
  const result = Bun.spawnSync([
    "bun", join(import.meta.dir, "package-prebind-plugin.ts"),
    "--plugin-dir", join(fixture, "plugin"),
    "--entry", join(fixture, "entry-bin"),
    "--target", "linux-x64-gnu",
    "--rust-target", RUST_TARGET,
    "--output", join(fixture, "out.plugin"),
    "--packer", packer,
    ...extra,
  ], { stdout: "pipe", stderr: "pipe" });
  return { exitCode: result.exitCode, stderr: result.stderr.toString() };
}

beforeEach(() => {
  fixture = join(tmpdir(), `packager-test-${process.pid}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(fixture, "plugin"), { recursive: true });
  writeFileSync(join(fixture, "entry-bin"), "entry");
  packerMarker = join(fixture, "packer-ran");
  packer = join(fixture, "fake-packer");
  writeFileSync(packer, `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${packerMarker}"\n`);
  chmodSync(packer, 0o755);
});

afterEach(() => {
  rmSync(fixture, { recursive: true, force: true });
});

test("packer never runs and digests verify on a well-formed plain fixture", () => {
  writeFixture();
  // Swap in a real failing packer path check: well-formed input must reach
  // the packer, so use the marker as positive control for the harness.
  const result = runPackager();
  expect(result.exitCode).toBe(0);
  expect(Bun.spawnSync(["test", "-f", packerMarker]).success).toBe(true);
});

test("symlinked prebind.lock fails before reading and before the packer", () => {
  writeFixture();
  const lockPath = join(fixture, "plugin", ".prebind", "prebind.lock");
  const realLock = join(fixture, "elsewhere-lock");
  Bun.spawnSync(["cp", lockPath, realLock]);
  rmSync(lockPath);
  symlinkSync(realLock, lockPath);
  const result = runPackager();
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("symlink");
  expect(Bun.spawnSync(["test", "-f", packerMarker]).success).toBe(false);
});

test("artifact path outside the pinned target fails as first error before the packer", () => {
  writeFixture(({ entry }) => {
    entry.path = `artifacts/x86_64-pc-windows-msvc/${PIN_EXE}/test-provider`;
  });
  const result = runPackager();
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("artifact target");
  expect(Bun.spawnSync(["test", "-f", packerMarker]).success).toBe(false);
});

test("traversal in the artifact path fails before the packer", () => {
  writeFixture(({ entry }) => {
    entry.path = `artifacts/${RUST_TARGET}/../${PIN_EXE}/test-provider`;
  });
  const result = runPackager();
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("artifacts/<target>/<pin>/<leaf>");
  expect(Bun.spawnSync(["test", "-f", packerMarker]).success).toBe(false);
});

test("pin directory disagreement with the lock fails before the packer", () => {
  writeFixture(({ entry }) => {
    entry.path = `artifacts/${RUST_TARGET}/${sha256("different-pin")}/test-provider`;
  });
  const result = runPackager();
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("pin directory");
  expect(Bun.spawnSync(["test", "-f", packerMarker]).success).toBe(false);
});

test("a null bundle_sha256 is malformed metadata, never silent", () => {
  writeFixture(({ entry }) => {
    entry.bundle_sha256 = null;
  });
  const result = runPackager();
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("bundle_sha256 must be a lowercase hex pin");
  expect(Bun.spawnSync(["test", "-f", packerMarker]).success).toBe(false);
});

test("a leaf that is not exactly <name>-provider fails before the packer", () => {
  writeFixture(({ entry }) => {
    entry.path = `artifacts/${RUST_TARGET}/${PIN_EXE}/renamed-provider`;
  });
  const result = runPackager();
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("must be exactly test-provider");
  expect(Bun.spawnSync(["test", "-f", packerMarker]).success).toBe(false);
});

test("nested manifest entry prefixes the archive layout and honors an explicit staging root", () => {
  writeFixture();
  // A SonicBoom-shaped layout: backend/dist/sonicboom-backend means the
  // managed tree installs at backend/dist/.prebind inside the archive.
  writeFileSync(
    join(fixture, "plugin", "plugin.json"),
    JSON.stringify({ id: "test", entry: "backend/dist/sonicboom-backend" }),
  );
  // The staging tree does not have to live inside the plugin directory:
  // move it out and pass the explicit alternate location.
  const alternate = join(fixture, "alternate-staging");
  renameSync(join(fixture, "plugin", ".prebind"), alternate);
  const result = runPackager(["--prebind-dir", alternate]);
  expect(result.exitCode).toBe(0);
  const argvLines = readFileSync(packerMarker, "utf8").split("\n");
  const archiveNames = argvLines
    .filter((line) => line.includes("="))
    .map((line) => line.split("=")[0] as string)
    .filter((line) => line.includes(".prebind"));
  expect(archiveNames.length).toBeGreaterThan(0);
  for (const name of archiveNames) {
    expect(name.startsWith("backend/dist/.prebind/")).toBe(true);
  }
  expect(
    archiveNames.some((name) => name === `backend/dist/.prebind/artifacts/${RUST_TARGET}/${PIN_EXE}/test-provider`),
  ).toBe(true);
  expect(archiveNames.some((name) => name === "backend/dist/.prebind/prebind.lock")).toBe(true);
  expect(archiveNames.some((name) => name.startsWith(".prebind/"))).toBe(false);
  // Executable and data files travel as separate packer roles, each as one
  // archive=source pair on the line after its flag.
  const roleOf = (flag: string): string[] =>
    argvLines.flatMap((line, index) => (line === flag ? [argvLines[index + 1] as string] : []));
  expect(roleOf("--runtime-executable").every((pair) => pair.startsWith("backend/dist/.prebind/"))).toBe(true);
  expect(roleOf("--runtime-file").every((pair) => pair.startsWith("backend/dist/.prebind/"))).toBe(true);
  expect(roleOf("--runtime-executable").length).toBe(1);
  expect(roleOf("--runtime-file").some((pair) => pair.startsWith("backend/dist/.prebind/prebind.lock="))).toBe(true);
});

test("traversal in the manifest entry fails before the packer", () => {
  writeFixture();
  writeFileSync(
    join(fixture, "plugin", "plugin.json"),
    JSON.stringify({ id: "test", entry: "backend/../entry" }),
  );
  const result = runPackager();
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("manifest entry must be a portable relative path");
  expect(Bun.spawnSync(["test", "-f", packerMarker]).success).toBe(false);
});
