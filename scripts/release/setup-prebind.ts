// Release-path Prebind toolchain bootstrap: verifies the tracked vendor SDK,
// then builds the exact pinned experimental Prebind CLI and packer from source
// in ephemeral runner temp, exports+verifies the pinned SDK and overlays ONLY
// the verified crates into this checkout's vendor tree. Because the overlay
// rewrites vendored files in the checkout, the script refuses to run outside
// an ephemeral CI runner (RUNNER_TEMP + GITHUB_ENV + GITHUB_PATH must exist).
//
// Usage: bun scripts/release/setup-prebind.ts [--sdk-only]
//   --sdk-only   skip the packer build (future CI reuse)

import { appendFileSync, cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const pins = {
  prebind: '8144a9d4c15f2133ff15b6dfd7a7a76996816a2f',
  packer: '89c805252401229a5a31d057c62c52311db42b4b',
};

const repositories = {
  prebind: 'https://github.com/RemakeLive/prebind',
  packer: 'https://github.com/RemakeLive/tiktools-toolchain',
};

function fail(message: string): never {
  console.error(`setup-prebind: ${message}`);
  process.exit(1);
}

function run(command: string, args: string[], cwd?: string, extraEnv?: Record<string, string>): void {
  console.log(`$ ${[command, ...args].join(' ')}`);
  const result = Bun.spawnSync([command, ...args], {
    cwd,
    stdout: 'inherit',
    stderr: 'inherit',
    env: extraEnv ? { ...process.env, ...extraEnv } : undefined,
  });
  if (!result.success) fail(`${command} exited with code ${result.exitCode}`);
}

function capture(command: string, args: string[], cwd?: string): string {
  const result = Bun.spawnSync([command, ...args], { cwd, stdout: 'pipe', stderr: 'inherit' });
  if (!result.success) fail(`${command} exited with code ${result.exitCode}`);
  return result.stdout.toString();
}

for (const required of ['RUNNER_TEMP', 'GITHUB_ENV', 'GITHUB_PATH']) {
  if (!process.env[required]) {
    fail(`refusing to run outside an ephemeral CI runner: ${required} is not set`);
  }
}

const sdkOnly = process.argv.includes('--sdk-only');
const checkout = resolve('.');
if (!existsSync(join(checkout, 'vendor/prebind-sdk/crates'))) {
  fail('vendor/prebind-sdk/crates missing; run from the plugin checkout root');
}

// The tracked vendor reference state is always verified first; the overlay
// below only ever replaces it inside this ephemeral CI checkout.
run('bun', ['scripts/vendor-sdk.ts', 'verify'], checkout);

const temp = mkdtempSync(join(resolve(process.env.RUNNER_TEMP ?? tmpdir()), 'prebind-tools-'));
console.log(`toolchain workspace: ${temp}`);

function fetchPinned(kind: keyof typeof pins): string {
  const dir = join(temp, `${kind}-src`);
  mkdirSync(dir, { recursive: true });
  run('git', ['init', '-q', dir]);
  run('git', ['-C', dir, 'fetch', '-q', '--depth', '1', repositories[kind], pins[kind]]);
  run('git', ['-C', dir, 'checkout', '-q', '--detach', 'FETCH_HEAD']);
  const head = capture('git', ['-C', dir, 'rev-parse', 'HEAD']).trim();
  if (head !== pins[kind]) fail(`${kind} checkout HEAD ${head} does not equal the pin ${pins[kind]}`);
  return dir;
}

const cargoEnv = { CARGO_NET_GIT_FETCH_WITH_CLI: 'true' };

// 1. Pinned Prebind CLI, built in an isolated target dir.
const prebindSource = fetchPinned('prebind');
const prebindTarget = join(temp, 'prebind-target');
run('cargo', ['build', '--release', '--locked', '-p', 'prebind-builder', '--target-dir', prebindTarget], prebindSource, cargoEnv);
const suffix = process.platform === 'win32' ? '.exe' : '';
const builder = join(prebindTarget, 'release', `prebind-builder${suffix}`);
if (!existsSync(builder)) fail(`prebind-builder binary missing after build: ${builder}`);

// 2. Export the pinned SDK, parse the self-reported pin, verify before use.
const sdkDir = join(temp, 'sdk');
const exported = capture(builder, ['prebind', 'sdk', 'export', sdkDir], prebindSource).replace(/\r\n/g, '\n');
const pin = /^index_sha256=([0-9a-f]{64})$/m.exec(exported)?.[1];
if (!pin) fail('sdk export did not report an index_sha256 pin');
console.log(`exported sdk pin: ${pin}`);
run(builder, ['prebind', 'sdk', 'verify', sdkDir, pin], prebindSource);

// 3. Overlay only the verified crates into the checkout vendor; the tracked
// tree remains the blessed state everywhere outside this runner.
for (const entry of readdirSync(join(sdkDir, 'crates'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const target = join(checkout, 'vendor/prebind-sdk/crates', entry.name);
  rmSync(target, { recursive: true, force: true });
  cpSync(join(sdkDir, 'crates', entry.name), target, { recursive: true });
}
console.log(`overlaid sdk crates: ${readdirSync(join(sdkDir, 'crates')).join(' ')}`);

// 4. The CLI itself joins PATH as a cargo subcommand binary.
const bin = join(temp, 'bin');
mkdirSync(bin, { recursive: true });
copyFileSync(builder, join(bin, `cargo-prebind${suffix}`));
appendFileSync(process.env.GITHUB_PATH!, `${bin}\n`);
console.log(`cargo-prebind available at ${join(bin, `cargo-prebind${suffix}`)}`);

// 5. Unless --sdk-only, the pinned packer follows the same source-pinned path.
if (!sdkOnly) {
  const packerSource = fetchPinned('packer');
  const packerTarget = join(temp, 'packer-target');
  run('cargo', ['build', '--release', '--locked', '-p', 'tiktools-plugin-devkit', '--target-dir', packerTarget], packerSource, cargoEnv);
  const packer = join(packerTarget, 'release', `tiktools-plugin${suffix}`);
  if (!existsSync(packer)) fail(`packer binary missing after build: ${packer}`);
  appendFileSync(process.env.GITHUB_ENV!, `PACKER_EXE=${packer}\n`);
  console.log(`PACKER_EXE=${packer}`);
}

console.log('setup-prebind: done');
