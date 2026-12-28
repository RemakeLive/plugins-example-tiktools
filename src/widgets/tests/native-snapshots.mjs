// Opt-in process acceptance with a built RemakeLive Studio CLI and a disposable IPC profile.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';

assert.equal(process.argv.length, 3, 'Supply the built RemakeLive Studio CLI path');
const cli = resolve(process.argv[2]);
const exec = promisify(execFile);
const root = await mkdtemp(join(tmpdir(), 'native-widget-'));
const documents = join(root, 'documents');
const env = {
  ...process.env, TIKTOOLS_HOME: join(root, 'app'),
  XDG_DATA_HOME: join(root, 'data'), XDG_CONFIG_HOME: join(root, 'config'),
  XDG_RUNTIME_DIR: join(root, 'runtime'), TIKTOOLS_SKIP_DEV_PLUGINS: '1',
};
const children = [];
function start(binary, args, stdio) {
  const child = spawn(binary, args, { env, stdio });
  children.push(child);
  return child;
}
async function native(...args) {
  const { stdout } = await exec(cli, ['--json', ...args], { env, timeout: 5000 });
  return JSON.parse(stdout);
}
async function widget(...args) {
  const { stdout } = await exec('bun', ['scripts/widget-revisions.ts', root, ...args], { env, timeout: 5000 });
  return stdout.trim();
}
async function port() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  const closed = once(listener, 'close');
  listener.close();
  await closed;
  return port;
}
const rankingId = 'fixture-ranking';
const competitionId = 'fixture-competition';
const room = { creatorId: 'fixture-creator', roomId: 'fixture-room' };

async function snapshotWidget(kind) {
  const selectedPort = String(await port());
  const subject = kind === 'ranking' ? [rankingId] : [rankingId, competitionId];
  const publicUrl = await widget('setup', selectedPort, kind, ...subject, '--confirm');
  const id = new URLSearchParams(new URL(publicUrl).hash.slice(1)).get('doc');
  assert.ok(id);
  const events = start(cli, ['api', 'events', '--topics', 'ranking.updated,competition.result'], ['ignore', 'pipe', 'ignore']);
  const server = start('bun', ['scripts/serve-widgets.ts', '--owner-dir', root, '--port', selectedPort, '--snapshot-doc', id],
    ['pipe', 'pipe', 'inherit']);
  events.stdout.pipe(server.stdin);
  const lines = createInterface({ input: server.stdout });
  const [url] = await Promise.race([
    once(lines, 'line'),
    once(lines, 'close').then(() => { throw new Error('Snapshot server failed before startup'); }),
  ]);
  // Keep the capability out of test diagnostics.
  assert.ok(url.startsWith(publicUrl + '&snapshot='), 'Expected same widget URL with a private capability');
  const unauthenticated = await fetch(new URL('snapshot?doc=' + id, publicUrl));
  assert.equal(unauthenticated.status, 401);
  return { id, publicUrl, url, revision: await widget('backup', id) };
}

async function copyThroughClipboard(url) {
  const xclip = process.env.WIDGET_TEST_XCLIP;
  if (!xclip) return url;
  const copy = start(xclip, ['-selection', 'clipboard', '-quiet'], ['pipe', 'ignore', 'ignore']);
  copy.stdin.end(url);
  let copied = '';
  await expect.poll(async () => {
    try {
      copied = (await exec(xclip, ['-selection', 'clipboard', '-o'], { env, timeout: 1000 })).stdout;
    } catch {
      return false;
    }
    return copied === url;
  }).toBe(true);
  return copied;
}

async function createRanking(id, source) {
  await native('ranking', 'create', '--record', JSON.stringify({
    schemaVersion: 1, id, ...room, groupBy: 'user',
    sources: [{ source, metric: 'score', weight: 1, enabled: true }],
    limit: 10, capacity: 100,
  }));
}
async function createCompetition(id, ranking) {
  await native('competition', 'create', '--record', JSON.stringify({
    schemaVersion: 1, id, name: id, kind: 'leaderboard_challenge', rankingId: ranking, options: [],
    selectionMode: 'highest_score', tiePolicy: 'stable', voteLimit: 1, allowSwitch: false,
    minimumParticipants: 1,
  }));
  await native('competition', 'start', id);
}
async function score(source, user, value) {
  await native('ranking', 'contribute', '--record', JSON.stringify({
    ...room, source, user, label: user, eventId: user, metrics: { score: value },
  }));
}

let browser;
try {
  await mkdir(documents);
  await mkdir(env.XDG_RUNTIME_DIR, { mode: 0o700 });
  start(cli, ['host', '--ipc'], ['ignore', 'ignore', 'ignore']);
  await expect.poll(async () => {
    try { return Array.isArray((await native('ranking', 'list')).rankings); }
    catch { return false; }
  }, { timeout: 20_000 }).toBe(true);

  await createRanking(rankingId, 'custom.fixture.primary');
  await createRanking('other-ranking', 'custom.fixture.other');
  await createCompetition(competitionId, rankingId);
  await createCompetition('other-competition', 'other-ranking');

  const ranking = await snapshotWidget('ranking');
  const reveal = await snapshotWidget('reveal');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN, headless: !process.env.WIDGET_TEST_XCLIP });
  const scorePage = await browser.newPage();
  const revealPage = await browser.newPage();
  const copied = await copyThroughClipboard(ranking.url);
  await scorePage.goto(copied);
  await revealPage.goto(reveal.url);

  await score('custom.fixture.other', 'Outside', 99);
  await native('competition', 'finish', 'other-competition');
  await score('custom.fixture.primary', 'Ada', 7);
  await expect(scorePage.getByRole('listitem')).toHaveText('1. Ada · 7');
  // The transport tests separately verify both reveal subject filters.
  await expect(revealPage.locator('.overlay-winner')).toHaveCount(0);
  await native('competition', 'finish', competitionId);
  await expect(revealPage.locator('.overlay-winner')).toHaveText('Ada');

  for (const [item, page, rendered, value] of [
    [ranking, scorePage, scorePage.getByRole('listitem'), '1. Ada · 7'],
    [reveal, revealPage, revealPage.locator('.overlay-winner'), 'Ada'],
  ]) {
    const manifest = JSON.parse(await readFile(join(documents, item.id + '.json'), 'utf8'));
    await rm(join(documents, manifest.css));
    await page.goto('about:blank');
    await page.goto(item.url);
    await expect(page.getByRole('alert')).toContainText('Widget stylesheet unavailable');
    await widget('restore', item.id, item.revision, '--confirm');
    await page.goto('about:blank');
    await page.goto(item.url);
    await expect(rendered).toHaveText(value);
    await expect(page).toHaveURL(item.publicUrl);
  }
  console.log('Native IPC ranking/reveal accepted only the matching subjects and rendered again at the same URLs after restore');
  if (process.env.WIDGET_TEST_XCLIP) console.log('Copied the private source URL through the isolated X11 clipboard and opened the copied value');
} finally {
  await browser?.close();
  for (const child of children.reverse()) {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit');
      child.kill();
      await closed;
    }
  }
  await rm(root, { recursive: true, force: true });
}
