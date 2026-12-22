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
} else {
  console.error("usage: bun scripts/providers.ts <build|pins|verify|hash-inputs> [provider...]");
  process.exit(1);
}
