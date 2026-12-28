import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const uiRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
export const pluginRoot = join(uiRoot, '..');
export const repoRoot = join(pluginRoot, '..', '..');
export const stageParent = join(tmpdir(), 'tiktools-sonicboom-e2e-stage');

const manifest = JSON.parse(readFileSync(join(pluginRoot, 'plugin.json'), 'utf8')) as {
  id: string;
  entry: string;
};

export const pluginId = manifest.id;
export const backendEntry = manifest.entry;
export const stagedPluginRoot = join(stageParent, pluginId);

function installer(root: string) {
  return ['scripts/build/install-tools.ts', 'scripts/install-tools.ts']
    .find(file => existsSync(join(root, file)));
}

export function tiktoolsCheckout(): string {
  const candidates = process.env.TIKTOOLS_APP_DIR
    ? [process.env.TIKTOOLS_APP_DIR]
    : ['remakelive-studio', 'TikTools-app', 'Tiktok-Live-APPv3'].map(dir => join(repoRoot, '..', dir));
  for (const candidate of candidates) {
    if (installer(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    'RemakeLive Studio checkout not found; set TIKTOOLS_APP_DIR so the SonicBoom no-build UI can be staged by tiktools-plugin devkit',
  );
}

export function devkitBinary(): string {
  const configured = process.env.TIKTOOLS_DEVKIT;
  if (configured) return /[\\/]/.test(configured) ? resolve(configured) : configured;
  const cwd = tiktoolsCheckout();
  const script = installer(cwd);
  if (!script) throw new Error('RemakeLive Studio tool installer is missing');
  const result = Bun.spawnSync({
    cmd: [process.execPath, script, '--devkit-path'],
    cwd,
    stderr: 'inherit',
  });
  if (result.exitCode !== 0) throw new Error('Unable to resolve the pinned developer CLI');
  return result.stdout.toString().trim();
}
