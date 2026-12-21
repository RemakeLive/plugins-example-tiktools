export const TOPIC = {
  "roomStats": "room.stats",
  "liveDisconnected": "live.disconnected",
  "liveEvent": "live.event",
  "rankingUpdated": "ranking.updated",
  "eventGap": "event.gap"
} as const;
export const EVENT_KIND = {
  "tiktokChat": "tiktok.chat",
  "tiktokGift": "tiktok.gift",
  "tiktokLike": "tiktok.like",
  "tiktokShare": "tiktok.share",
  "tiktokFollow": "tiktok.follow",
  "tiktokEmoteChat": "tiktok.emote_chat"
} as const;
export const FIXTURE_ID = {
  "room1": "room-1",
  "roomA": "room-a"
} as const;
export { defined } from "./assert.ts";
