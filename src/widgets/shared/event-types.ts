import { liveMessageIdentity } from '../../shared/live-identity.ts';
/**
 * Widget-side event types. Automation payloads reuse the generated RemakeLive Studio
 * contracts; widgets never define their own user/gift/social shapes.
 */

import type {
  AutomationUser,
  ChatAutomationData,
  ConnectionAutomationData,
  EmoteChatAutomationData,
  GiftAutomationData,
  LikeAutomationData,
  MemberAutomationData,
  PluginEmitAutomationData,
  PointsAwardedAutomationData,
  RoomStatsAutomationData,
  SocialAutomationData,
} from '../../automation/contracts/generated/automation-events.ts';

export type {
  AutomationUser,
  ChatAutomationData,
  ConnectionAutomationData,
  EmoteChatAutomationData,
  GiftAutomationData,
  LikeAutomationData,
  MemberAutomationData,
  PluginEmitAutomationData,
  PointsAwardedAutomationData,
  RoomStatsAutomationData,
  SocialAutomationData,
};

/** Stable overlay transport envelope: `{ topic, data }`. */
export interface DomainEventEnvelope {
  topic: string;
  data: unknown;
}

/** `live.event` payload: canonical type plus the automation event. */
export interface LiveEventPayload {
  eventType: string;
  event: AutomationEventLike;
}

/** Structural subset of the generated `AutomationCreator`. */
export interface AutomationCreatorLike {
  uniqueId: string;
  roomId: string;
}

/** Structural subset of the generated AutomationEvent widgets rely on. */
export interface AutomationEventLike {
  platform?: string;
  id: string;
  type: string;
  timestamp: number;
  creator?: AutomationCreatorLike | null;
  user?: AutomationUser | null;
  data: unknown;
}

/**
 * The identity the dedup caches key on.
 *
 * The envelope `id` is generated fresh by the host for every emission, so if
 * TikTok replays a message the host publishes it under a *new* id and a cache
 * keyed on `id` never matches. `data.msgId` is the upstream message id and is
 * stable across replays; the room id keeps two rooms' messages from colliding.
 *
 * Falls back to `id` when there is no usable upstream id (`msgId` absent or
 * `"0"`, which is the proto default rather than a real message id).
 */
export function eventIdentity(event: AutomationEventLike): string {
  const data = event.data;
  const msgId =
    typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)['msgId']
      : undefined;
  const identity = liveMessageIdentity(event.type, msgId, event.creator?.roomId, event.creator?.uniqueId) ?? event.id;
  return event.platform ? JSON.stringify([event.platform, identity]) : identity;
}

export interface FollowAutomationEvent extends AutomationEventLike {
  type: 'live.follow';
  data: SocialAutomationData;
}

export interface GiftAutomationEvent extends AutomationEventLike {
  type: 'live.gift';
  data: GiftAutomationData;
}

export interface ChatAutomationEvent extends AutomationEventLike {
  type: 'live.chat';
  data: ChatAutomationData;
}

export interface EmoteChatAutomationEvent extends AutomationEventLike {
  type: 'live.emote_chat';
  data: EmoteChatAutomationData;
}

export interface ShareAutomationEvent extends AutomationEventLike {
  type: 'live.share';
  data: SocialAutomationData;
}

export interface JoinAutomationEvent extends AutomationEventLike {
  type: 'live.join' | 'live.subscription';
  data: MemberAutomationData;
}

export interface LikeAutomationEvent extends AutomationEventLike {
  type: 'live.like';
  data: LikeAutomationData;
}

export interface SocialAutomationEvent extends AutomationEventLike {
  type: 'live.social';
  data: SocialAutomationData;
}

export interface RoomStatsAutomationEvent extends AutomationEventLike {
  type: 'live.room_stats';
  data: RoomStatsAutomationData;
}

export interface ConnectionAutomationEvent extends AutomationEventLike {
  type: 'live.connected' | 'live.disconnected';
  data: ConnectionAutomationData;
}

export interface PointsAwardedAutomationEvent extends AutomationEventLike {
  type: 'points.awarded';
  data: PointsAwardedAutomationData;
}

export interface PluginEmitAutomationEvent extends AutomationEventLike {
  type: 'plugin.emit';
  data: PluginEmitAutomationData;
}

/** `event.gap` payload: broadcast messages were skipped, do not resync. */
export interface EventGapData {
  lost: number;
  resync: boolean;
}

/** Primary display name with the canonical fallback chain. */
export function displayNameFor(user: AutomationUser | null | undefined): string {
  const nickname = user?.nickname?.trim();
  if (nickname) return nickname;
  const uniqueId = user?.uniqueId?.trim();
  if (uniqueId) return uniqueId;
  return 'Viewer';
}

export function handleFor(user: AutomationUser | null | undefined): string {
  const uniqueId = user?.uniqueId?.trim();
  return uniqueId ? `@${uniqueId}` : '';
}
