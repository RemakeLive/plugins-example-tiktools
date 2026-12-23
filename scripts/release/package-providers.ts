// Plugin-owned packaging for the migrated Prebind consumer plugins.
//
// Usage: bun scripts/release/package-providers.ts <output-dir> <packer-path> <provider...>
//
// Every provider name must exactly match the shared inventory in
// scripts/lib/provider-consumers.ts. This command never builds providers
// and never installs pins — release/CI restore, provider builds and
// `cargo prebind install` are separate earlier steps; here the consumers
// are compiled with PREBIND_PACKAGED=1 and packed one archive each.

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { exeName, hostTarget, isSafeBundleName } from "../lib/prebind-assets.ts";
import { providerConsumers } from "../lib/provider-consumers.ts";

const root = resolve(import.meta.dir, "../..");

function fail(message: string): never {
  console.error(`package-providers: ${message}`);
  process.exit(1);
}

function run(command: string[], what: string): void {
  const result = Bun.spawnSync(command, { cwd: root, stdout: "inherit", stderr: "inherit" });
  if (!result.success) fail(`${what} failed: ${command.join(" ")}`);
}

const PLUGIN_TARGETS: Record<string, string> = {
  "x86_64-unknown-linux-gnu": "linux-x64-gnu",
  "x86_64-pc-windows-msvc": "win32-x64-msvc",
};

const ID_SAFE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const VERSION_SAFE = /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.+-]+)?$/;

const [outputArg, packerArg, ...selection] = Bun.argv.slice(2);
if (!outputArg || !packerArg) {
  fail("usage: bun scripts/release/package-providers.ts <output-dir> <packer-path> <provider...>");
}
if (selection.length === 0) fail("no providers selected");

const requested = new Set<string>();
const consumers = [];
for (const name of selection) {
  const consumer = providerConsumers.find((entry) => entry.provider === name);
  if (!consumer) fail(`unknown provider ${name} (known: ${providerConsumers.map((entry) => entry.provider).join(", ")})`);
  if (requested.has(name)) fail(`duplicate provider ${name}`);
  requested.add(name);
  consumers.push(consumer);
}

const outputDir = resolve(outputArg);
const packer = resolve(packerArg);
if (!existsSync(packer)) fail(`packer missing: ${packer}`);

const rustTarget = hostTarget();
const pluginTarget = PLUGIN_TARGETS[rustTarget];
if (!pluginTarget) fail(`no plugin target mapping for rust target ${rustTarget}`);

// Resolve the cargo target directory through cargo itself so a configured
// CARGO_TARGET_DIR is honored instead of hardcoding target/.
const metadata = Bun.spawnSync(["cargo", "metadata", "--locked", "--no-deps", "--format-version", "1"], {
  cwd: root,
  stdout: "pipe",
  stderr: "inherit",
});
if (!metadata.success) fail("cargo metadata failed");
const targetDirectory = JSON.parse(metadata.stdout.toString()).target_directory;
if (typeof targetDirectory !== "string" || targetDirectory.length === 0) {
  fail("cargo metadata did not report a target directory");
}

type Manifest = {
  id: string;
  version: string;
  runtime: string;
  ui?: { entry?: string };
};

const planned: {
  consumer: (typeof providerConsumers)[number];
  pluginDir: string;
  packageName: string;
  entry: string;
  prebindDir: string;
  output: string;
}[] = [];

for (const consumer of consumers) {
  const pluginDir = join(root, "plugins", consumer.plugin);
  const crateDir = join(pluginDir, consumer.crateDir ?? "");

  const manifestText = await Bun.file(join(pluginDir, "plugin.json")).text();
  const manifest = JSON.parse(manifestText) as Manifest;
  if (manifest.runtime !== "process") {
    fail(`${consumer.provider}: runtime must be process, got ${String(manifest.runtime)}`);
  }
  if (typeof manifest.id !== "string" || !ID_SAFE.test(manifest.id)) {
    fail(`${consumer.provider}: manifest id is not filename-safe: ${manifest.id}`);
  }
  if (typeof manifest.version !== "string" || !VERSION_SAFE.test(manifest.version)) {
    fail(`${consumer.provider}: manifest version is not filename-safe: ${manifest.version}`);
  }
  const uiEntry = manifest.ui?.entry;
  if (uiEntry !== undefined) {
    const portable =
      typeof uiEntry === "string" &&
      uiEntry.startsWith("ui/") &&
      uiEntry.split("/").every(isSafeBundleName);
    if (!portable) fail(`${consumer.provider}: ui.entry must be a portable ui/... relative path: ${uiEntry}`);
    if (!existsSync(join(pluginDir, uiEntry))) fail(`${consumer.provider}: ui.entry missing on disk: ${uiEntry}`);
  }

  const crateManifest = Bun.TOML.parse(await Bun.file(join(crateDir, "Cargo.toml")).text()) as {
    package?: { name?: string };
  };
  const packageName = crateManifest.package?.name;
  if (!packageName) fail(`${consumer.provider}: no package name in ${join(crateDir, "Cargo.toml")}`);

  planned.push({
    consumer,
    pluginDir,
    packageName,
    entry: join(targetDirectory, "release", exeName(consumer.binary)),
    prebindDir: join(crateDir, ".prebind"),
    output: join(outputDir, `${manifest.id}-${manifest.version}-${pluginTarget}.plugin`),
  });
}

// One cargo invocation for every selected consumer binary; each -p names the
// package read from its own crate manifest.
const build = ["cargo", "build", "--locked", "--release", "--bins"];
for (const plan of planned) build.push("-p", plan.packageName);
const buildResult = Bun.spawnSync(build, {
  cwd: root,
  stdout: "inherit",
  stderr: "inherit",
  env: { ...process.env, PREBIND_PACKAGED: "1" },
});
if (!buildResult.success) fail(`consumer build failed: ${build.join(" ")}`);

for (const plan of planned) {
  if (!existsSync(plan.entry)) fail(`built consumer binary missing: ${plan.entry}`);
  run(
    [
      "bun",
      "scripts/package-prebind-plugin.ts",
      "--plugin-dir",
      plan.pluginDir,
      "--prebind-dir",
      plan.prebindDir,
      "--entry",
      plan.entry,
      "--rust-target",
      rustTarget,
      "--target",
      pluginTarget,
      "--output",
      plan.output,
      "--packer",
      packer,
    ],
    `pack ${plan.consumer.provider}`,
  );
  console.log(`packed ${plan.consumer.provider}: ${plan.output}`);
}
