/**
 * Last-live-envelope memory for widget emulation. The runtime records each
 * real overlay envelope per event type so the test hook can replay actual
 * data (`emitLast`) instead of synthetic samples.
 *
 * In-memory only, on purpose: replaying yesterday's viewer from disk would
 * be stale and surprising, and persisting chat text invites PII retention
 * questions. A reload starts with an empty cache and honest `false` from
 * `replay`.
 */

import { LIVE_EVENT_TOPIC } from './config.ts';
import { isDomainEventEnvelope, isRecord, parseLiveEvent } from './event-parser.ts';
import type { DomainEventEnvelope, LiveEventPayload } from './event-types.ts';
import { NATIVE_PROVIDER, widgetTopic } from './widget-topic.ts';

export class LastEventCache {
  private readonly envelopes = new Map<string, LiveEventPayload>();
  private sequence = 0;

  /** Event types with a recorded envelope, in first-seen order. */
  get types(): string[] {
    return [...this.envelopes.keys()];
  }

  get size(): number {
    return this.envelopes.size;
  }

  /**
   * Records one overlay frame when it carries a live event. Non-live topics
   * and malformed frames are ignored (never throw).
   */
  record(value: unknown): void {
    if (!isDomainEventEnvelope(value)) return;
    const payload = parseLiveEvent(value);
    if (!payload) return;
    this.envelopes.set(payload.eventType, structuredClone(payload));
  }

  /** True when a live envelope of this type was recorded. */
  has(eventType: string): boolean {
    return this.lookup(eventType) !== undefined;
  }

  private lookup(type: string): LiveEventPayload | undefined {
    const key = widgetTopic(type);
    const payload = this.envelopes.get(key);
    if (key !== type && payload?.event.platform !== NATIVE_PROVIDER) return undefined;
    return payload;
  }

  /**
   * Fresh replayable copy of the last live envelope of one type: same
   * payload, new id and timestamp so re-emulation never trips duplicate
   * protection. Returns null when nothing was recorded.
   */
  replay(eventType: string): DomainEventEnvelope | null {
    const stored = this.lookup(eventType);
    if (!stored) return null;
    const payload = structuredClone(stored);
    const { event } = payload;
    event.timestamp = Date.now();
    event.id = `${event.id}-replay-${event.timestamp}-${++this.sequence}`;
    // Explicit playback needs a fresh identity even for upstream messages.
    if (isRecord(event.data) && 'msgId' in event.data) event.data.msgId = '0';
    return { topic: LIVE_EVENT_TOPIC, data: payload };
  }

  clear(): void {
    this.envelopes.clear();
  }
}
