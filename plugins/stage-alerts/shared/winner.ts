// The host publishes the selected ranking entry, including zero scores.
// A competition event has no LIVE user and must not enter the LIVE projector.
export const winnerType = 'competition.winner.selected';

export function projectWinner(input: unknown) {
  if (!input || typeof input !== 'object' || !('type' in input) || input.type !== winnerType
    || !('id' in input) || typeof input.id !== 'string' || !input.id.trim() || input.id.length > 256
    || !('data' in input) || !input.data || typeof input.data !== 'object' || Array.isArray(input.data)) return;
  const data = input.data;
  if (('isHistory' in data && data.isHistory !== false)
    || !('winnerId' in data) || typeof data.winnerId !== 'string' || !data.winnerId.trim() || data.winnerId.length > 256
    || !('winnerScore' in data) || typeof data.winnerScore !== 'number'
    || !Number.isSafeInteger(data.winnerScore) || data.winnerScore < 0) return;
  return { id: input.id, name: data.winnerId.trim(), score: String(data.winnerScore) };
}
