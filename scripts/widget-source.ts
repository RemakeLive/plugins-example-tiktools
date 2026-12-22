// Owner-only companion to widget-revisions. Keep editable sources private.
import { spawnSync } from 'node:child_process';
import { isAbsolute, join, resolve } from 'node:path';
import { lstat, readdir } from 'node:fs/promises';
import { DOC_ID, readManifest } from '../src/widgets/runtime/manifest.ts';
import { digest, directory, encode, file, publish, saveRevision, writePrivateCopy } from './widget-revisions.ts';

export function documentBytes(input: unknown): Buffer {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected a widget source');
  const { title, template, behavior } = input as Record<string, unknown>;
  if (Object.keys(input).length !== 3 || typeof title !== 'string' || !title.trim()
    || [...title].length > 120 || /[\x00-\x1f\x7f]/.test(title) || typeof template !== 'string'
    || Buffer.byteLength(template) > 32768 || !template.includes('<template')) throw Error('Invalid source');
  const manifest = readManifest({ id: 'check', js: 'a.js', css: 'a.css', behavior }, 'check');
  if (!manifest) throw Error('Invalid behavior');
  const bytes = Buffer.from(JSON.stringify({ title, template, behavior }, null, 2) + '\n');
  if (bytes.length > 65536) throw Error('Source too large');
  return bytes;
}

function compile(id: string, bytes: Buffer) {
  const bin = process.env.TIKTOOLS_TOOLCHAIN_BIN;
  if (!bin || !isAbsolute(bin)) throw Error('Set TIKTOOLS_TOOLCHAIN_BIN to the trusted compiler absolute path');
  const { template: source, behavior } = JSON.parse(bytes.toString());
  const config = { source, behavior, scope: '[data-widget-doc="' + id + '"]' };
  const request = Buffer.from(JSON.stringify({
    protocolVersion: 1, id: 'edit', method: 'call',
    payload: { type: 'action', action: { typeId: 'tiktools.toolchain.compileWidget', config } },
  }));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(request.length);
  const result = spawnSync(bin, [], {
    env: {}, input: Buffer.concat([header, request]), timeout: 15000, maxBuffer: 8 * 1024 * 1024,
  });
  const data = result.stdout;
  if (result.status !== 0 || !data || data.length < 4 || data.readUInt32LE() !== data.length - 4) {
    throw Error('Widget compiler unavailable or incomplete response');
  }
  const reply = JSON.parse(data.subarray(4).toString());
  const output = reply.result?.result?.compiled;
  if (reply.protocolVersion !== 1 || reply.id !== 'edit' || !reply.ok || typeof output?.js !== 'string'
    || !output.js || typeof output.css !== 'string') throw Error('Template rejected by the widget compiler');
  return { behavior, js: Buffer.from(output.js), css: Buffer.from(output.css) };
}

async function paths(root: string, id: string, create = false) {
  if (!root || !id || !DOC_ID.test(id)) throw Error('Expected data root and local document ID');
  const plugin = resolve(root, 'tiktools.event-gateway');
  const docs = join(plugin, 'documents');
  const sources = join(plugin, 'private-widget-sources');
  const folder = join(sources, id);
  await directory(plugin);
  await directory(docs);
  await directory(sources, create);
  await directory(folder, create);
  return { docs, folder, manifest: join(docs, id + '.json') };
}

export async function sourceBytes(root: string, id: string, key?: string) {
  const { folder, manifest } = await paths(root, id);
  if (key === undefined) {
    const current = JSON.parse((await file(manifest)).toString());
    if (!readManifest(current, id)) throw Error('Invalid publication');
    key = current.sourceRevision;
  }
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw Error('Select a private source revision');
  const bytes = await file(join(folder, key), 65536);
  if (digest(bytes) !== key) throw Error('Damaged source');
  return bytes;
}

export async function saveSource(root: string, id: string, input: unknown, confirm?: string) {
  if (confirm !== '--confirm') throw Error('Review the template and confirm publication');
  const bytes = documentBytes(input);
  const { docs, folder, manifest } = await paths(root, id, true);
  const exists = await lstat(manifest).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (exists && !exists.isFile()) throw Error('Expected a regular manifest');
  const { behavior, js, css } = compile(id, bytes);
  const sourceRevision = digest(bytes);
  await saveRevision(folder, sourceRevision, bytes);
  const data = Buffer.from(JSON.stringify({ id, sourceRevision, behavior, js: 'source.js', css: 'source.css' }));
  await publish(docs, id, encode(data, js, css), !exists);
  return sourceRevision;
}

export async function edit(root: string, action: string, id: string, arg?: string, revisionOrConfirm?: string) {
  if (action === 'history' || action === 'list') {
    const { folder } = await paths(root, id);
    const keys = (await readdir(folder)).filter(name => /^[a-f0-9]{64}$/.test(name)).sort();
    return action === 'history' ? JSON.stringify(keys) : keys;
  }
  if (action === 'open' && arg) {
    await writePrivateCopy(arg, await sourceBytes(root, id, revisionOrConfirm));
    return id;
  }
  if (action === 'repair' || action === 'save') {
    if (!arg) throw Error('Expected a revision or a private source file');
    const bytes = action === 'repair' ? await sourceBytes(root, id, arg) : await file(arg, 65536);
    return saveSource(root, id, JSON.parse(bytes.toString()), revisionOrConfirm);
  }
  throw Error('Expected open, list, save or repair');
}

if (import.meta.main) {
  const [, , root, action, id, arg, confirm] = process.argv;
  console.log(await edit(root, action, id, arg, confirm));
}
