// Offline owner tool. Backups contain executable widget assets and must
// never be written into the gateway's served documents or package tree.
import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DOC_ID, readManifest } from '../src/widgets/runtime/manifest.ts';

const revisionId = /^[a-f0-9]{64}$/;
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const maxFile = 8 * 1024 * 1024;

async function directory(path: string, create = false) {
  if (create) await mkdir(path, { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  if (!(await lstat(path)).isDirectory()) throw Error('Expected a local directory');
}

async function file(path: string, limit = maxFile) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > limit) throw Error('Invalid widget file');
  return readFile(path);
}

function parse(bytes: Buffer, id: string) {
  const manifest = readManifest(JSON.parse(bytes.toString('utf8')), id);
  if (!manifest) throw Error('Invalid document or mismatched ID');
  return manifest;
}

function encode(data: Buffer, js: Buffer, css: Buffer) {
  return Buffer.from(JSON.stringify([data, js, css].map(bytes => bytes.toString('base64'))));
}

async function snapshot(root: string, id: string) {
  const path = join(root, id + '.json');
  const data = await file(path);
  const manifest = parse(data, id);
  const js = await file(join(root, manifest.js));
  const css = await file(join(root, manifest.css));
  if (!js.length || !data.equals(await file(path))) throw Error('Incomplete or changing document');
  return encode(data, js, css);
}

// Only expose complete snapshots. A crash can leave a .tmp file, which
// cannot be listed or selected. A concurrent backup must never be replaced.
async function saveRevision(folder: string, key: string, bytes: Buffer) {
  const path = join(folder, key);
  const staging = join(folder, randomUUID() + '.tmp');
  const handle = await open(staging, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (!(await file(staging, maxFile * 5)).equals(bytes)) throw Error('Incomplete backup');
    await link(staging, path).catch(async error => {
      if (error.code !== 'EEXIST' || !(await file(path, maxFile * 5)).equals(bytes)) throw error;
    });
  } finally {
    await unlink(staging);
  }
}

async function publish(root: string, id: string, bytes: Buffer) {
  const encoded: unknown = JSON.parse(bytes.toString('utf8'));
  if (!Array.isArray(encoded) || encoded.length !== 3 || encoded.some(s => typeof s !== 'string')) {
    throw Error('Invalid revision');
  }
  const [data, js, css] = encoded.map(value => Buffer.from(value, 'base64'));
  if (!js.length || [data, js, css].some(part => part.length > maxFile)) throw Error('Invalid assets');
  parse(data, id);
  // Never overwrite an artifact shared by another document. Commit only
  // after both files exist, by switching the original manifest atomically.
  const stem = id + '-' + randomUUID();
  const manifest = { ...JSON.parse(data.toString('utf8')), js: stem + '.js', css: stem + '.css' };
  const publication = Buffer.from(JSON.stringify(manifest));
  const created: string[] = [];
  const stage = async (name: string, bytes: Buffer) => {
    const path = join(root, name);
    const handle = await open(path, 'wx', 0o600);
    created.push(path);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (!(await file(path)).equals(bytes)) throw Error('Widget write verification failed');
    return path;
  };
  try {
    await stage(manifest.js, js);
    await stage(manifest.css, css);
    const staged = await stage(stem + '.tmp', publication);
    await rename(staged, join(root, id + '.json'));
  } catch (error) {
    await Promise.allSettled(created.map(path => unlink(path)));
    throw error;
  }
  // Keep committed files on verification failure. Another restore may
  // already be live, and its complete manifest is not evidence for ours.
  if (!(await snapshot(root, id)).equals(encode(publication, js, css))) {
    throw Error('Document changed during restore');
  }
}

export async function revisions(dataRoot: string, action: string, id: string, revision?: string, confirm?: string) {
  if (!dataRoot || !DOC_ID.test(id) || !id) throw Error('Expected a data root and document ID');
  const plugin = resolve(dataRoot, 'tiktools.event-gateway');
  const documents = join(plugin, 'documents');
  const vault = join(plugin, 'private-widget-revisions');
  await directory(plugin);
  if (action === 'check') {
    await directory(documents);
    await snapshot(documents, id);
    return id;
  }
  await directory(vault, action === 'backup');
  const folder = join(vault, id);
  await directory(folder, action === 'backup');
  if (action === 'list') return (await readdir(folder)).filter(name => revisionId.test(name)).sort();
  if (action === 'backup') {
    await directory(documents);
    const bytes = await snapshot(documents, id);
    const key = digest(bytes);
    await saveRevision(folder, key, bytes);
    return key;
  }
  if (!revision || !revisionId.test(revision) || confirm !== '--confirm') {
    throw Error('Select a revision and explicitly confirm the operation');
  }
  const path = join(folder, revision);
  if (action === 'delete') {
    await unlink(path);
    return revision;
  }
  if (action !== 'restore') throw Error('Unknown operation');
  const bytes = await file(path, maxFile * 5);
  if (digest(bytes) !== revision) throw Error('Damaged revision');
  await directory(documents);
  await publish(documents, id, bytes);
  return id;
}

// Match persisted bindings exactly, including an absent competition ID.
// Returning all matches lets the owner choose between independent designs.
export async function sources(dataRoot: string, kind: string, ranking: string, competition?: string) {
  if (!dataRoot || !ranking?.trim() || !['ranking', 'reveal'].includes(kind)
    || (kind === 'ranking' && competition !== undefined)) throw Error('Expected a ranking or reveal subject');
  const plugin = resolve(dataRoot, 'tiktools.event-gateway');
  const documents = join(plugin, 'documents');
  await directory(plugin);
  await directory(documents);
  const matches: string[] = [];
  for (const fileName of (await readdir(documents)).sort()) {
    if (!fileName.endsWith('.json')) continue;
    const id = fileName.slice(0, -5);
    if (!DOC_ID.test(id)) continue;
    let manifest;
    try {
      manifest = parse(await file(join(documents, fileName)), id);
    } catch {
      console.warn('Skipped unreadable widget manifest:', id);
      continue;
    }
    const { behavior } = manifest;
    if (behavior.type !== 'ranking' && behavior.type !== 'reveal') continue;
    if (behavior.type !== kind || behavior.rankingId !== ranking) continue;
    if (behavior.type === 'reveal' && behavior.competitionId !== competition) continue;
    // A missing asset is precisely when the owner needs the original URL.
    matches.push('/widgets/cloud-overlay/#doc=' + id);
  }
  return matches;
}

if (import.meta.main) {
  const [, , root, action, id, revision, confirm] = process.argv;
  console.log(action === 'sources'
    ? await sources(root, id, revision, confirm)
    : await revisions(root, action, id, revision, confirm));
}
