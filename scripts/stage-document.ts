// A pipe adapter for the native owner CLI. Never handle credentials here.
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pluginId } from '../plugins/stage-alerts/shared/index.ts';
import { projectValues, readProjects, storageLimit } from '../plugins/stage-alerts/shared/projects.ts';
import { portable, restore } from '../plugins/stage-alerts/shared/portable.ts';

const [command, record, local, assets] = process.argv.slice(2);
if (!/^[a-z][a-z0-9-]{0,63}$/.test(record ?? '') || !/^[A-Za-z0-9_-]{1,64}$/.test(local ?? '')) {
  throw Error('Supply export or restore, Cloud record ID and local document ID');
}
// Only a validated digest supplies the filename. Never overwrite an owner's file.
function read(hash: string) {
  if (!assets) throw Error('No local asset directory');
  const file = join(assets, hash + '.png');
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 8192) throw Error('Invalid asset');
  return readFileSync(file);
}

function write(hash: string, data: Uint8Array) {
  if (!assets) throw Error('No local asset directory');
  try {
    writeFileSync(join(assets, hash + '.png'), data, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST'
      && read(hash).equals(data))) throw error;
  }
}

const raw = await Bun.stdin.text();
if (raw.length > (command === 'export' ? storageLimit + 65536 : 65536)) throw Error('Stage input too large');
try {
  const input = JSON.parse(raw);
  if (command === 'export' && input.pluginId === pluginId) {
    const scene = readProjects(projectValues(input.values)).get(local);
    if (!scene) throw Error();
    const document = portable(scene, write);
    if (document.local_id !== local) throw Error();
    console.log(JSON.stringify({ id: record, document }));
  } else if (command === 'restore' && input.id === record) {
    console.log(JSON.stringify(restore(input.document, local, read)));
  } else throw Error();
} catch {
  console.error('Stage record rejected. Check the selected IDs, settings, version and local PNG directory.');
  process.exitCode = 1;
}
