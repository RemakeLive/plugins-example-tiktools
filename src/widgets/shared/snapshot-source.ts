import type { ConnectionState, OverlaySource } from '@tiktools/overlay-sdk';
import { isRecord } from './event-parser.ts';

export function snapshotSource(
  doc: string,
  key: string,
  status: (state: ConnectionState) => void,
  clear: () => void,
): OverlaySource {
  const path = '/widgets/cloud-overlay/';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(doc) || !/^[a-f0-9]{64}$/.test(key)
    || location.protocol !== 'http:' || location.hostname !== '127.0.0.1' || location.pathname !== path) {
    throw new Error('Expected a private loopback widget snapshot URL');
  }
  return {
    subscribe(receive) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let epoch: number | undefined;
      let sequence: number | undefined;
      async function poll() {
        try {
          const response = await fetch(path + 'snapshot?doc=' + encodeURIComponent(doc), {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
            credentials: 'omit', redirect: 'error', cache: 'no-store',
            headers: { Authorization: 'Bearer ' + key },
          });
          if (controller.signal.aborted) return;
          if ([401, 403, 404, 409, 410].includes(response.status)) {
            status('denied');
            return;
          }
          if (!response.ok) throw new Error('Snapshot unavailable');
          const result: unknown = await response.json();
          if (controller.signal.aborted) return;
          if (!isRecord(result) || typeof result.epoch !== 'number' || typeof result.sequence !== 'number') {
            throw new Error('Invalid snapshot envelope');
          }
          status('connected');
          if (epoch !== undefined && result.epoch !== epoch) clear();
          epoch = result.epoch;
          if (sequence !== result.sequence && result.event !== null) receive(result.event);
          sequence = result.sequence;
        } catch {
          if (controller.signal.aborted) return;
          sequence = undefined;
          status('reconnecting');
        }
        timer = setTimeout(poll, 500);
      }
      status('connecting');
      void poll();
      return () => {
        controller.abort();
        clearTimeout(timer);
      };
    },
  };
}
