import { localSource, subscribeLive, webViewSource, type ConnectionState } from '@tiktools/overlay-sdk';
import { DEFAULT_TOPICS, LIVE_EVENT_TOPIC } from './config.ts';
import { isDomainEventEnvelope, isRecord } from './event-parser.ts';
import type { DomainEventEnvelope, EventGapData } from './event-types.ts';
import { createLogger } from './logger.ts';

const log = createLogger('runtime');
export type WidgetStatus = 'idle' | ConnectionState;

export interface WidgetRuntimeOptions {
  topics?: readonly string[];
  target?: EventTarget;
  fragment?: string;
  onEnvelope: (envelope: DomainEventEnvelope) => void;
  onGap?: (gap: EventGapData) => void;
  onStatus?: (status: WidgetStatus) => void;
}

export interface WidgetRuntime {
  start: () => void;
  stop: () => void;
}

export function createWidgetRuntime(options: WidgetRuntimeOptions): WidgetRuntime {
  const topics = options.topics ?? DEFAULT_TOPICS;
  const params = new URLSearchParams((options.fragment ?? window.location.hash).replace(/^#/, ''));
  if (['host', 'port', 'token'].some(key => params.has(key)) || params.getAll('source').length > 1) {
    throw new Error('Unsupported overlay configuration');
  }
  const url = params.get('source');
  const live = topics.includes(LIVE_EVENT_TOPIC);
  if (url !== null && !live) throw new Error('Snapshots require a WebView source');
  const gap = (lost: number) => options.onGap?.({ lost, resync: true });
  const source = url === null
    ? webViewSource(options.target)
    : localSource(url, options.onStatus, gap);
  const deliver = (frame: DomainEventEnvelope) => {
    try {
      options.onEnvelope(frame);
    } catch (error) {
      log.warn('overlay handler failed', error);
    }
  };
  let unsubscribe: (() => void) | undefined;
  return {
    start() {
      if (unsubscribe) return;
      // Snapshots come only from the embedding host, scoped to this behavior.
      unsubscribe = live ? subscribeLive(source, deliver) : source.subscribe(frame => {
        if (!isDomainEventEnvelope(frame) || !topics.includes(frame.topic)) return;
        if (frame.topic !== 'event.gap') return deliver(frame);
        if (isRecord(frame.data) && typeof frame.data.lost === 'number') gap(frame.data.lost);
      });
      if (url === null) options.onStatus?.('connected');
    },
    stop() {
      if (!unsubscribe) return;
      unsubscribe();
      unsubscribe = undefined;
      if (url === null) options.onStatus?.('closed');
    },
  };
}
