import { $ } from 'bun';
import { cp, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { assertWidgetOutput } from './lib/widget-output.ts';
import { GATEWAY_WIDGET_KINDS } from './lib/gateway-widgets.ts';

const root = join(import.meta.dir, '..');
const output = join(root, 'dist', 'widgets');
const bundle = join(output, 'overlay');
const stage = process.argv.includes('--stage');
const destination = join(root, 'plugins', 'event-gateway', 'dist', 'widgets');
await assertWidgetOutput(output);
if (stage) await assertWidgetOutput(destination);
const build = $`bun x --no-install vite build --config src/widgets/overlay/vite.config.ts`.cwd(root);
if (stage) build.env({ ...process.env, VITE_TIKTOOLS_WIDGET_TEST_HOOK: '0', NODE_ENV: 'production' });
await build;
for (const name of ['index.html', 'vue.js', 'animejs.js']) {
  if (!(await stat(join(bundle, name))).isFile()) throw new Error(`Missing overlay asset: ${name}`);
}
// One document runtime serves every existing OBS browser-source URL.
for (const kind of GATEWAY_WIDGET_KINDS) {
  const target = join(output, kind);
  await rm(target, { recursive: true, force: true });
  await cp(bundle, target, { recursive: true });
}

// Only the catalog packager owns this generated subtree. Never copy the
// entire output root, which can contain other builds or local documents.
if (stage) {
  await rm(destination, { recursive: true, force: true });
  for (const kind of ['overlay', ...GATEWAY_WIDGET_KINDS]) {
    await cp(join(output, kind), join(destination, kind), { recursive: true });
  }
}

// The desktop companion is private to the owner, outside the HTTP widget tree.
if (stage) {
  const owner = join(destination, '..', 'owner');
  await rm(owner, { recursive: true, force: true });
  for (const name of [
    'scripts/widget_editor.py', 'scripts/widget-cloud.ts', 'scripts/widget-source.ts',
    'scripts/widget-revisions.ts', 'src/widgets/runtime/manifest.ts', 'src/widgets/runtime/document.ts',
  ]) {
    await cp(join(root, name), join(owner, name));
  }
}
