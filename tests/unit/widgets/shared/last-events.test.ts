import { describe, expect, test } from 'bun:test';
import { ChatController } from '../../../../src/widgets/shared/chat-controller.ts';
import { parseLiveEvent } from '../../../../src/widgets/shared/event-parser.ts';
import { LastEventCache } from '../../../../src/widgets/shared/last-events.ts';
import { makeTestChatEnvelope, makeTestEnvelopeFor, makeTestGapEnvelope, makeTestGiftEnvelope } from '../../../../src/widgets/shared/test-events.ts';
import { EVENT_KIND, TOPIC, defined } from '../../../shared/index.ts';
import { propertyOf } from '../../support/json.ts';

describe('LastEventCache', () => {
  test('records one envelope per type and ignores non-live frames', () => {
    const cache = new LastEventCache();
    cache.record(makeTestGapEnvelope());
    cache.record(null);
    cache.record({ topic: TOPIC.liveEvent, data: { nope: true } });
    expect(cache.size).toBe(0);

    cache.record(makeTestEnvelopeFor(EVENT_KIND.liveGift, { data: { giftName: 'Galaxy' } }));
    cache.record(makeTestEnvelopeFor(EVENT_KIND.liveChat));
    cache.record(makeTestEnvelopeFor(EVENT_KIND.liveGift, { data: { giftName: 'Rose' } }));
    expect(cache.types).toEqual([EVENT_KIND.liveGift, EVENT_KIND.liveChat]);
  });

  test('replays the latest payload with fresh identity', () => {
    const cache = new LastEventCache();
    expect(cache.replay(EVENT_KIND.liveGift)).toBeNull();
    cache.record(makeTestGiftEnvelope({ giftName: 'Galaxy', diamondCount: 1000 }));
    const replay = cache.replay(EVENT_KIND.liveGift);
    expect(replay).not.toBeNull();
    const payload = parseLiveEvent(defined(replay));
    const data = payload?.event.data;
    expect(propertyOf(data, 'giftName')).toBe('Galaxy');
    expect(propertyOf(data, 'diamondCount')).toBe(1000);
    expect(payload?.event.id).toContain('-replay-');
    // Replaying never mutates the stored envelope.
    const again = cache.replay(EVENT_KIND.liveGift);
    expect(again).not.toBeNull();
    expect(parseLiveEvent(defined(again))?.event.id).toContain('-replay-');
  });
});

test('explicit replay survives controller deduplication even within a single tick', () => {
  const cache = new LastEventCache();
  const controller = new ChatController({ onMessages() {} });
  const original = makeTestChatEnvelope({ comment: 'hello', msgId: 'source-1' });
  cache.record(original);
  expect(controller.handleEnvelope(original)).toBe('added');
  expect(controller.handleEnvelope(original)).toBe('duplicate');
  expect(controller.handleEnvelope(cache.replay('live.chat'))).toBe('added');
  expect(controller.handleEnvelope(cache.replay('live.chat'))).toBe('added');
  expect(controller.handleEnvelope(original)).toBe('duplicate');
  expect(controller.snapshot).toHaveLength(3);
});

test('legacy chat aliases share identity only with the native provider', () => {
  const cache = new LastEventCache();
  const controller = new ChatController({ onMessages() {} });
  const source = defined(parseLiveEvent(makeTestChatEnvelope({ comment: 'hello', msgId: 'source-2' })));
  function frame(type: string, platform?: string, eventType = type) {
    const event = { ...source.event, type, platform };
    return { topic: TOPIC.liveEvent, data: { eventType, event } };
  }
  const legacy = frame('tiktok.chat');
  const native = frame(EVENT_KIND.liveChat, 'org.remakelive.tiktok');
  const external = frame(EVENT_KIND.liveChat, 'provider:example');
  expect(controller.handleEnvelope(legacy)).toBe('added');
  expect(controller.handleEnvelope(native)).toBe('duplicate');
  expect(controller.handleEnvelope(external)).toBe('added');
  expect(controller.snapshot).toHaveLength(2);
  cache.record(legacy);
  expect(cache.types).toEqual([EVENT_KIND.liveChat]);
  expect(cache.has('tiktok.chat')).toBe(true);
  expect(parseLiveEvent(defined(cache.replay('tiktok.chat')))?.event.type).toBe(EVENT_KIND.liveChat);
  cache.record(external);
  expect(cache.has('tiktok.chat')).toBe(false);
  expect(cache.replay('tiktok.chat')).toBeNull();
  expect(cache.has(EVENT_KIND.liveChat)).toBe(true);
  expect(parseLiveEvent(frame('tiktok.chat', 'provider:example'))).toBeNull();
  expect(parseLiveEvent(frame(EVENT_KIND.liveChat, undefined, 'live.gift'))).toBeNull();
  expect(parseLiveEvent(frame('tiktok.custom'))?.eventType).toBe('tiktok.custom');
});
