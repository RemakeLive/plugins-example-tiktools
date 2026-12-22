// Provider build/pin/verify lifecycle for project-owned Prebind providers.
// Usage: bun scripts/providers.ts <build|pins|verify|hash-inputs> [provider...]
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, copyFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const root = process.cwd();
const providersDir = join(root, "providers");

function hashFile(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}
function hashTree(dir: string): string {
  const hash = createHash("sha256");
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === "target") continue;
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile()) { hash.update(entry.name); hash.update(readFileSync(p)); }
    }
  };
  walk(dir);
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
const all = providers().filter((p) => selected.length === 0 || selected.includes(p));

if (command === "hash-inputs") {
  for (const p of all) {
    console.log(`${p} ${hashTree(join(providersDir, "crates", p))}`);
  }
} else if (command === "build") {
  for (const p of all) {
    console.log(`building ${p} (input hash ${hashTree(join(providersDir, "crates", p))})`);
    run(["cargo", "build", "--release", "--locked", "--offline", "-p", p], providersDir);
  }
  // stage binaries + pins into providers/dist/<name>/
  for (const p of all) {
    const exe = join(providersDir, "target", "release", process.platform === "win32" ? `${p}.exe` : p);
    if (!existsSync(exe)) throw Error(`missing built binary ${exe}`);
    const dist = join(providersDir, "dist", p);
    mkdirSync(dist, { recursive: true });
    copyFileSync(exe, join(dist, process.platform === "win32" ? `${p}.exe` : p));
    // Companion shared libraries hard-NEEDED by the binary (e.g. ort's
    // libwebgpu_dawn). The rpath is $ORIGIN, so they must travel next to
    // the provider everywhere it is staged.
    const companions: string[] = [];
    for (const entry of readdirSync(join(providersDir, "target", "release"))) {
      if (/^(libwebgpu.*\.so.*|webgpu_dawn\.dll|onnxruntime.*\.(dll|so.*)|libonnxruntime.*\.so.*)$/.test(entry)) {
        copyFileSync(join(providersDir, "target", "release", entry), join(dist, entry));
        companions.push(entry);
      }
    }
    writeFileSync(join(dist, "sha256.txt"), hashFile(exe) + "\n");
    writeFileSync(join(dist, "companions.json"), JSON.stringify(companions) + "\n");
    console.log(`${p}: sha256=${hashFile(exe)}`);
  }
} else if (command === "pins") {
  for (const p of all) {
    const dist = join(providersDir, "dist", p);
    const exe = join(dist, process.platform === "win32" ? `${p}.exe` : p);
    console.log(`${p}=${hashFile(exe)}`);
  }
} else if (command === "verify") {
  let failed = false;
  for (const p of all) {
    const dist = join(providersDir, "dist", p);
    const exe = join(dist, process.platform === "win32" ? `${p}.exe` : p);
    const recorded = readFileSync(join(dist, "sha256.txt"), "utf8").trim();
    const actual = hashFile(exe);
    if (recorded !== actual) { console.error(`${p}: pin mismatch ${recorded} != ${actual}`); failed = true; }
    else console.log(`${p}: pin verified`);
  }
  if (failed) process.exit(1);
} else if (command === "install") {
  // Re-run cargo prebind add+install for every consumer plugin so the
  // gitignored .prebind/ staging regenerates on a clean checkout. The
  // pins recorded in each plugin manifest are the committed truth; this
  // rewires the machine-local contract/binary paths to this checkout.
  const consumers: [string, string, string][] = [["plugins/textintel", "textintel-engine", "textintel"], ["plugins/moderation", "moderation-d1", "moderation"], ["plugins/audio-process", "audio-rodio", "audio"], ["plugins/vad", "vad-capture", "vad"]];
  for (const [plugin, provider, api] of consumers) {
    const exe = join(providersDir, "dist", provider, process.platform === "win32" ? `${provider}.exe` : provider);
    if (!existsSync(exe)) throw Error(`build the provider first: missing ${exe}`);
    const pin = hashFile(exe);
    const contract = join(providersDir, "crates", provider, "contract.json");
    // add refuses an already-configured target; re-pinning is a deliberate
    // remove+add so CI and clean checkouts converge on the fresh build.
    Bun.spawnSync(["cargo", "prebind", "remove", api, "--manifest-path", join(plugin, "Cargo.toml")], { stderr: "inherit" });
    run(["cargo", "prebind", "add", api, "--manifest-path", join(plugin, "Cargo.toml"),
      "--contract", contract, "--provider", exe, "--sha256", pin]);
    // cargo prebind install stages only the provider executable and runs it
    // for the staging handshake, so companion libraries must already sit in
    // the pin directory before install: pre-create it from the known pin.
    const distDir = join(providersDir, "dist", provider);
    const companionsFile = join(distDir, "companions.json");
    const artifactDir = join(plugin, ".prebind", "artifacts", process.platform === "win32" ? "x86_64-pc-windows-msvc" : "x86_64-unknown-linux-gnu", pin);
    if (existsSync(companionsFile) && JSON.parse(readFileSync(companionsFile, "utf8")).length > 0) {
      mkdirSync(artifactDir, { recursive: true });
      // install verifies owner-only permissions up the managed tree.
      // Every ancestor inside the managed tree, deepest first.
      let dir = artifactDir;
      while (dir !== join(plugin) && dir.includes(".prebind")) {
        chmodSync(dir, 0o700);
        dir = join(dir, "..");
      }
      for (const companion of JSON.parse(readFileSync(companionsFile, "utf8"))) {
        copyFileSync(join(distDir, companion), join(artifactDir, companion));
      }
    }
    run(["cargo", "prebind", "install", "--manifest-path", join(plugin, "Cargo.toml")]);
    // Re-copy after install in case staging rewrote the directory contents.
    if (existsSync(companionsFile)) {
      for (const companion of JSON.parse(readFileSync(companionsFile, "utf8"))) {
        copyFileSync(join(distDir, companion), join(artifactDir, companion));
      }
    }
    console.log(`${api}: installed at pin ${pin}`);
  }
} else {
  console.error("usage: bun scripts/providers.ts <build|pins|verify|hash-inputs|install> [provider...]");
  process.exit(1);
}
