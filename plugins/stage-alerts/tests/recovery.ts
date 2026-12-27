import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pixel } from './pixel.ts';
import { defaults } from '../shared/index.ts';
import { portable, restore } from '../shared/portable.ts';

const [server, client] = process.argv.slice(2);
if (!server || !client) throw Error('Supply the minimal-cloud and minimal-cloud-cli binaries');
const profile = await mkdtemp(join(tmpdir(), 'stage-recovery-'));
const store = join(profile, 'store');
const config = execFileSync(server, ['config', 'local']);
execFileSync(server, ['init', store, 'local'], { input: config });
const cloud = spawn(server, ['serve', store], { stdio: ['pipe', 'pipe', 'inherit'] });
try {
  cloud.stdin.end(config);
  const lines = createInterface({ input: cloud.stdout });
  const [address] = await Promise.race([
    once(lines, 'line'),
    once(lines, 'close').then(() => { throw Error('Server stopped before binding'); }),
  ]);
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const backend = { mode: 'local', origin: 'http://' + address };
  const cli = (operation: object) => JSON.parse(execFileSync(client, [], {
    input: JSON.stringify({ backend, operation }), timeout: 15000, encoding: 'utf8',
  }));
  const id = 'stage-fixture';
  const original = defaults('Gracias {name} por {gift}');
  original.gift.badge = false;
  original.winner.image = pixel;
  original.winner.position = 'right';
  original.winner.volume = 25;
  const assets = new Map<string, Uint8Array>();
  const document = portable(original, (key, value) => assets.set(key, value));
  const adapt = (command: string, input: object) => JSON.parse(execFileSync(process.execPath, [
    'scripts/stage-document.ts', command, id, original.document, profile,
  ], { input: JSON.stringify(input), encoding: 'utf8' }));
  const settings = { pluginId: 'tiktools.stage-alerts', values: { scene: JSON.stringify(original) } };
  assert.deepEqual(adapt('export', settings), { id, document });
  const second = { ...defaults(), document: 'second' };
  const otherSettings = { pluginId: settings.pluginId, values: {
    scene: JSON.stringify(second), projects: JSON.stringify([original]),
  } };
  assert.deepEqual(adapt('export', otherSettings), { id, document });
  const first = cli({ op: 'put', id, write: { expected_revision: 0, document } });
  const backup = cli({ op: 'export' });
  const next = cli({ op: 'put', id, write: { expected_revision: first.revision, document: portable(defaults()) } });
  cli({ op: 'restore', id, confirm: true, restore: {
    backup, source_revision: first.revision, expected_revision: next.revision,
  } });
  const result = cli({ op: 'get', id });
  assert.equal(result.id, id);
  assert.deepEqual(adapt('restore', result), original);
  assert.equal(result.revision, next.revision + 1);
  assert.throws(() => restore(result.document, original.document), /artwork/);
  assert.deepEqual(restore(result.document, original.document, hash => assets.get(hash)), original);
  console.log('Local overlay/v1 checkpoint and revision restore passed');
} finally {
  cloud.kill();
  if (cloud.exitCode === null && !cloud.signalCode) await once(cloud, 'exit');
  await rm(profile, { recursive: true, force: true });
}
