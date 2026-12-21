import { describe, expect, test } from 'bun:test';
import {
  FollowController,
} from '../../../../src/widgets/shared/follow-controller.ts';
import {
  ShareController,
} from '../../../../src/widgets/shared/share-controller.ts';
import {
  SubscribeController,
} from '../../../../src/widgets/shared/subscribe-controller.ts';
import type {
  AlertBase,
  AlertController,
  AlertControllerHandlers,
  AlertControllerOptions,
} from '../../../../src/widgets/shared/alert-controller.ts';
import { createFakeClock } from '../../../../src/widgets/shared/test-clock.ts';
import {
  makeTestFollowEnvelope,
  makeTestGiftEnvelope,
  makeTestShareEnvelope,
  makeTestShareEvent,
  makeTestSubscribeEnvelope,
  toLiveEnvelope,
  type TestFollowOverrides,
  type TestShareOverrides,
  type TestSubscribeOverrides,
} from '../../../../src/widgets/shared/test-events.ts';
import { FIXTURE_ID, TOPIC, defined } from '../../../shared/index.ts';

type AlertOverrides = TestFollowOverrides | TestShareOverrides | TestSubscribeOverrides;

interface AlertCase {
  name: string;
  visibleMs: number;
  avatarUrl: string;
  create(handlers: AlertControllerHandlers, options: AlertControllerOptions): AlertController;
  makeEnvelope(overrides?: AlertOverrides): unknown;
}

// Follow, share and subscribe differ only in routed kind, default duration
// and log scope (see alert-controller.ts), so the shared behavior runs once
// per case here; kind-specific predicates stay in their own describes below.
const cases: AlertCase[] = [
  {
    name: 'follow',
    visibleMs: 4000,
    avatarUrl: 'https://cdn.example/a.png',
    create: (handlers, options) => new FollowController(handlers, options),
    makeEnvelope: (overrides) => makeTestFollowEnvelope(overrides),
  },
  {
    name: 'share',
    visibleMs: 4000,
    avatarUrl: 'https://cdn.example/s.png',
    create: (handlers, options) => new ShareController(handlers, options),
    makeEnvelope: (overrides) => makeTestShareEnvelope(overrides),
  },
  {
    name: 'subscribe',
    visibleMs: 5000,
    avatarUrl: 'https://cdn.example/sub.png',
    create: (handlers, options) => new SubscribeController(handlers, options),
    makeEnvelope: (overrides) => makeTestSubscribeEnvelope(overrides),
  },
];

function setup(alertCase: AlertCase, options: { queueCapacity?: number } = {}) {
  const fake = createFakeClock();
  const shown: AlertBase[] = [];
  const hidden: string[] = [];
  const controller = alertCase.create(
    {
      onShow: (alert) => void shown.push(alert),
      onHide: (id) => void hidden.push(id),
    },
    { queueCapacity: options.queueCapacity, clock: fake.clock },
  );
  return { fake, shown, hidden, controller };
}

for (const alertCase of cases) {
  describe(`${alertCase.name} controller`, () => {
    test('shows one alert, holds for the default duration, then hides', () => {
      const { fake, shown, hidden, controller } = setup(alertCase);
      expect(controller.handleEnvelope(alertCase.makeEnvelope())).toBe('shown');
      expect(shown).toHaveLength(1);
      const first = shown[0];
      if (first === undefined) throw new Error('expected a shown alert');
      expect(first.displayName).toBe('Viewer Name');
      expect(controller.currentAlert?.id).toBe(first.id);
      fake.advance(alertCase.visibleMs - 1);
      expect(hidden).toHaveLength(0);
      fake.advance(1);
      expect(hidden).toEqual([first.id]);
      expect(controller.currentAlert).toBeNull();
    });

    test('carries the sender avatar, null when TikTok sent none', () => {
      const { fake, shown, controller } = setup(alertCase);
      controller.handleEnvelope(
        alertCase.makeEnvelope({ user: { avatarUrl: alertCase.avatarUrl } }),
      );
      controller.handleEnvelope(
        alertCase.makeEnvelope({ user: { nickname: 'No Avatar' } }),
      );
      fake.advance(alertCase.visibleMs);
      expect(shown.map((alert) => alert.avatarUrl)).toEqual([alertCase.avatarUrl, null]);
    });

    test('queues bursts and serves them in order', () => {
      const { fake, shown, hidden, controller } = setup(alertCase);
      controller.handleEnvelope(
        alertCase.makeEnvelope({ user: { nickname: 'First' } }),
      );
      expect(controller.handleEnvelope(
        alertCase.makeEnvelope({ user: { nickname: 'Second' } }),
      )).toBe('queued');
      expect(controller.queueSize).toBe(1);
      fake.advance(alertCase.visibleMs);
      expect(hidden).toHaveLength(1);
      expect(shown.map((alert) => alert.displayName)).toEqual(['First', 'Second']);
      fake.advance(alertCase.visibleMs);
      expect(hidden).toHaveLength(2);
    });

    test('ignores history, duplicates, and non-matching events', () => {
      const { shown, controller } = setup(alertCase);
      expect(controller.handleEnvelope(
        alertCase.makeEnvelope({ isHistory: true }),
      )).toBe('history');
      const envelope = alertCase.makeEnvelope();
      expect(controller.handleEnvelope(envelope)).toBe('shown');
      expect(controller.handleEnvelope(envelope)).toBe('duplicate');
      expect(controller.handleEnvelope(makeTestGiftEnvelope())).toBe('ignored');
      expect(controller.handleEnvelope({ topic: TOPIC.liveEvent, data: 'garbage' })).toBe('ignored');
      expect(shown).toHaveLength(1);
    });
  });
}

