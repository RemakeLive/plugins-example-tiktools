import { $ } from 'bun';
import { cp, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { assertWidgetOutput } from './lib/widget-output.ts';
import { WIDGET_KINDS } from './lib/widget-kinds.ts';

const root = join(import.meta.dir, '..');
const output = join(root, 'dist', 'widgets');
const bundle = join(output, 'overlay');
await assertWidgetOutput(output);
await $`bun x --no-install vite build --config src/widgets/overlay/vite.config.ts`.cwd(root);
for (const name of ['index.html', 'vue.js', 'animejs.js']) {
  if (!(await stat(join(bundle, name))).isFile()) throw new Error(`Missing overlay asset: ${name}`);
}
// One document runtime serves every existing OBS browser-source URL.
for (const kind of WIDGET_KINDS) {
  const target = join(output, kind);
  await rm(target, { recursive: true, force: true });
  await cp(bundle, target, { recursive: true });
}
