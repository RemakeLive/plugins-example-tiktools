// A pipe adapter for the native owner CLI. Never handle credentials here.
import { pluginId } from '../plugins/stage-alerts/shared/index.ts';
import { portable, restore } from '../plugins/stage-alerts/shared/portable.ts';

const [command, record, local] = process.argv.slice(2);
if (!/^[a-z][a-z0-9-]{0,63}$/.test(record ?? '') || !/^[A-Za-z0-9_-]{1,64}$/.test(local ?? '')) {
  throw Error('Supply export or restore, Cloud record ID and local document ID');
}
const raw = await Bun.stdin.text();
if (raw.length > 65536) throw Error('Stage input too large');
try {
  const input = JSON.parse(raw);
  if (command === 'export' && input.pluginId === pluginId) {
    const document = portable(JSON.parse(input.values.scene));
    if (document.local_id !== local) throw Error();
    console.log(JSON.stringify({ id: record, document }));
  } else if (command === 'restore' && input.id === record) {
    console.log(JSON.stringify(restore(input.document, local)));
  } else throw Error();
} catch {
  console.error('Stage record rejected. Check the selected IDs, settings and version.');
  process.exitCode = 1;
}
