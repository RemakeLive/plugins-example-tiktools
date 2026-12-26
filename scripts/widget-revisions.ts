// Offline owner tool. Backups contain executable widget assets and must
// never be written into public documents or package tree.
import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { DOC_ID, readManifest } from '../src/widgets/runtime/manifest.ts';

const revisionId = /^[a-f0-9]{64}$/;
export const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const maxFile = 8 * 1024 * 1024;

export async function directory(path: string, create = false) {
  if (create) await mkdir(path, { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  if (!(await lstat(path)).isDirectory()) throw Error('Expected a local directory');
}

export async function file(path: string, limit = maxFile) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > limit) throw Error('Invalid widget file');
  return readFile(path);
}

function parse(bytes: Buffer, id: string) {
  const manifest = readManifest(JSON.parse(bytes.toString('utf8')), id);
  if (!manifest) throw Error('Invalid document or mismatched ID');
  return manifest;
}

export function encode(data: Buffer, js: Buffer, css: Buffer) {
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
export async function saveRevision(folder: string, key: string, bytes: Buffer) {
  return writePrivateCopy(join(folder, key), bytes, true);
}

export async function writePrivateCopy(path: string, bytes: Buffer, allowIdentical = false) {
  const staging = join(dirname(path), randomUUID() + '.tmp');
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
      if (!allowIdentical || error.code !== 'EEXIST' || !(await file(path, maxFile * 5)).equals(bytes)) throw error;
    });
  } finally {
    await unlink(staging);
  }
}

function decode(bytes: Buffer, id: string) {
  const encoded: unknown = JSON.parse(bytes.toString('utf8'));
  if (!Array.isArray(encoded) || encoded.length !== 3 || encoded.some(s => typeof s !== 'string')) {
    throw Error('Invalid revision');
  }
  const [data, js, css] = encoded.map(value => Buffer.from(value, 'base64'));
  if (!js.length || [data, js, css].some(part => part.length > maxFile)) throw Error('Invalid assets');
  parse(data, id);
  return { manifest: JSON.parse(data.toString('utf8')), js, css };
}

