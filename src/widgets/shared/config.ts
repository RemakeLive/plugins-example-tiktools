/** Stable transport topic carrying normalized TikTok automation events. */
export const LIVE_EVENT_TOPIC = 'live.event';
/** Transport topic signalling skipped broadcast messages. Never replayed. */
export const EVENT_GAP_TOPIC = 'event.gap';

export const DEFAULT_TOPICS: readonly string[] = [LIVE_EVENT_TOPIC, EVENT_GAP_TOPIC];

export const FOLLOW_EVENT_TYPE = 'tiktok.follow';
export const GIFT_EVENT_TYPE = 'tiktok.gift';
export const CHAT_EVENT_TYPE = 'tiktok.chat';
export const EMOTE_CHAT_EVENT_TYPE = 'tiktok.emote_chat';
export const SHARE_EVENT_TYPE = 'tiktok.share';
export const JOIN_EVENT_TYPE = 'tiktok.join';
export const LIKE_EVENT_TYPE = 'tiktok.like';

/**
 * Proto `MemberMessageAction` for subscriptions: TikTok delivers a new
 * subscriber as a member event with `action == 3`, which the host forwards
 * as `tiktok.join`. The subscribe widget keys off this value.
 */
export const SUBSCRIBE_MEMBER_ACTION = 3;

/** Bounded alert queue capacity. Documented policy: drop-oldest. */
export const DEFAULT_QUEUE_CAPACITY = 100;
/** Bounded duplicate-protection cache for recently seen event ids. */
export const DEFAULT_RECENT_IDS_CAPACITY = 1000;

export const DEFAULT_FOLLOW_VISIBLE_MS = 4000;
export const DEFAULT_FOLLOW_ENTER_MS = 400;
export const DEFAULT_FOLLOW_EXIT_MS = 400;

export const DEFAULT_SHARE_VISIBLE_MS = 4000;
export const DEFAULT_SHARE_ENTER_MS = 400;
export const DEFAULT_SHARE_EXIT_MS = 400;

export const DEFAULT_SUBSCRIBE_VISIBLE_MS = 5000;
export const DEFAULT_SUBSCRIBE_ENTER_MS = 400;
export const DEFAULT_SUBSCRIBE_EXIT_MS = 400;

export const DEFAULT_CHAT_MESSAGE_LIMIT = 30;
export const DEFAULT_LIKES_BOARD_LIMIT = 10;
export const DEFAULT_LIKES_TRACKED_CAPACITY = 500;

export const DEFAULT_GIFT_VISIBLE_MS = 5000;
export const DEFAULT_GIFT_COMBO_TIMEOUT_MS = 3000;
export const DEFAULT_GIFT_MINIMUM_DIAMONDS = 0;

function readPositiveInt(params: URLSearchParams, name: string, fallback: number): number {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 0) return fallback;
  return value;
}

function hasPositiveInt(params: URLSearchParams, name: string): boolean {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return false;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value >= 0;
}

function readBoolean(params: URLSearchParams, name: string, fallback: boolean): boolean {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return fallback;
  if (raw === '1' || raw.toLowerCase() === 'true') return true;
  if (raw === '0' || raw.toLowerCase() === 'false') return false;
  return fallback;
}

export interface FollowWidgetSettings {
  visibleMs: number;
  enterMs: number;
  exitMs: number;
  /** Legacy URL timing overrides; absent means portable design motion wins. */
  enterMsCustom?: boolean;
  exitMsCustom?: boolean;
  showUniqueId: boolean;
}

export function parseFollowSettings(search: string): FollowWidgetSettings {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    visibleMs: readPositiveInt(params, 'duration', DEFAULT_FOLLOW_VISIBLE_MS),
    enterMs: readPositiveInt(params, 'enter', DEFAULT_FOLLOW_ENTER_MS),
    exitMs: readPositiveInt(params, 'exit', DEFAULT_FOLLOW_EXIT_MS),
    ...(hasPositiveInt(params, 'enter') ? { enterMsCustom: true } : {}),
    ...(hasPositiveInt(params, 'exit') ? { exitMsCustom: true } : {}),
    showUniqueId: readBoolean(params, 'handle', true),
  };
}


export interface LikesWidgetSettings {
  maxEntries: number;
  showUniqueId: boolean;
}

export function parseLikesSettings(search: string): LikesWidgetSettings {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    maxEntries: readPositiveInt(params, 'limit', DEFAULT_LIKES_BOARD_LIMIT) || 1,
    showUniqueId: readBoolean(params, 'handle', true),
  };
}

export interface ShareWidgetSettings {
  visibleMs: number;
  enterMs: number;
  exitMs: number;
  /** Legacy URL timing overrides; absent means portable design motion wins. */
  enterMsCustom?: boolean;
  exitMsCustom?: boolean;
  showUniqueId: boolean;
}

export function parseShareSettings(search: string): ShareWidgetSettings {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    visibleMs: readPositiveInt(params, 'duration', DEFAULT_SHARE_VISIBLE_MS),
    enterMs: readPositiveInt(params, 'enter', DEFAULT_SHARE_ENTER_MS),
    exitMs: readPositiveInt(params, 'exit', DEFAULT_SHARE_EXIT_MS),
    ...(hasPositiveInt(params, 'enter') ? { enterMsCustom: true } : {}),
    ...(hasPositiveInt(params, 'exit') ? { exitMsCustom: true } : {}),
    showUniqueId: readBoolean(params, 'handle', true),
  };
}

export interface SubscribeWidgetSettings {
  visibleMs: number;
  enterMs: number;
  exitMs: number;
  /** Legacy URL timing overrides; absent means portable design motion wins. */
  enterMsCustom?: boolean;
  exitMsCustom?: boolean;
  showUniqueId: boolean;
}

export function parseSubscribeSettings(search: string): SubscribeWidgetSettings {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    visibleMs: readPositiveInt(params, 'duration', DEFAULT_SUBSCRIBE_VISIBLE_MS),
    enterMs: readPositiveInt(params, 'enter', DEFAULT_SUBSCRIBE_ENTER_MS),
    exitMs: readPositiveInt(params, 'exit', DEFAULT_SUBSCRIBE_EXIT_MS),
    ...(hasPositiveInt(params, 'enter') ? { enterMsCustom: true } : {}),
    ...(hasPositiveInt(params, 'exit') ? { exitMsCustom: true } : {}),
    showUniqueId: readBoolean(params, 'handle', true),
  };
}

export interface ChatWidgetSettings {
  limit: number;
  showAvatars: boolean;
}

export function parseChatSettings(search: string): ChatWidgetSettings {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    limit: Math.max(1, readPositiveInt(params, 'limit', DEFAULT_CHAT_MESSAGE_LIMIT)),
    showAvatars: readBoolean(params, 'avatars', true),
  };
}

export interface GiftWidgetSettings {
  visibleMs: number;
  comboTimeoutMs: number;
  minimumDiamonds: number;
  showImage: boolean;
  showDiamonds: boolean;
  showCount: boolean;
}

export function parseGiftSettings(search: string): GiftWidgetSettings {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    visibleMs: readPositiveInt(params, 'duration', DEFAULT_GIFT_VISIBLE_MS),
    comboTimeoutMs: readPositiveInt(params, 'comboTimeout', DEFAULT_GIFT_COMBO_TIMEOUT_MS),
    minimumDiamonds: readPositiveInt(params, 'minDiamonds', DEFAULT_GIFT_MINIMUM_DIAMONDS),
    showImage: readBoolean(params, 'image', true),
    showDiamonds: readBoolean(params, 'diamonds', true),
    showCount: readBoolean(params, 'count', true),
  };
}
