import { SUBSCRIBE_MEMBER_ACTION } from './config.ts';

export const NATIVE_PROVIDER = 'org.remakelive.tiktok';

// Only the widget inputs supported by historical documents cross this boundary.
// Unknown plugin topics stay exact even when their prefix looks familiar.
const aliases = new Map([
  ['tiktok.chat', 'live.chat'],
  ['tiktok.emote_chat', 'live.emote_chat'],
  ['tiktok.gift', 'live.gift'],
  ['tiktok.like', 'live.like'],
  ['tiktok.follow', 'live.follow'],
  ['tiktok.share', 'live.share'],
  ['tiktok.social', 'live.social'],
  ['tiktok.join', 'live.join'],
  ['tiktok.subscribe', 'live.subscription'],
  ['tiktok.room_stats', 'live.room_stats'],
  ['tiktok.connected', 'live.connected'],
  ['tiktok.disconnected', 'live.disconnected'],
]);

export function widgetTopic(type: string, action?: unknown): string {
  if (type === 'tiktok.join' && action === SUBSCRIBE_MEMBER_ACTION) return 'live.subscription';
  return aliases.get(type) ?? type;
}
