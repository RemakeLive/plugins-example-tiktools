import { expect, test } from 'bun:test';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { cloud } from '../../../scripts/widget-cloud.ts';
import { edit, saveSource, sourceBytes } from '../../../scripts/widget-source.ts';
import { revisions } from '../../../scripts/widget-revisions.ts';

const remote = 'c92116c1-4c2c-47d2-afbe-0278f9d0f071';
const document = {
  title: 'Final', behavior: { type: 'reveal', rankingId: 'scores', competitionId: 'final' },
  template: '<template><strong>{{ winner }}</strong></template>',
};

test('cloud lists pages, refuses unconfirmed deletion and downloads without publishing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'private-download-'));
  try {
    const output = join(root, 'review.json');
    const calls: string[] = [];
    const request = async (method: string, path: string) => {
      calls.push(method + ' ' + path);
      return { id: remote, deleted: true, revision: 2, schemaVersion: 2, document,
        items: [{ revision: calls.length }], nextCursor: calls.length === 1 ? 'a&b' : null };
    };
    expect(await cloud(request, 'list', [remote])).toHaveLength(2);
    expect(calls[1]).toEndWith('?cursor=a%26b');
    await expect(cloud(request, 'delete-all', [remote])).rejects.toThrow('confirmation');
    await expect(cloud(request, 'download', ['../wrong', '2', output])).rejects.toThrow('UUID');
    expect(calls).toHaveLength(2);
    await expect(cloud(request, 'download', [remote, '3', output])).rejects.toThrow('mismatch');
    await cloud(request, 'download', [remote, '2', output]);
    expect(JSON.parse(await readFile(output, 'utf8'))).toEqual(document);
    await expect(cloud(request, 'download', [remote, '2', output])).rejects.toThrow();
    expect(await readdir(root)).toEqual(['review.json']);
    expect(JSON.parse(await readFile(output, 'utf8'))).toEqual(document);
    await cloud(request, 'delete-all', [remote, '--confirm']);
    expect(calls.at(-1)).toBe('DELETE /' + remote);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const missingOptionalCompiler = !process.env.TIKTOOLS_TOOLCHAIN_BIN && !process.env.CI;
test.skipIf(missingOptionalCompiler)('source revisions regenerate missing assets at the original ID', async () => {
  const root = await mkdtemp(join(tmpdir(), 'owner-widget-'));
  try {
    const docs = join(root, 'tiktools.event-gateway', 'documents');
    await mkdir(docs, { recursive: true });
    const id = 'local-final';
    await expect(saveSource(root, id, document)).rejects.toThrow('confirm');
    const key = await saveSource(root, id, document, '--confirm');
    const source = join(root, 'review.json');
    await edit(root, 'open', id, source);
    expect(JSON.parse(await readFile(source, 'utf8'))).toEqual(document);
    await expect(edit(root, 'open', id, source)).rejects.toThrow();
    await writeFile(source, JSON.stringify({ ...document, title: 'Next' }));
    await edit(root, 'save', id, source, '--confirm');
    expect(await edit(root, 'list', id)).toHaveLength(2);
    const path = join(docs, id + '.json');
    const current = JSON.parse(await readFile(path, 'utf8'));
    await rm(join(docs, current.js));
    await expect(revisions(root, 'check', id)).rejects.toThrow();
    await edit(root, 'repair', id, key, '--confirm');
    expect(await revisions(root, 'check', id)).toBe(id);
    expect(JSON.parse((await sourceBytes(root, id)).toString())).toEqual(document);
    const before = await readFile(path, 'utf8');
    await expect(saveSource(root, id, { ...document, template: '<template>' }, '--confirm')).rejects.toThrow();
    expect(await readFile(path, 'utf8')).toBe(before);
    await cloud(async (method, path, body) => {
      expect(method).toBe('POST');
      expect(path).toBe('/' + remote + '/revisions');
      expect(body).toEqual({ document, expectedRevision: 2 });
      return { id: remote, revision: 3 };
    }, 'backup', [root, id, remote, '2', '--confirm']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('pruning requires confirmation and sends the requested retention count only', async () => {
  const request = async (method: string, path: string, body?: object) => {
    expect(method).toBe('POST');
    expect(path).toBe('/' + remote + '/prune');
    expect(body).toEqual({ keepRevisions: 3 });
    return { id: remote, deletedRevisions: 2 };
  };
  await expect(cloud(request, 'prune', [remote, '3'])).rejects.toThrow('confirmation');
  await expect(cloud(request, 'prune', [remote, '101', '--confirm'])).rejects.toThrow('100');
  expect(await cloud(request, 'prune', [remote, '3', '--confirm'])).toEqual({ id: remote, deletedRevisions: 2 });
});

test('CI verifies the pinned widget compiler before running unit tests', async () => {
  const workflow = await readFile(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const typescript = workflow.split('\n  typescript:\n')[1];
  const install = typescript.indexOf('Install the pinned widget compiler');
  const unit = typescript.indexOf('- name: Unit tests');
  expect(install).toBeGreaterThan(-1);
  expect(unit).toBeGreaterThan(-1);
  expect(install < unit).toBe(true);
  expect(typescript).toContain('tools-v0.1.4/tiktools-toolchain-linux-x64');
  expect(typescript).toContain('7809ad82c2a9ebc3be8528c66e4d2737081d4fac869bfd22c8d8f333bd846d58');
  expect(typescript).toContain('TIKTOOLS_TOOLCHAIN_BIN');
});

test('CI exercises native editor and browser widgets against the real locked gateway', async () => {
  const workflow = await readFile(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const harness = await readFile(new URL('../../../src/widgets/tests-gateway/gateway-harness.ts', import.meta.url), 'utf8');
  const rust = workflow.split('\n  rust:\n')[1].split('\n  typescript:\n')[0];
  const providers = rust.indexOf('- name: Build and install providers');
  const compiler = rust.indexOf('Install the pinned widget compiler for the native editor');
  const dependencies = rust.indexOf('- name: Install native widget editor dependencies');
  const editor = rust.indexOf('- name: Test the native widget editor against the real gateway');
  const chromium = rust.indexOf('- name: Install Chromium for gateway browser tests');
  const browser = rust.indexOf('- name: Test widgets through the real gateway in Chromium');
  const standalone = rust.indexOf('- name: Test standalone widget documents in Chromium');
  expect(providers).toBeGreaterThan(-1);
  expect(compiler).toBeGreaterThan(-1);
  expect(dependencies).toBeGreaterThan(-1);
  expect(editor).toBeGreaterThan(-1);
  expect(chromium).toBeGreaterThan(-1);
  expect(browser).toBeGreaterThan(-1);
  expect(standalone).toBeGreaterThan(-1);
  expect(providers < compiler && compiler < editor).toBe(true);
  expect(dependencies < editor && editor < chromium && chromium < browser && browser < standalone).toBe(true);
  expect(rust).toContain('gir1.2-webkit2-4.1');
  expect(rust).toContain('~/.cache/ms-playwright');
  expect(harness).toContain("'build', '--locked'");
  expect(harness).toContain('TIKTOOLS_PLUGIN_DIRECTORY');
});
