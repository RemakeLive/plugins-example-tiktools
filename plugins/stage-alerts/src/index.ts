import { projectWinner, winnerType } from '../shared/winner.ts';
import { projectLive } from '@tiktools/overlay-sdk';

// A display-only action. Never forward host metadata or an unprojected event.
interface Request {
  type: string;
  action?: { typeId: string; config: Record<string, unknown> };
  event?: { id?: string; type?: string; user?: unknown; data?: unknown };
}

export default {
  async call({ type, action, event }: Request) {
    const empty = { logs: [], intents: [], events: [] };
    if (type !== 'action') return empty;
    if (action?.typeId !== 'overlay.show-alert') throw new Error('Unsupported Stage action');
    const { document = 'main', text: template, durationMs = '5000' } = action.config;
    const duration = typeof durationMs === 'string' && /^\d+$/.test(durationMs) ? Number(durationMs) : durationMs;
    if (typeof document !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(document)) {
      throw new Error('Select a Stage document (1–64 letters, digits, _ or -)');
    }
    const winner = projectWinner(event);
    if (event?.type === winnerType && !winner) throw new Error('Invalid ranking winner');
    const live = projectLive({ topic: 'live.event', data: { event } })?.data.event;
    if (event?.type?.startsWith('live.') && !live) throw new Error('Expected a current LIVE event');
    if (typeof template !== 'string' || template.length > 512) throw new Error('Invalid alert template');
    // Resolve only the declared display paths, in a single pass. Never
    // expand tokens in a viewer's message or read globals, secrets or raw data.
    const text = template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, path: string) => {
      if (winner && path === 'event.data.winnerId') return winner.name;
      if (winner && path === 'event.data.winnerScore') return winner.score;
      if (live) {
        if (path === 'event.user.nickname') return live.user.nickname.trim() || live.user.uniqueId;
        if (path === 'event.user.uniqueId') return live.user.uniqueId || live.user.nickname;
        if (path === 'event.data.giftName' && live.type === 'live.gift') return live.data.giftName;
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
    const kind = winner ? 'winner' : event?.type === 'live.gift' ? 'gift' : event?.type === 'live.follow' ? 'follow' : 'chat';
    return {
      ...empty,
      summary: 'Sent to Stage document ' + document + ' (open it to view alerts)',
      events: [{ type: 'overlay.alert', data: { document, text: text.trim(), eventId, durationMs: duration, kind } }],
    };
  },
};
