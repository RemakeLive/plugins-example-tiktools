import { expect, test } from 'bun:test';
import { overlayEvent } from '@tiktools/overlay-sdk';
import { createWidgetRuntime } from '../../../../src/widgets/shared/widget-runtime.ts';
import { routeLiveEvent } from '../../../../src/widgets/shared/event-router.ts';

test('WebView dispatch filters, deduplicates and stops routing on disposal', () => {
  const target = new EventTarget();
  const seen: unknown[] = [];
  const runtime = createWidgetRuntime({ fragment: '', target, onEnvelope: e => seen.push(routeLiveEvent(e)?.kind) });
  const send = (id: string, type: string) => {
    const event = { id, type, data: { giftName: 'Rose', action: 3 } };
    const detail = { topic: 'live.event', data: { event } };
    target.dispatchEvent(new CustomEvent(overlayEvent, { detail }));
  };
  runtime.start();
  runtime.start();
  send('one', 'live.gift');
  send('one', 'live.gift');
  send('two', 'settings');
  send('three', 'live.subscription');
  runtime.stop();
  send('four', 'live.chat');
  expect(seen).toEqual(['gift', 'subscribe']);
});

test('only requested host snapshots reach a board', () => {
  const target = new EventTarget();
  const seen: string[] = [];
  const runtime = createWidgetRuntime({
    fragment: '', target, topics: ['ranking.updated'], onEnvelope: e => seen.push(e.topic),
  });
  runtime.start();
  for (const topic of ['ranking.updated', 'live.event', 'settings']) {
    target.dispatchEvent(new CustomEvent(overlayEvent, { detail: { topic, data: {} } }));
  }
  runtime.stop();
  expect(seen).toEqual(['ranking.updated']);
});
