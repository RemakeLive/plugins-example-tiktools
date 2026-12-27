import { projectWinner, winnerType } from './winner.ts';
import { projectLive } from '@tiktools/overlay-sdk';

export interface StageEvent {
  id?: string;
  type?: string;
  platform?: unknown;
  user?: unknown;
  data?: unknown;
  match?: unknown;
}

// Only historical topics with an overlay SDK projection are display inputs.
// A similar suffix alone does not establish a historical event name.
const nativeTopics = new Map([
  ['tiktok.chat', 'live.chat'],
  ['tiktok.emote_chat', 'live.emote_chat'],
  ['tiktok.gift', 'live.gift'],
  ['tiktok.like', 'live.like'],
  ['tiktok.follow', 'live.follow'],
  ['tiktok.share', 'live.share'],
  ['tiktok.join', 'live.join'],
  ['tiktok.subscribe', 'live.subscription'],
]);

// Older saved rules retain their spelling for filters and captures.
export function displayEvent(event?: StageEvent) {
  if (!event?.type?.startsWith('tiktok.')) return event;
  if (event.platform !== 'org.remakelive.tiktok') throw new Error('Expected a native TikTok event');
  const type = nativeTopics.get(event.type);
  if (!type) throw new Error('Unsupported historical LIVE event');
  const { data } = event;
  // Early TikTok member frames carried a subscription as join action 3.
  const subscribed = type === 'live.join' && data && typeof data === 'object' && 'action' in data && data.action === 3;
  return { ...event, type: subscribed ? 'live.subscription' : type };
}

// Pure projection shared by browser previews and the guest. No host effects.
export function projectStageAction(config: Record<string, unknown>, event?: StageEvent) {
  const { document = 'main', text: template, durationMs = '5000' } = config;
  const duration = typeof durationMs === 'string' && /^\d+$/.test(durationMs) ? Number(durationMs) : durationMs;
  if (typeof document !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(document)) {
    throw new Error('Select a Stage document (1–64 letters, digits, _ or -)');
  }
  const winner = projectWinner(event);
  if (event?.type === winnerType && !winner) throw new Error('Invalid ranking winner');
  const display = displayEvent(event);
  const live = projectLive({ topic: 'live.event', data: { event: display } })?.data.event;
  if (display?.type?.startsWith('live.') && !live) throw new Error('Expected a current LIVE event');
  if (typeof template !== 'string' || template.length > 512) throw new Error('Invalid alert template');
  // Resolve only the declared display paths, in a single pass. Never
  // expand tokens in a viewer's message or read globals, secrets or raw data.
  const text = template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, path: string) => {
    if (winner && path === 'event.data.winnerId') return winner.name;
    if (winner && path === 'event.data.winnerScore') return winner.score;
    if (live) {
      if (path === 'event.user.nickname') return live.user.nickname.trim() || live.user.uniqueId;
      if (path === 'event.user.uniqueId') return live.user.uniqueId || live.user.nickname;
      if (live.type === 'live.gift') {
        if (path === 'event.data.giftName') return live.data.giftName;
        if (path === 'event.data.repeatCount') return String(live.data.repeatCount);
        // A captured gift label can only repeat the SDK's public gift name.
        const match = event?.match;
        if (path === 'match.gift' && match && typeof match === 'object' && 'gift' in match
          && match.gift === live.data.giftName) return live.data.giftName;
      }
      if (path === 'event.data.comment' && live.type === 'live.chat') return live.data.comment;
    }
    throw new Error('Unsupported display field for this event');
  });
  // napi-vm has no DOM TextEncoder. Count UTF-8 bytes, rejecting lone surrogates.
  if (!text.trim() || text.length > 512 ||
      encodeURIComponent(text).replace(/%../g, '.').length > 512 ||
      typeof duration !== 'number' || !Number.isInteger(duration) || duration < 1 || duration > 60000) {
    throw new Error('Expected 1–512 bytes of text and a duration of 1–60000 ms');
  }
  const eventId = event?.id;
  if (typeof eventId !== 'string' || !eventId.trim() || eventId.length > 256) throw new Error('Missing event identity');
  const kind = winner ? 'winner' : live?.type === 'live.gift' ? 'gift' : live?.type === 'live.follow' ? 'follow' : 'chat';
  return { document, text: text.trim(), eventId, durationMs: duration, kind } as const;
}
