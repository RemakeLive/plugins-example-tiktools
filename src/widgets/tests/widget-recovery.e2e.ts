import { expect, test, type Page } from '@playwright/test';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

async function loopbackPort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  const closed = once(socket, 'close');
  socket.close();
  await closed;
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port');
  return address.port;
}

async function reveal(page: Page, competitionId: string, rankingId: string, winner: string) {
  await page.evaluate(result => window.dispatchEvent(new CustomEvent('tiktools:overlay', {
    detail: { topic: 'competition.result', data: { result } },
  })), {
    schemaVersion: 1, competitionId, rankingId, generation: 1,
    selection: { mode: 'highest_score', winner, eligible: [{ key: winner, weight: 1 }] },
  });
}

test('the owner restores a nonempty widget revision at the same browser URL', async ({ page, request }) => {
  const port = await loopbackPort();
  const root = await mkdtemp(join(tmpdir(), 'widget-owner-'));
  const documents = join(root, 'documents');
  await mkdir(documents);
  const server = spawn('bun', ['scripts/serve-widgets.ts', '--port', String(port), '--owner-dir', root]);
  const stopped = once(server, 'exit');
  const command = async (...args: string[]) => {
    const { stdout } = await run('bun', ['scripts/widget-revisions.ts', root, ...args]);
    return stdout.trim();
  };
  const origin = `http://127.0.0.1:${port}`;
  try {
    const ranking = 'likes';
    const competition = 'round-one';
    await expect.poll(async () => {
      try { return (await request.get(origin + '/widgets/cloud-overlay/')).status(); }
      catch { return 0; }
    }).toBe(200);

    const url = await command('setup', String(port), 'reveal', ranking, competition, '--confirm');
    expect(await command('setup', String(port), 'reveal', ranking, competition)).toBe(url);
    expect(await command('setup', String(port), 'reveal', ranking, 'another-round', '--confirm')).not.toBe(url);
    expect(await command('setup', String(port), 'ranking', ranking, '--confirm')).not.toBe(url);
    const id = new URLSearchParams(new URL(url).hash.slice(1)).get('doc');
    if (!id) throw new Error('Expected document ID');
    const manifestPath = join(documents, id + '.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    expect(manifest).toMatchObject({ id, behavior: { type: 'reveal', rankingId: ranking, competitionId: competition } });

    await page.goto(url);
    await expect(page.locator('.widget-host')).toHaveAttribute('data-widget-doc', id);
    await reveal(page, 'another-round', ranking, 'Wrong round');
    await expect(page.locator('.overlay-winner')).toHaveCount(0);
    await reveal(page, competition, 'another-ranking', 'Wrong ranking');
    await expect(page.locator('.overlay-winner')).toHaveCount(0);
    await reveal(page, competition, ranking, 'Ana');
    await expect(page.locator('.overlay-winner')).toHaveText('Ana');
    await expect(page).toHaveURL(url);

    const revision = await command('backup', id);
    expect(revision).toMatch(/^[a-f0-9]{64}$/);
    expect(await command('list', id)).toContain(revision);
    await expect(command('read', id, revision, join(documents, 'leak.json'))).rejects.toMatchObject({
      stderr: expect.stringContaining('private owner directory'),
    });
    const exported = join(root, 'selected-revision');
    await command('read', id, revision, exported);
    const [savedManifest, savedJs, savedCss] = JSON.parse(await readFile(exported, 'utf8'))
      .map((part: string) => Buffer.from(part, 'base64'));
    expect(JSON.parse(savedManifest.toString()).id).toBe(id);
    expect(savedJs.toString()).toContain('overlay-winner');
    expect(savedCss.toString()).toContain('.overlay-winner');
    expect((await stat(exported)).mode & 0o777).toBe(0o600);
    expect((await request.get(origin + `/widgets/cloud-overlay/private-widget-revisions/${id}/${revision}`)).status()).toBe(404);
    await symlink(exported, join(documents, 'private.json'));
    expect((await request.get(origin + '/widgets/cloud-overlay/documents/private.json')).status()).toBe(404);
    await rm(join(documents, 'private.json'));

    await writeFile(join(documents, manifest.js),
      "import { h } from 'vue'; export default {render: () => h('p', 'Stale overlay')}");
    await expect(command('check', id, revision)).rejects.toMatchObject({
      stderr: expect.stringContaining('Publication differs from the selected revision'),
    });
    await page.reload();
    await expect(page.getByText('Stale overlay')).toBeVisible();

    await rm(join(documents, manifest.css));
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('Widget stylesheet unavailable');
    await expect(command('restore', id, revision)).rejects.toMatchObject({
      stderr: expect.stringContaining('confirm'),
    });
    await command('restore', id, revision, '--confirm');
    expect(await command('check', id, revision)).toBe(id);
    expect(await command('setup', String(port), 'reveal', ranking, competition)).toBe(url);

    await page.reload();
    await expect(page.locator('.widget-host')).toHaveAttribute('data-widget-doc', id);
    await reveal(page, competition, ranking, 'Ben');
    await expect(page.locator('.overlay-winner')).toHaveText('Ben');
    await expect(page).toHaveURL(url);
    expect(await readFile(join(documents, manifest.js), 'utf8')).toContain('Stale overlay');

    await expect(command('delete', id, revision)).rejects.toMatchObject({
      stderr: expect.stringContaining('confirm'),
    });
    await command('delete', id, revision, '--confirm');
    expect(await command('list', id)).toBe('[]');
  } finally {
    server.kill();
    await stopped;
    await rm(root, { recursive: true, force: true });
  }
});