export async function publish(root: string, id: string, bytes: Buffer, exclusive = false) {
  const { manifest: original, js, css } = decode(bytes, id);
  // Never overwrite an artifact shared by another document. Commit only
  // after both files exist, by switching the original manifest atomically.
  const stem = id + '-' + randomUUID();
  const manifest = { ...original, js: stem + '.js', css: stem + '.css' };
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
    const target = join(root, id + '.json');
    if (exclusive) {
      await link(staged, target);
      // Publication has committed. A leftover temporary link is harmless.
      await unlink(staged).catch(() => {});
    } else {
      await rename(staged, target);
    }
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

async function readRevision(folder: string, revision: string) {
  const bytes = await file(join(folder, revision), maxFile * 5);
  if (digest(bytes) !== revision) throw Error('Damaged revision');
  return bytes;
}

export async function revisions(dataRoot: string, action: string, id: string, revision?: string, outputOrConfirm?: string) {
  if (!dataRoot || !DOC_ID.test(id) || !id) throw Error('Expected a data root and document ID');
  const plugin = resolve(dataRoot);
  const documents = join(plugin, 'documents');
  const vault = join(plugin, 'private-widget-revisions');
  await directory(plugin);
  if (action === 'check' && revision === undefined) {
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
  if (!revision || !revisionId.test(revision)) throw Error('Select a revision');
  if (action === 'check') {
    await directory(documents);
    const current = decode(await snapshot(documents, id), id);
    const saved = decode(await readRevision(folder, revision), id);
    // Same-ID restores use fresh asset filenames, even when the bytes agree.
    current.manifest.js = saved.manifest.js;
    current.manifest.css = saved.manifest.css;
    if (!isDeepStrictEqual(current, saved)) throw Error('Publication differs from the selected revision');
    return id;
  }
  if (action === 'read') {
    if (!outputOrConfirm || outputOrConfirm.startsWith('--')) throw Error('Select a private output path');
    const bytes = await readRevision(folder, revision);
    decode(bytes, id);
    const ownerRoot = await realpath(plugin);
    const output = resolve(outputOrConfirm);
    if (await realpath(dirname(output)) !== ownerRoot) {
      throw Error('Export the revision to a new file directly in the private owner directory');
    }
    await writePrivateCopy(join(ownerRoot, basename(output)), bytes);
    return revision;
  }
  if (outputOrConfirm !== '--confirm') throw Error('Explicitly confirm the operation');
  if (action === 'delete') {
    await unlink(join(folder, revision));
    return revision;
  }
  if (action !== 'restore') throw Error('Unknown operation');
  const bytes = await readRevision(folder, revision);
  await directory(documents, true);
  await publish(documents, id, bytes);
  return id;
}

// Match persisted bindings exactly, including an absent competition ID.
// Returning all matches lets the owner choose between independent designs.
export async function sources(dataRoot: string, kind: string, ranking: string, competition?: string, strict = false) {
  if (!dataRoot || !ranking?.trim() || !['ranking', 'reveal'].includes(kind)
    || (kind === 'ranking' && competition !== undefined)) throw Error('Expected a ranking or reveal subject');
  const plugin = resolve(dataRoot);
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
      if (strict) throw Error('Repair unreadable widget manifest: ' + id);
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

// Keep subject IDs in JSON only. Vue renders all viewer data as text.
const rankingModule = `
import { h } from 'vue';
export default {
  props: ['rows'],
  render() {
    return h('ol', { class: 'overlay-scores' }, (this.rows ?? []).map(row =>
      h('li', { key: row.rank }, row.rank + '. ' + row.label + ' · ' + row.score)));
  }
};`;
const revealModule = `
import { h } from 'vue';
export default {
  props: ['winner'],
  render() {
    return this.winner ? h('strong', { class: 'overlay-winner' }, String(this.winner)) : null;
  }
};`;
const starterStyle = `
.overlay-scores, .overlay-winner {
  display: inline-block; margin: 0; padding: 0; list-style: none;
  color: white; font: bold 32px/1.5 system-ui, sans-serif;
}
.overlay-scores li, .overlay-winner {
  padding: 6px 16px; border-radius: 10px; background: rgba(13, 19, 35, .92);
}
.overlay-scores li + li { margin-top: 6px; }
.overlay-winner { font-size: 48px; }
`;

export async function setupSource(root: string, port: string, kind: string, ranking: string,
  competition?: string, confirm?: string) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw Error('Expected a loopback port');
  if (competition !== undefined && !competition.trim()) throw Error('Empty competition ID');
  const find = () => sources(root, kind, ranking, competition, true);
  const matches = await find();
  const docs = resolve(root, 'documents');
  const path = '/widgets/cloud-overlay/#doc=';
  if (matches.length > 1) throw Error('Multiple designs match. Choose one with sources');
  let id = matches[0]?.slice(path.length);
  if (!id) {
    if (confirm !== '--confirm') throw Error('Confirm creation with --confirm');
    const behavior = { type: kind, rankingId: ranking, competitionId: competition };
    id = 'setup-' + digest(Buffer.from(JSON.stringify(behavior))).slice(0, 40);
    const data = Buffer.from(JSON.stringify({ id, behavior, js: 'starter.js', css: 'starter.css' }));
    const js = Buffer.from(kind === 'ranking' ? rankingModule : revealModule);
    await publish(docs, id, encode(data, js, Buffer.from(starterStyle)), true);
  }
  await snapshot(docs, id);
  const verified = await find();
  if (verified.length !== 1 || verified[0] !== path + id) throw Error('Subject changed during setup');
  return 'http://127.0.0.1:' + port + path + id;
}

if (import.meta.main) {
  const [, , root, action, ...args] = process.argv;
  if (action === 'setup') {
    const confirm = args.at(-1) === '--confirm' ? args.pop() : undefined;
    if (args.length < 3 || args.length > 4) throw Error('Expected PORT KIND RANKING [COMPETITION]');
    process.stdout.write(await setupSource(root, args[0], args[1], args[2], args[3], confirm));
  } else {
    console.log(action === 'sources'
      ? await sources(root, args[0], args[1], args[2])
      : await revisions(root, action, args[0], args[1], args[2]));
  }
}
