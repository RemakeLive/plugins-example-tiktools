import { test, expect } from 'bun:test';
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { revisions, sources, setupSource } from '../../../scripts/widget-revisions.ts';

test('restores the original ID after restaging without replacing shared files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'widget-revisions-'));
  try {
    const plugin = root;
    const docs = join(plugin, 'documents');
    await mkdir(docs, { recursive: true });
    const path = join(docs, 'scores.json');
    const behavior = { type: 'reveal', rankingId: 'likes', competitionId: 'round-one' };
    const manifest = { id: 'scores', js: 'shared.js', css: 'style.css', behavior };
    await writeFile(path, JSON.stringify(manifest));
    await writeFile(join(docs, manifest.js), 'export default {}');
    await writeFile(join(docs, manifest.css), '.test {}');
    const vault = join(plugin, 'private-widget-revisions', 'scores');
    await mkdir(vault, { recursive: true });
    await writeFile(join(vault, 'interrupted.tmp'), 'partial backup');
    expect(await revisions(root, 'list', 'scores')).toEqual([]);
    const [key, concurrent] = await Promise.all([
      revisions(root, 'backup', 'scores'),
      revisions(root, 'backup', 'scores'),
    ]);
    expect(concurrent).toEqual(key);
    if (typeof key !== 'string') throw Error('Expected one backup');
    expect(await revisions(root, 'backup', 'scores')).toEqual(key);
    expect(await revisions(root, 'list', 'scores')).toEqual([key]);
    await writeFile(join(docs, 'broken.json'), '{');
    await writeFile(join(docs, 'invalid.json'), '{}');
    await rm(join(docs, manifest.css));
    await expect(revisions(root, 'check', 'scores')).rejects.toThrow();
    expect(await sources(root, 'reveal', 'likes', 'round-one')).toEqual(['/widgets/cloud-overlay/#doc=scores']);
    await rm(join(docs, 'broken.json'));
    await rm(join(docs, 'invalid.json'));
    await rm(path);
    await writeFile(join(docs, manifest.js), 'newer widget');
    await expect(revisions(root, 'check', 'scores')).rejects.toThrow();
    await expect(revisions(root, 'restore', 'scores', key)).rejects.toThrow('confirm');
    await revisions(root, 'restore', 'scores', key, '--confirm');
    expect(await revisions(root, 'check', 'scores')).toBe('scores');
    expect(await sources(root, 'reveal', 'likes', 'round-one')).toEqual(['/widgets/cloud-overlay/#doc=scores']);
    expect(await sources(root, 'reveal', 'likes', 'round-two')).toEqual([]);
    expect(await sources(root, 'reveal', 'likes')).toEqual([]);
    expect(await sources(root, 'ranking', 'likes')).toEqual([]);
    const saved = JSON.parse(await readFile(path, 'utf8'));
    expect(saved.id).toBe('scores');
    expect(saved.behavior).toEqual(behavior);
    expect(await readFile(join(docs, saved.js), 'utf8')).toBe('export default {}');
    expect(await readFile(join(docs, saved.css), 'utf8')).toBe('.test {}');
    expect(await readFile(join(docs, manifest.js), 'utf8')).toBe('newer widget');
    await rename(docs, join(plugin, 'restaged-documents'));
    await revisions(root, 'restore', 'scores', key, '--confirm');
    expect(await revisions(root, 'check', 'scores', key)).toBe('scores');
    const restored = JSON.parse(await readFile(path, 'utf8'));
    await writeFile(join(plugin, 'private-widget-revisions', 'scores', key), 'damaged');
    await expect(revisions(root, 'restore', 'scores', key, '--confirm')).rejects.toThrow('Damaged');
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(restored);
    await expect(revisions(root, 'delete', 'scores', key)).rejects.toThrow('confirm');
    await revisions(root, 'delete', 'scores', key, '--confirm');
    expect(await revisions(root, 'list', 'scores')).toEqual([]);
    await expect(revisions(root, 'backup', '../other')).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('setup reuses exact bindings and refuses ambiguous, broken or unconfirmed sources', async () => {
  const root = await mkdtemp(join(tmpdir(), 'widget-setup-'));
  try {
    const docs = join(root, 'documents');
    await mkdir(docs, { recursive: true });
    const setup = (round: string, confirm?: string) =>
      setupSource(root, '8234', 'reveal', 'scores', round, confirm);
    await expect(setup('one')).rejects.toThrow('confirm');
    await expect(setupSource(root, '65536', 'ranking', 'scores')).rejects.toThrow('port');
    await expect(setup(' ')).rejects.toThrow('Empty');
    const first = await setup('one', '--confirm');
    expect(first).toStartWith('http://127.0.0.1:8234/widgets/cloud-overlay/#doc=setup-');
    expect(await setup('one')).toBe(first);
    expect(await setup('two', '--confirm')).not.toBe(first);
    const id = first.split('=')[1];
    const manifest = JSON.parse(await readFile(join(docs, id + '.json'), 'utf8'));
    expect(manifest.behavior).toEqual({ type: 'reveal', rankingId: 'scores', competitionId: 'one' });
    const duplicate = join(docs, 'duplicate.json');
    await writeFile(duplicate, JSON.stringify({ ...manifest, id: 'duplicate' }));
    await expect(setup('one', '--confirm')).rejects.toThrow('Multiple');
    await writeFile(duplicate, '{');
    await expect(setup('three', '--confirm')).rejects.toThrow('unreadable');
    await rm(duplicate);
    await rm(join(docs, manifest.js));
    await expect(setup('one', '--confirm')).rejects.toThrow();
    expect(await sources(root, 'reveal', 'scores', 'one')).toEqual([new URL(first).pathname + new URL(first).hash]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
