import { expect, test } from 'bun:test';
import { RevealController } from '../../../../src/widgets/shared/reveal-controller.ts';

function result(competitionId: string, generation: number, rankingId = 'board') {
  return { topic: 'competition.result', data: { result: {
    schemaVersion: 1, competitionId, rankingId, generation,
    selection: { mode: 'highest_score', eligible: [{ key: 'winner', weight: 1 }], winner: 'winner' },
  } } };
}

test('a ranking can reveal successive competitions without replaying stale results', () => {
  const seen: (string | null)[] = [];
  const controller = new RevealController('board', value => seen.push(value?.competitionId ?? null));
  expect(controller.handleEnvelope(result('A', 4))).toBe(true);
  expect(controller.handleEnvelope(result('B', 1))).toBe(true);
  expect(controller.handleEnvelope(result('A', 4))).toBe(false);
  expect(controller.handleEnvelope(result('A', 2))).toBe(false);
  expect(controller.handleEnvelope(result('A', 5))).toBe(true);
  expect(controller.handleEnvelope(result('B', 2, 'other'))).toBe(false);
  controller.clear();
  expect(controller.handleEnvelope(result('A', 1))).toBe(true);
  expect(seen).toEqual(['A', 'B', 'A', null, 'A']);
});

test('explicit competition pins survive resets', () => {
  const controller = new RevealController('board', () => {}, 'A');
  expect(controller.handleEnvelope(result('A', 1))).toBe(true);
  controller.clear();
  expect(controller.handleEnvelope(result('B', 2))).toBe(false);
});
