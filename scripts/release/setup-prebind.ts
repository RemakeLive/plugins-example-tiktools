// Build the pinned CLI and optional packer in runner temp. Cargo resolves the SDK.
import { appendFileSync, existsSync, mkdtempSync, mkdirSync, copyFileSync } from 'node:fs';
import { prebindRevision } from '../check-prebind.ts';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const pins = {
  prebind: prebindRevision,
  packer: '19944ef50aac0947af3326504ad97b6b9fcc3ced',
};

const repositories = {
  prebind: 'https://github.com/RemakeLive/prebind',
  packer: 'https://github.com/RemakeLive/remakelive-studio-toolchain',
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

const cliOnly = process.argv.includes('--cli-only');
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

// Install the CLI as a Cargo subcommand.
const bin = join(temp, 'bin');
mkdirSync(bin, { recursive: true });
copyFileSync(builder, join(bin, `cargo-prebind${suffix}`));
appendFileSync(process.env.GITHUB_PATH!, `${bin}\n`);
console.log(`cargo-prebind available at ${join(bin, `cargo-prebind${suffix}`)}`);

// Unless --cli-only, the pinned packer follows the same source-pinned path.
if (!cliOnly) {
  const packerSource = fetchPinned('packer');
  const packerTarget = join(temp, 'packer-target');
  run('cargo', ['build', '--release', '--locked', '-p', 'tiktools-plugin-devkit', '--target-dir', packerTarget], packerSource, cargoEnv);
  const packer = join(packerTarget, 'release', `tiktools-plugin${suffix}`);
  if (!existsSync(packer)) fail(`packer binary missing after build: ${packer}`);
  appendFileSync(process.env.GITHUB_ENV!, `PACKER_EXE=${packer}\n`);
  console.log(`PACKER_EXE=${packer}`);
}

console.log('setup-prebind: done');
