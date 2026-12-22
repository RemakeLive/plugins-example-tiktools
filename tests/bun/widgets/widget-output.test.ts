import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertWidgetOutput } from '../../../scripts/lib/widget-output.ts';

test('a packaging build refuses to overwrite legacy documents', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gateway-output-'));
  try {
    await assertWidgetOutput(root);
    const docs = join(root, 'cloud-overlay', 'documents');
    await mkdir(docs, { recursive: true });
    const file = join(docs, 'example.json');
    await writeFile(file, '{}');
    await expect(assertWidgetOutput(root)).rejects.toThrow('clean packaging checkout');
    expect(await readFile(file, 'utf8')).toBe('{}');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
