import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { widgetSnapshots } from '../../../scripts/lib/widget-snapshots.ts';

const origin = 'http://127.0.0.1:18789';

test('snapshot polling is bound to the owner-selected document, subject and private capability', async () => {
  const root = await mkdtemp(join(tmpdir(), 'snapshot-scope-'));
  const manifest = join(root, 'board.json');
  const behavior = { type: 'ranking', rankingId: 'scores' };
  const write = (rankingId: string) => writeFile(manifest, JSON.stringify({
    id: 'board', js: 'a.js', css: 'a.css', behavior: { ...behavior, rankingId },
  }));
  try {
    await write(behavior.rankingId);
    const bridge = await widgetSnapshots(root, 'board', origin);
    const key = new URLSearchParams(new URL(bridge.url).hash.slice(1)).get('snapshot');
    const route = origin + '/widgets/cloud-overlay/snapshot';
    const bearer = { Authorization: 'Bearer ' + key };
    const request = (doc = 'board', headers = bearer) => bridge.respond(new Request(route + '?doc=' + doc, { headers }));
    expect((await request('another-document'))?.status).toBe(401);
    expect((await request('board', { Authorization: '' }))?.status).toBe(401);

    const reviewed = {
      schemaVersion: 1, rankingId: 'scores', creatorId: 'private-creator', roomId: 'private-room',
      entries: [{ key: 'private-user-id', rank: 1, score: 7, avatarUrl: 'https://example.invalid/avatar' }],
      revision: 1, totalScore: 7, totalParticipants: 1, paused: false, integrityStatus: 'unknown',
    };
    const snapshot = (rankingId: string, revision = 2) => JSON.stringify({
      topic: 'ranking.updated',
      data: { snapshot: { ...reviewed, rankingId, revision } },
    }) + '\n';
    let checkedBinding = false;
    async function* input() {
      yield snapshot('another-ranking');
      expect(await (await request())?.json()).toEqual({ epoch: 0, sequence: 0, event: null });
      yield snapshot('scores');
      const response = await (await request())?.json();
      expect(response?.event.data.snapshot.entries).toEqual([{ key: '1', rank: 1, label: 'Rank 1', score: 7 }]);
      expect(JSON.stringify(response)).not.toContain('private-');
      yield snapshot('scores', 1);
      expect(await (await request())?.json()).toEqual(response);
      yield '{"topic":"event.gap","data":{"lost":2}}\n';
      expect(await (await request())?.json()).toEqual({ epoch: 1, sequence: 2, event: null });
      await write('new-scope');
      expect((await request())?.status).toBe(409);
      checkedBinding = true;
    }
    await bridge.consume(input());
    expect(checkedBinding).toBe(true);
    expect((await request())?.status).toBe(410);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reveal snapshots accept only the newest matching result and export only its winner', async () => {
  const root = await mkdtemp(join(tmpdir(), 'snapshot-reveal-'));
  try {
    await writeFile(join(root, 'reveal.json'), JSON.stringify({
      id: 'reveal', js: 'a.js', css: 'a.css',
      behavior: { type: 'reveal', rankingId: 'scores', competitionId: 'round' },
    }));
    const bridge = await widgetSnapshots(root, 'reveal', origin);
    const key = new URLSearchParams(new URL(bridge.url).hash.slice(1)).get('snapshot');
    const request = () => bridge.respond(new Request(origin + '/widgets/cloud-overlay/snapshot?doc=reveal', {
      headers: { Authorization: 'Bearer ' + key },
    }));
    const result = (rankingId: string, competitionId: string, generation: number) => JSON.stringify({
      topic: 'competition.result', data: { result: {
        schemaVersion: 1, rankingId, competitionId, generation,
        selection: { mode: 'weighted_random', winner: 'Ada', eligible: [
          { key: 'Ada', weight: 5 }, { key: 'private-loser', weight: 2 },
        ] },
      } },
    }) + '\n';
    let checked = false;
    async function* input() {
      yield result('other', 'round', 7);
      yield result('scores', 'other', 7);
      expect(await (await request())?.json()).toEqual({ epoch: 0, sequence: 0, event: null });
      yield result('scores', 'round', 2);
      yield result('scores', 'round', 1);
      const response = await (await request())?.json();
      expect(response.sequence).toBe(1);
      expect(response.event.data.result.generation).toBe(2);
      expect(response.event.data.result.selection).toEqual({
        mode: 'weighted_random', winner: 'Ada', eligible: [{ key: 'Ada', weight: 5 }],
      });
      checked = true;
    }
    await bridge.consume(input());
    expect(checked).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
