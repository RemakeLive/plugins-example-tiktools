// Provider build/pin/verify lifecycle for project-owned Prebind providers.
// Usage: bun scripts/providers.ts <build|pins|verify|hash-inputs> [provider...]
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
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
    writeFileSync(join(dist, "sha256.txt"), hashFile(exe) + "\n");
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
  const consumers: [string, string][] = [["plugins/textintel", "textintel-engine"]];
  for (const [plugin, provider] of consumers) {
    const exe = join(providersDir, "dist", provider, process.platform === "win32" ? `.exe` : provider);
    if (!existsSync(exe)) throw Error(`build the provider first: missing `);
    const pin = hashFile(exe);
    const contract = join(providersDir, "crates", provider, "contract.json");
    // add refuses an already-configured target; re-pinning is a deliberate
    // remove+add so CI and clean checkouts converge on the fresh build.
    Bun.spawnSync(["cargo", "prebind", "remove", "textintel", "--manifest-path", join(plugin, "Cargo.toml")], { stderr: "inherit" });
    run(["cargo", "prebind", "add", "textintel", "--manifest-path", join(plugin, "Cargo.toml"),
      "--contract", contract, "--provider", exe, "--sha256", pin]);
    run(["cargo", "prebind", "install", "--manifest-path", join(plugin, "Cargo.toml")]);
    console.log(`: installed textintel at pin `);
  }
} else {
  console.error("usage: bun scripts/providers.ts <build|pins|verify|hash-inputs|install> [provider...]");
  process.exit(1);
}
