import { h, provide, render, shallowReactive } from 'vue';
import type { StageDocument } from '@remakelive/stage-engine';
import { layerKey } from '@remakelive/stage-engine/component';
import Card, { source, gifts, css } from '../lib/compiled.js';
import { playStage, sampleAlert, sceneFor, type AlertKind, type AlertSettings, type StyledAlert } from './index.ts';

export const alertStyles: string = css;
const objects = { gift: 'rose', follow: 'heart', chat: 'bubble', winner: 'coin' } as const;

// Only build-time assets enter the source. Signal data stays in the layer props.
export function starter(kind: AlertKind): string {
  const object = objects[kind];
  return source.replace('__OBJECT__', object).replace('__MESH__', gifts[object]);
}

export function alertProject(settings: AlertSettings, kind: AlertKind, label: string): StageDocument {
  const alert = sampleAlert(settings, kind);
  if (!alert) throw Error('Invalid Stage sample');
  return {
    version: 1, name: label, width: 800, height: 450,
    components: { Alert: { source: starter(kind) } },
    scenes: [{
      id: kind, start: { signal: kind }, duration: alert.durationMs,
      layers: [{
        id: 'alert', component: 'Alert',
        motions: sceneFor(alert).scenes[0].layers[0].motions,
        props: {
          event: kind, kind: label, accent: alert.accent, badge: alert.badge,
          tracked: true, still: alert.effect === 'none',
          text: { $from: 'text', default: alert.text },
        },
      }],
    }],
  };
}

// Keep one Vue root per display so typing into an editor reuses its WebGL context.
export function createDisplay(node: HTMLElement) {
  const clock = shallowReactive({
    time: 0, duration: 0, playing: false, reducedMotion: false,
    step: 0, width: 800, height: 450, data: {},
  });
  const Host = {
    inheritAttrs: false,
    setup(_: unknown, { attrs }: { attrs: Record<string, unknown> }) {
      provide(layerKey, clock);
      return () => h(Card, attrs);
    },
  };
  let stop: (() => void) | undefined;
  return {
    show(alert: StyledAlert, label: string, still = false) {
      stop?.();
      const object = objects[alert.kind];
      clock.time = 0;
      clock.duration = alert.durationMs;
      clock.reducedMotion = still || alert.effect === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;
      clock.playing = !clock.reducedMotion;
      render(h(Host, {
        key: alert.image ? 'image' : object, object, mesh: gifts[object],
        kind: label, text: alert.text, event: alert.kind, accent: alert.accent,
        badge: alert.badge, image: alert.image, size: alert.imageSize, position: alert.position,
        tracked: true, still: !clock.playing,
      }), node);
      const card = node.querySelector('article');
      if (!card) throw Error('Stage card did not mount');
      stop = playStage(card, alert, !clock.playing, time => { clock.time = time; });
    },
    clear() {
      stop?.();
      stop = undefined;
      render(null, node);
    },
  };
}
