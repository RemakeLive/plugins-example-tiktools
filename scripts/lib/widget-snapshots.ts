import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { DOC_ID, readManifest } from '../../src/widgets/runtime/manifest.ts';
import { isRecord } from '../../src/widgets/shared/event-parser.ts';
import { parseRankingSnapshot, RankingController } from '../../src/widgets/shared/ranking-controller.ts';
import { RevealController } from '../../src/widgets/shared/reveal-controller.ts';
import { file } from '../widget-revisions.ts';

const maxLine = 1024 * 1024;
const maxRows = 100;
const noStore = { 'Cache-Control': 'no-store' };

export async function widgetSnapshots(documents: string, id: string, origin: string) {
  if (!DOC_ID.test(id)) throw new Error('Select a widget document ID');
  const path = join(documents, id + '.json');
  const binding = async () => readManifest(JSON.parse((await file(path, 16_384)).toString()), id)?.behavior;
  const subject = await binding();
  if (!subject || (subject.type !== 'ranking' && (subject.type !== 'reveal' || !subject.competitionId))) {
    throw new Error('Select a ranking or a reveal bound to one competition');
  }

  const key = randomBytes(32).toString('hex');
  let event: unknown = null;
  let epoch = 0;
  let sequence = 0;
  let closed = false;
  const clear = () => {
    event = null;
    epoch++;
    sequence++;
  };

  const ranking = subject.type === 'ranking' ? new RankingController(subject.rankingId, snapshot => {
    if (!snapshot) return;
    const { rankingId, schemaVersion, revision, instanceId, integrityStatus, paused, totalScore, totalParticipants } = snapshot;
    const entries = snapshot.entries.slice(0, maxRows).map(({ rank, label, score }) => ({ key: String(rank), rank, label, score }));
    event = { topic: 'ranking.updated', data: { snapshot: {
      rankingId, schemaVersion, revision, instanceId, integrityStatus, paused, totalScore, totalParticipants, entries,
      creatorId: '', roomId: '',
    } } };
    sequence++;
  }) : undefined;
  const reveal = subject.type === 'reveal' ? new RevealController(subject.rankingId, result => {
    if (!result) return;
    const { competitionId, rankingId, generation, winner, eligible, mode } = result;
    if (winner === null) return clear();
    const selected = eligible.find(entry => entry.key === winner);
    if (!selected) return clear();
    event = { topic: 'competition.result', data: { result: {
      schemaVersion: 1, competitionId, rankingId, generation,
      selection: { mode, winner, eligible: [selected] },
    } } };
    sequence++;
  }, subject.competitionId) : undefined;

  function ingest(frame: unknown) {
    if (isRecord(frame) && frame.topic === 'event.gap') {
      ranking?.clear();
      reveal?.clear();
      clear();
    } else if (ranking) {
      const snapshot = parseRankingSnapshot(frame, false);
      if (snapshot) ranking.handleSnapshot(snapshot);
    } else {
      reveal?.handleEnvelope(frame);
    }
  }

  async function consume(input: AsyncIterable<string>) {
    let buffer = '';
    try {
      for await (const chunk of input) {
        buffer += chunk;
        let end: number;
        while ((end = buffer.indexOf('\n')) !== -1) {
          if (end > maxLine) throw new Error('Snapshot stream line exceeds the limit');
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          if (!line.trim()) continue;
          ingest(JSON.parse(line));
        }
        if (buffer.length > maxLine) throw new Error('Snapshot stream line exceeds the limit');
      }
    } catch {
      console.error('Widget snapshot input stopped after an invalid frame');
    } finally {
      closed = true;
      clear();
    }
  }

  return {
    url: origin + '/widgets/cloud-overlay/#doc=' + id + '&snapshot=' + key,
    consume,
    async respond(request: Request) {
      const url = new URL(request.url);
      if (url.pathname !== '/widgets/cloud-overlay/snapshot') return undefined;
      const status = (code: number) => new Response(null, { status: code, headers: noStore });
      if (request.method !== 'GET') return status(405);
      if ((request.headers.has('Origin') && request.headers.get('Origin') !== origin)
        || url.searchParams.get('doc') !== id
        || request.headers.get('Authorization') !== 'Bearer ' + key) return status(401);
      if (closed) return status(410);
      try {
        if (!isDeepStrictEqual(await binding(), subject)) return status(409);
      } catch {
        return status(409);
      }
      return Response.json({ epoch, sequence, event }, { headers: noStore });
    },
  };
}
