import type { OverlayBehavior, WidgetManifest } from './document.ts';

export const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ARTIFACT = /^[A-Za-z0-9_-]+\.(?:js|css)$/;

function readBehavior(value: unknown): OverlayBehavior | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const positiveMs = (input: unknown): number | null =>
    typeof input === 'number' && Number.isFinite(input) && input >= 0 && input <= 600_000 ? Math.round(input) : null;
  const intIn = (input: unknown, min: number, max: number): number | null =>
    typeof input === 'number' && Number.isInteger(input) && input >= min && input <= max ? input : null;
  switch (record.type) {
    case 'alert': {
      if (record.event !== 'follow' && record.event !== 'share' && record.event !== 'subscribe') return null;
      const visibleMs = positiveMs(record.visibleMs);
      return visibleMs === null ? null : { type: 'alert', event: record.event, visibleMs };
    }
    case 'gift-combo': {
      const visibleMs = positiveMs(record.visibleMs);
      const comboTimeoutMs = positiveMs(record.comboTimeoutMs);
      const minDiamonds = positiveMs(record.minDiamonds);
      if (visibleMs === null || comboTimeoutMs === null || minDiamonds === null) return null;
      return { type: 'gift-combo', visibleMs, comboTimeoutMs, minDiamonds };
    }
    case 'chat-list': {
      const limit = intIn(record.limit, 1, 500);
      return limit === null ? null : { type: 'chat-list', limit };
    }
    case 'leaderboard': {
      const limit = intIn(record.limit, 1, 500);
      return limit === null ? null : { type: 'leaderboard', limit };
    }
    case 'ranking': {
      if (typeof record.rankingId !== 'string' || !record.rankingId.trim()) return null;
      return { type: 'ranking', rankingId: record.rankingId };
    }
    case 'reveal': {
      if (typeof record.rankingId !== 'string' || !record.rankingId.trim()) return null;
      return {
        type: 'reveal',
        rankingId: record.rankingId,
        ...(typeof record.competitionId === 'string' && record.competitionId ? { competitionId: record.competitionId } : {}),
      };
    }
    default:
      return null;
  }
}

export function readManifest(value: unknown, id: string): WidgetManifest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.id !== id) return null;
  if (typeof record.js !== 'string' || !ARTIFACT.test(record.js) || !record.js.endsWith('.js')) return null;
  if (typeof record.css !== 'string' || !ARTIFACT.test(record.css) || !record.css.endsWith('.css')) return null;
  const behavior = readBehavior(record.behavior);
  if (!behavior) return null;
  return { id, behavior, js: record.js, css: record.css };
}
