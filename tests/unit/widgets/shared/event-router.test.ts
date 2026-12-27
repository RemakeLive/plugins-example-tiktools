import { describe, expect, test } from 'bun:test';

import { routeLiveEvent } from '../../../../src/widgets/shared/event-router.ts';
import {
  makeTestChatEnvelope,
  makeTestEmoteChatEnvelope,
  makeTestFollowEnvelope,
  makeTestGapEnvelope,
  makeTestGiftEnvelope,
  makeTestLikeEnvelope,
  makeTestShareEnvelope,
  makeTestSubscribeEnvelope,
} from '../../../../src/widgets/shared/test-events.ts';
import { EVENT_KIND, TOPIC } from '../../../shared/index.ts';

describe('event router', () => {
  test('routes follow and gift envelopes to typed events', () => {
    const follow = routeLiveEvent(makeTestFollowEnvelope());
    expect(follow?.kind).toBe('follow');
    if (follow?.kind === 'follow') {
      expect(follow.event.type).toBe(EVENT_KIND.liveFollow);
      expect(follow.event.data.action).toBe(1);
    }
    const gift = routeLiveEvent(makeTestGiftEnvelope());
    expect(gift?.kind).toBe('gift');
    if (gift?.kind === 'gift') {
      expect(gift.event.type).toBe(EVENT_KIND.liveGift);
      expect(gift.event.data.streakable).toBe(false);
    }
  });

  test('routes chat, share, and subscribe envelopes to typed events', () => {
    const chat = routeLiveEvent(makeTestChatEnvelope({ comment: 'hello' }));
    expect(chat?.kind).toBe('chat');
    if (chat?.kind === 'chat') {
      expect(chat.event.type).toBe(EVENT_KIND.liveChat);
      if (chat.event.type === EVENT_KIND.liveChat) {
        expect(chat.event.data.comment).toBe('hello');
      }
    }
    const share = routeLiveEvent(makeTestShareEnvelope());
    expect(share?.kind).toBe('share');
    if (share?.kind === 'share') {
      expect(share.event.type).toBe(EVENT_KIND.liveShare);
    }
    const subscribe = routeLiveEvent(makeTestSubscribeEnvelope());
    expect(subscribe?.kind).toBe('subscribe');
    if (subscribe?.kind === 'subscribe') {
      expect(subscribe.event.type).toBe('live.subscription');
      expect(subscribe.event.data.action).toBe(3);
    }
  });

  test('routes like envelopes to typed events', () => {
    const like = routeLiveEvent(makeTestLikeEnvelope({ count: 7 }));
    expect(like?.kind).toBe('like');
    if (like?.kind === 'like') {
      expect(like.event.type).toBe(EVENT_KIND.liveLike);
      expect(like.event.data.count).toBe(7);
    }
  });

  test('plain joins stay unrouted', () => {
    expect(routeLiveEvent(makeTestSubscribeEnvelope({ action: 1 }))).toBeNull();
    expect(routeLiveEvent(makeTestSubscribeEnvelope({ action: 0 }))).toBeNull();
  });

  test('ignores gaps, unknown types, and malformed frames', () => {
    expect(routeLiveEvent(makeTestGapEnvelope())).toBeNull();
    expect(routeLiveEvent({ topic: TOPIC.liveEvent, data: { eventType: EVENT_KIND.liveChat, event: null } })).toBeNull();
    expect(routeLiveEvent({ topic: TOPIC.liveEvent, data: {} })).toBeNull();
    expect(routeLiveEvent(null)).toBeNull();
    expect(routeLiveEvent({ type: 'pong' })).toBeNull();
  });
});

test('canonical LIVE payloads share validation with legacy frames without changing the provider type', () => {
  const cases = [
    ['follow', 'follow', makeTestFollowEnvelope()],
    ['gift', 'gift', makeTestGiftEnvelope()],
    ['chat', 'chat', makeTestChatEnvelope()],
    ['emote_chat', 'chat', makeTestEmoteChatEnvelope()],
    ['share', 'share', makeTestShareEnvelope()],
    ['subscription', 'subscribe', makeTestSubscribeEnvelope()],
    ['like', 'like', makeTestLikeEnvelope()],
  ] as const;
  for (const [name, kind, envelope] of cases) {
    const original = routeLiveEvent(envelope);
    if (!original) throw new Error('Invalid fixture: ' + name);
    const type = 'live.' + name;
    const event = { ...original.event, type, platform: 'provider:example' };
    const canonical = { topic: envelope.topic, data: { eventType: type, event } };
    expect(routeLiveEvent(canonical)).toEqual({ kind, event });
    expect(routeLiveEvent({ ...canonical, data: { eventType: type, event: { ...event, data: {} } } })).toBeNull();
  }
});

test('a canonical join cannot grant a subscription even with the legacy member action', () => {
  const original = routeLiveEvent(makeTestSubscribeEnvelope());
  if (original?.kind !== 'subscribe') throw Error('Invalid subscription fixture');
  function route(type: string) {
    const event = { ...original.event, type };
    return routeLiveEvent({ topic: TOPIC.liveEvent, data: { eventType: type, event } });
  }
  expect(route('live.join')).toBeNull();
  expect(route('tiktok.join')?.kind).toBe('subscribe');
  expect(route('tiktok.subscribe')?.kind).toBe('subscribe');
});
