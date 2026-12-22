// Private v3 overlay backups. Download never installs or executes source.
import { writeFile } from 'node:fs/promises';
import { documentBytes, sourceBytes } from './widget-source.ts';

const base = 'https://remakebackend-production-a872.up.railway.app/api/v3/overlays';
type Request = (method: string, path: string, body?: object) => Promise<Record<string, unknown>>;

function overlay(id: unknown) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) {
    throw Error('Expected a Cloud overlay UUID');
  }
  return '/' + id;
}

function number(input: string) {
  if (!/^[1-9]\d*$/.test(input) || !Number.isSafeInteger(Number(input))) throw Error('Invalid revision');
  return Number(input);
}

export async function cloud(request: Request, action: string, args: string[]) {
  if (action === 'list' && args.length <= 1) {
    const path = args.length ? overlay(args[0]) + '/revisions' : '';
    const items = [];
    const seen = new Set<string>();
    let query = '';
    for (;;) {
      const page = await request('GET', path + query);
      if (!Array.isArray(page.items) || (args.length && page.id !== args[0])) throw Error('Unexpected list');
      for (const item of page.items) {
        items.push({ id: args[0] ?? item.id, revision: item.revision, name: item.name, current: item.current });
      }
      const cursor = page.nextCursor;
      if (cursor === null) return items;
      if (typeof cursor !== 'string' || !cursor || seen.has(cursor) || seen.size >= 1000) throw Error('Invalid cursor');
      seen.add(cursor);
      query = '?cursor=' + encodeURIComponent(cursor);
    }
  }
  if (action === 'download' && args.length === 3) {
    const [id, value, output] = args;
    const revision = number(value);
    const result = await request('GET', overlay(id) + '/revisions/' + revision);
    if (result.id !== id || result.revision !== revision || result.schemaVersion !== 2) {
      throw Error('Cloud revision mismatch');
    }
    await writeFile(output, documentBytes(result.document), { flag: 'wx', mode: 0o600 });
    return { id, revision, reviewRequired: true };
  }
  if (args.at(-1) !== '--confirm') throw Error('Explicit confirmation required');
  if (action === 'prune' && args.length === 3) {
    const keepRevisions = number(args[1]);
    if (keepRevisions > 100) throw Error('Keep between 1 and 100 revisions');
    const reply = await request('POST', overlay(args[0]) + '/prune', { keepRevisions });
    const count = reply.deletedRevisions;
    if (reply.id !== args[0] || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw Error('Pruning not confirmed');
    }
    return { id: args[0], deletedRevisions: count };
  }
  if (action === 'delete-all' && args.length === 2) {
    const reply = await request('DELETE', overlay(args[0]));
    if (reply.id !== args[0] || reply.deleted !== true) throw Error('Deletion not confirmed');
    return { deleted: args[0] };
  }
  if (action === 'backup' && (args.length === 3 || args.length === 5)) {
    const [root, local, remote, expected] = args;
    const document = JSON.parse(documentBytes(JSON.parse((await sourceBytes(root, local)).toString())).toString());
    const update = args.length === 5;
    const result = update
      ? await request('POST', overlay(remote) + '/revisions', { document, expectedRevision: number(expected) })
      : await request('POST', '', { document });
    overlay(result.id);
    if ((update && result.id !== remote) || result.revision !== (update ? number(expected) + 1 : 1)) {
      throw Error('Backup response mismatch. Check the list before retrying');
    }
    return { id: result.id, revision: result.revision };
  }
  throw Error('Expected list, download, backup, prune or delete-all with the documented arguments');
}

if (import.meta.main) {
  if (process.stdin.isTTY) throw Error('Supply the owner session on a private input pipe');
  const token = (await Bun.stdin.text()).trim();
  if (!token || /\s/.test(token)) throw Error('Expected a single session value');
  const request: Request = async (method, path, body) => {
    const response = await fetch(base + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw Error('Cloud request failed with HTTP ' + response.status);
    return await response.json();
  };
  console.log(JSON.stringify(await cloud(request, process.argv[2], process.argv.slice(3)), null, 2));
}
