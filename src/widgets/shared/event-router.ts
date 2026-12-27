/**
 * Transport-to-widget routing. Keeps WebSocket concerns separate from alert
 * presentation: envelopes in, typed widget events out.
 */

import { SUBSCRIBE_MEMBER_ACTION } from './config.ts';
import {
  isChatEvent,
  isEmoteChatEvent,
  isDomainEventEnvelope,
  isFollowEvent,
  isGiftEvent,
  isJoinEvent,
  isLikeEvent,
  isShareEvent,
  parseLiveEvent,
} from './event-parser.ts';
import type {
  ChatAutomationEvent,
  EmoteChatAutomationEvent,
  FollowAutomationEvent,
  GiftAutomationEvent,
  JoinAutomationEvent,
  LikeAutomationEvent,
  ShareAutomationEvent,
} from './event-types.ts';

export type RoutedLiveEvent =
  | { kind: 'follow'; event: FollowAutomationEvent }
  | { kind: 'gift'; event: GiftAutomationEvent }
  | { kind: 'chat'; event: ChatAutomationEvent | EmoteChatAutomationEvent }
  | { kind: 'share'; event: ShareAutomationEvent }
  | { kind: 'subscribe'; event: JoinAutomationEvent }
  | { kind: 'like'; event: LikeAutomationEvent };

/**
 * Validates one overlay frame into a typed widget event. Returns null for
 * non-live topics, unknown event types, and malformed payloads. History and
 * duplicate filtering stay in the controllers so each widget owns its policy.
 */
export function routeLiveEvent(value: unknown): RoutedLiveEvent | null {
  if (!isDomainEventEnvelope(value)) return null;
  const payload = parseLiveEvent(value);
  if (!payload) return null;
  const { event } = payload;
  if (isFollowEvent(event)) {
    return { kind: 'follow', event };
  }
  if (isGiftEvent(event)) {
    return { kind: 'gift', event };
  }
  if (isChatEvent(event)) {
    return { kind: 'chat', event };
  }
  if (isEmoteChatEvent(event)) {
    return { kind: 'chat', event };
  }
  if (isShareEvent(event)) {
    return { kind: 'share', event };
  }
  if (isLikeEvent(event)) {
    return { kind: 'like', event };
  }
  // Plain joins stay unrouted: no widget renders them, and the subscribe
  // widget only wants member action 3.
  if (isJoinEvent(event)) {
    if (event.type === 'live.subscription' && event.data.action === SUBSCRIBE_MEMBER_ACTION) {
      return { kind: 'subscribe', event };
    }
    return null;
  }
  return null;
}
