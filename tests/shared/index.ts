export const TOPIC = {
  "roomStats": "room.stats",
  "liveDisconnected": "live.disconnected",
  "liveEvent": "live.event",
  "rankingUpdated": "ranking.updated",
  "eventGap": "event.gap"
} as const;
export const EVENT_KIND = {
  "liveChat": "live.chat",
  "liveGift": "live.gift",
  "liveLike": "live.like",
  "liveShare": "live.share",
  "liveFollow": "live.follow",
  "liveEmoteChat": "live.emote_chat"
} as const;
export const FIXTURE_ID = {
  "room1": "room-1",
  "roomA": "room-a"
} as const;
export { defined } from "./assert.ts";
