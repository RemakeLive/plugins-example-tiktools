import { join, resolve } from 'node:path';
import { integerOption, parseCliArgs } from './lib/cli-args.ts';
import { serveStaticFiles } from './lib/static-server.ts';

// Local development server for the standalone widget bundles.
const repositoryRoot = resolve(import.meta.dir, '..');
const widgetsRoot = join(repositoryRoot, 'dist', 'widgets');

function portFromArgs(): number {
  const parsed = parseCliArgs(process.argv.slice(2), { values: ['--port'] });
  const env = Number(process.env.WIDGETS_TEST_PORT ?? 18789);
  const fallback = Number.isInteger(env) && env >= 1 && env <= 65535 ? env : 18789;
  return integerOption(parsed, '--port', fallback, { min: 1, max: 65535 });
}

const port = portFromArgs();

const WIDGET_KINDS = ['follow', 'gift', 'chat', 'share', 'subscribe', 'likes', 'ranking', 'cloud-overlay', 'overlay'];

const missing: string[] = [];
for (const kind of WIDGET_KINDS) {
  if (!(await Bun.file(join(widgetsRoot, kind, 'index.html')).exists())) {
    missing.push(`${kind}/index.html`);
  }
}
if (missing.length > 0) {
  throw new Error(`Widget assets missing under ${widgetsRoot}: ${missing.join(', ')}. Run \`bun run widgets\` first.`);
}

await serveStaticFiles({
  root: widgetsRoot,
  port,
  allowedTopLevels: WIDGET_KINDS,
});

console.log(`Serving widget assets from ${widgetsRoot} at http://127.0.0.1:${port}/`);