describe('follow controller specifics', () => {
  const follow = defined(cases[0], 'the follow case');

  test('bounds the queue during bursts', () => {
    const { fake, shown, controller } = setup(follow, { queueCapacity: 2 });
    controller.handleEnvelope(follow.makeEnvelope({ user: { nickname: 'A' } }));
    controller.handleEnvelope(follow.makeEnvelope({ user: { nickname: 'B' } }));
    controller.handleEnvelope(follow.makeEnvelope({ user: { nickname: 'C' } }));
    controller.handleEnvelope(follow.makeEnvelope({ user: { nickname: 'D' } }));
    expect(controller.queueSize).toBe(2);
    fake.advance(12000);
    // Drop-oldest: A shows, then the freshest queued alerts C and D.
    expect(shown.map((alert) => alert.displayName)).toEqual(['A', 'C', 'D']);
  });

  test('falls back to uniqueId and Viewer for display names', () => {
    const { shown, controller } = setup(follow);
    controller.handleEnvelope(
      follow.makeEnvelope({ id: 'f1', user: { nickname: '', uniqueId: 'handle' } }),
    );
    expect(shown[0]?.displayName).toBe('handle');
    expect(shown[0]?.uniqueId).toBe('@handle');
  });
});

describe('share controller specifics', () => {
  function shareSetup() {
    const fake = createFakeClock();
    const shown: AlertBase[] = [];
    const controller = new ShareController(
      {
        onShow: (alert) => void shown.push(alert),
        onHide: () => {},
      },
      { clock: fake.clock },
    );
    return { fake, shown, controller };
  }

  test('a replayed message with the same msgId is a duplicate under a fresh envelope id', () => {
    const { shown, controller } = shareSetup();
    const event = makeTestShareEvent({ msgId: 'shared-789' });
    expect(controller.handleEnvelope(toLiveEnvelope(event))).toBe('shown');
    // TikTok replays recent messages after a reconnect; the host mints a new
    // envelope id for each emission, so only the upstream msgId can catch it.
    const replay = toLiveEnvelope({ ...event, id: 'tiktok-share-replay-1' });
    expect(controller.handleEnvelope(replay)).toBe('duplicate');
    expect(shown).toHaveLength(1);
  });

  test('two distinct messages from the same user both alert', () => {
    const { fake, shown, controller } = shareSetup();
    expect(controller.handleEnvelope(
      toLiveEnvelope(makeTestShareEvent({ msgId: 'shared-1' })),
    )).toBe('shown');
    expect(controller.handleEnvelope(
      toLiveEnvelope(makeTestShareEvent({ msgId: 'shared-2' })),
    )).toBe('queued');
    fake.advance(4000);
    expect(shown).toHaveLength(2);
  });

  test('the same msgId in another room is not a duplicate', () => {
    const { fake, shown, controller } = shareSetup();
    const event = makeTestShareEvent({ msgId: 'shared-1' });
    expect(controller.handleEnvelope(
      toLiveEnvelope({
        ...event,
        creator: { uniqueId: 'creator', roomId: FIXTURE_ID.room1 },
      }),
    )).toBe('shown');
    expect(controller.handleEnvelope(
      toLiveEnvelope({
        ...event,
        id: 'tiktok-share-other-room',
        creator: { uniqueId: 'creator', roomId: 'room-2' },
      }),
    )).toBe('queued');
    fake.advance(4000);
    expect(shown).toHaveLength(2);
  });
});

describe('subscribe controller specifics', () => {
  test('plain joins never alert, only member action 3', () => {
    const { shown, controller } = setup(defined(cases[2], 'the subscribe case'));
    expect(controller.handleEnvelope(
      makeTestSubscribeEnvelope({ action: 1 }),
    )).toBe('ignored');
    expect(controller.handleEnvelope(
      makeTestSubscribeEnvelope({ action: 0 }),
    )).toBe('ignored');
    expect(shown).toHaveLength(0);
    expect(controller.handleEnvelope(
      makeTestSubscribeEnvelope({ action: 3 }),
    )).toBe('shown');
    expect(shown).toHaveLength(1);
  });
});
