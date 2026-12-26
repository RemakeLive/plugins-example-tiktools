import { realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { integerOption, parseCliArgs } from './lib/cli-args.ts';
import { serveStaticFiles } from './lib/static-server.ts';
import { WIDGET_KINDS } from './lib/widget-kinds.ts';
import { widgetSnapshots } from './lib/widget-snapshots.ts';
import { directory } from './widget-revisions.ts';

// Local development server for the standalone widget bundles.
const repositoryRoot = resolve(import.meta.dir, '..');
const widgetsRoot = join(repositoryRoot, 'dist', 'widgets');

const parsed = parseCliArgs(process.argv.slice(2), { values: ['--port', '--owner-dir', '--snapshot-doc'] });
const env = Number(process.env.WIDGETS_TEST_PORT ?? 18789);
const fallback = Number.isInteger(env) && env >= 1 && env <= 65535 ? env : 18789;
const port = integerOption(parsed, '--port', fallback, { min: 1, max: 65535 });
const owner = parsed.values.get('--owner-dir');
const kinds = [...WIDGET_KINDS, 'overlay'];
let documents: string | undefined;
if (owner !== undefined) {
  if (!owner.trim()) throw new Error('Select an owner directory');
  await directory(resolve(owner));
  const ownerRoot = await realpath(owner);
  const publicRoot = await realpath(widgetsRoot);
  if (ownerRoot === publicRoot || ownerRoot.startsWith(publicRoot + sep)) {
    throw new Error('Keep the owner directory outside the widget build output');
  }
  documents = join(ownerRoot, 'documents');
  await directory(documents);
}

const missing: string[] = [];
for (const kind of kinds) {
  if (!(await Bun.file(join(widgetsRoot, kind, 'index.html')).exists())) {
    missing.push(`${kind}/index.html`);
  }
}
if (missing.length > 0) {
  throw new Error(`Widget assets missing under ${widgetsRoot}: ${missing.join(', ')}. Run \`bun run widgets\` first.`);
}

const snapshotId = parsed.values.get('--snapshot-doc');
const origin = new URL(`http://127.0.0.1:${port}`).origin;
if (snapshotId !== undefined && !documents) throw new Error('--snapshot-doc requires --owner-dir');
if (snapshotId !== undefined && process.stdin.isTTY) throw new Error('Pipe the native CLI events into stdin');
const snapshots = snapshotId !== undefined && documents ? await widgetSnapshots(documents, snapshotId, origin) : undefined;

await serveStaticFiles({
  root: widgetsRoot,
  port,
  allowedTopLevels: kinds,
  respond: snapshots?.respond,
  ...(documents && {
    base: '/widgets/',
    expectedHost: new URL(origin).host,
    mount: {
      prefix: 'cloud-overlay/documents/',
      root: documents,
      fileName: /^(?:[A-Za-z0-9_-]{1,64}\.json|[A-Za-z0-9_-]+\.(?:js|css))$/,
    },
    headers: { 'X-Content-Type-Options': 'nosniff' },
  }),
});

if (snapshots) {
  console.log(snapshots.url);
  process.stdin.setEncoding('utf8');
  void snapshots.consume(process.stdin);
} else console.log(`Serving widget assets from ${widgetsRoot} at http://127.0.0.1:${port}${documents ? '/widgets/' : '/'}`);
