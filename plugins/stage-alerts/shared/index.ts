import { Director, createTracks, layerClock, sampleTracks, validateDocument, type Motion } from '@remakelive/stage-engine';
import { command, definePluginApi } from '@tiktools/plugin-sdk/web';
import { parseAlert, webAlert, toSignal, type OverlayAlert, type OverlaySignal } from '@tiktools/overlay-sdk';
import { winnerType, projectWinner } from './winner.js';
import { imageBytes } from './images.js';
export { projectStageAction, type StageEvent } from './action.ts';
export { winnerType, projectWinner } from './winner.js';
export { importImage } from './images.js';
import { encodeStage, decodeStage } from './document.ts';
import manifest from '../plugin.json';

export const stageManifest = manifest;
export const { actionTypes, templates, translations, eventTypes, id: pluginId } = manifest;
export const kinds = ['gift', 'follow', 'chat', 'winner'] as const;
export type AlertKind = typeof kinds[number];
export const accents = ['mint', 'gold', 'pink'] as const;
export const durations = [2, 5, 10] as const;
export const effects = ['rise', 'fade', 'none'] as const;
export const positions = ['left', 'top', 'right'] as const;
export const sizes = [32, 48, 64] as const;
export const volumes = [25, 50, 100] as const;
export const messageLimit = 100;
export interface Presentation {
  accent: typeof accents[number];
  effect: typeof effects[number];
  badge: boolean;
  sound: boolean;
  volume: typeof volumes[number];
  position: typeof positions[number];
  imageSize: typeof sizes[number];
  image: string;
}
export interface AlertRule extends Presentation {
  enabled: boolean;
  message: string;
  seconds: typeof durations[number];
}
export interface StyledAlert extends OverlayAlert, Presentation { kind: AlertKind }
export type AlertSettings = Record<AlertKind, AlertRule> & { version: 2; document: string };

const layerDefaults = { volume: 100, position: 'left', imageSize: 48, image: '' } as const;

export function defaults(gift = '{name} sent {gift}', follow = '{name} followed!'): AlertSettings {
  const base = { ...layerDefaults, enabled: true, seconds: 5, effect: 'rise', badge: true, sound: false } as const;
  return {
    version: 2, document: 'main',
    winner: { ...base, message: '{name} · {score}', accent: 'gold' },
    gift: { ...base, message: gift, accent: 'gold' },
    follow: { ...base, message: follow, accent: 'mint' },
    chat: { ...base, enabled: false, message: '{name}: {message}', accent: 'pink' },
  };
}

function parseRule(input: unknown, legacy: boolean, previous: boolean): AlertRule | undefined {
  if (!input || typeof input !== 'object' || !('enabled' in input) || !('message' in input)
    || !('seconds' in input) || !('accent' in input)) return;
  const { enabled, message } = input;
  const layers = previous ? layerDefaults : input;
  if (!('volume' in layers) || !('imageSize' in layers) || !('image' in layers) || !('position' in layers)) return;
  const { image } = layers;
  const volume = volumes.find(value => value === layers.volume);
  const imageSize = sizes.find(value => value === layers.imageSize);
  const position = positions.find(value => value === layers.position);
  if (!volume || !position || !imageSize || typeof image !== 'string' || (image && !imageBytes(image))) return;
  const seconds = durations.find(value => value === input.seconds);
  const accent = accents.find(value => value === input.accent);
  const effect = 'effect' in input ? effects.find(value => value === input.effect) : legacy ? 'rise' : undefined;
  const badge = 'badge' in input ? input.badge : legacy ? true : undefined;
  const sound = 'sound' in input ? input.sound : legacy ? false : undefined;
  if (typeof enabled !== 'boolean' || typeof message !== 'string' || !message.trim()
    || message.includes("\0") || message.length > messageLimit || !seconds || !accent || !effect
    || typeof badge !== 'boolean' || typeof sound !== 'boolean') return;
  return { enabled, message: message.trim(), seconds, accent, effect, badge, sound, volume, position, imageSize, image };
}

export function parseSettings(input: unknown): AlertSettings | undefined {
  if (!input || typeof input !== 'object' || !('gift' in input) || !('follow' in input)) return;
  const legacy = !('version' in input);
  if (!legacy && input.version !== 1 && input.version !== 2) return;
  const previous = legacy || input.version === 1;
  const winner = previous ? defaults().winner : 'winner' in input && parseRule(input.winner, false, false);
  const gift = parseRule(input.gift, legacy, previous);
  const follow = parseRule(input.follow, legacy, previous);
  const chat = 'chat' in input ? parseRule(input.chat, legacy, previous) : legacy ? defaults().chat : undefined;
  const document = 'document' in input ? input.document : legacy ? 'main' : undefined;
  if (gift && follow && chat && winner && typeof document === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(document)) {
    return { version: 2, document, gift, follow, chat, winner };
  }
}

export function styledAlert(settings: AlertSettings, event: unknown, preview = false) {
  const winner = projectWinner(event);
  if (winner) {
    const rule = settings.winner;
    if (!preview && !rule.enabled) return;
    const text = rule.message.replace(/\{(name|score)\}/g, token => token === '{name}' ? winner.name : winner.score);
    const alert = parseAlert({ eventId: winner.id, text, durationMs: rule.seconds * 1000, document: settings.document });
    if (alert) return style('winner', rule, alert);
    return;
  }
  const signal = toSignal({ topic: 'live.event', data: { event } });
  if (signal) return alertFromSignal(settings, signal, preview);
}

export function sampleAlert(settings: AlertSettings, kind: AlertKind) {
  const event = kind === 'winner'
    ? { type: winnerType, data: { winnerId: 'Luna', winnerScore: 42 } }
    : { type: 'live.' + kind, user: { nickname: 'Luna' }, data: { giftName: 'Rose', comment: 'Hello!' } };
  return styledAlert(settings, { id: 'sample-' + kind, ...event }, true);
}

function style(kind: AlertKind, { accent, effect, badge, sound, volume, imageSize, position, image }: Presentation, alert: OverlayAlert): StyledAlert {
  return { ...alert, kind, accent, effect, badge, sound, volume, imageSize, position, image };
}

export function alertFromSignal(settings: AlertSettings, signal: OverlaySignal, preview = false): StyledAlert | undefined {
  const kind = kinds.find(value => value === signal.name);
  if (!kind) return;
  const rule = settings[kind];
  if (!preview && !rule.enabled) return;
  const text = rule.message.replace(/\{(name|gift|message)\}/g, token =>
    token === '{name}' ? signal.data.name : token === '{gift}' && kind === 'gift' ? signal.data.gift :
      token === '{message}' && kind === 'chat' ? signal.data.message : token);
  const alert = parseAlert({ eventId: signal.id, text, durationMs: rule.seconds * 1000, document: settings.document });
  if (alert) return style(kind, rule, alert);
}

export function fromAction(settings: AlertSettings, input: unknown) {
  const alert = parseAlert(input);
  if (!alert || alert.document !== settings.document || !input || typeof input !== 'object' || !('kind' in input)) return;
  const kind = kinds.find(value => value === input.kind);
  if (kind) return style(kind, settings[kind], alert);
}

// Only reviewed components enter the scene. User content is signal data.
export function sceneFor(alert: StyledAlert) {
  const duration = Math.min(240, Math.floor(alert.durationMs / 3));
  const motions: Motion[] = !duration || alert.effect === 'none' ? [] : [
    { at: 'start', duration, properties: { opacity: [0, 1], y: [alert.effect === 'rise' ? 16 : 0, 0] } },
    { at: 'end', duration, properties: { opacity: [1, 0] } },
  ];
  return validateDocument({
    version: 1, width: 640, height: 180,
    components: { message: { source: '<template><strong>{{ text }}</strong></template>' },
      artwork: { source: '<template><img :src="image" alt="" /></template>' },
      badge: { source: '<template><span>{{ kind }}</span></template>' } },
    scenes: [{ id: alert.kind, start: { signal: alert.kind }, duration: alert.durationMs, layers: [
      { id: 'message', component: 'message', props: { text: { $from: 'text' } }, motions },
      { id: 'artwork', component: 'artwork', hidden: !alert.image,
        width: alert.imageSize, height: alert.imageSize, props: { image: { $from: 'image' } },
        motions: !duration || alert.effect === 'none' ? [] : [
          { at: 'start', duration, properties: { scale: [0.8, 1], opacity: [0, 1] } },
        ] },
      { id: 'badge', component: 'badge', hidden: !alert.badge, props: { kind: { $from: 'kind' } } },
    ] }],
  });
}

export function playStage(node: HTMLElement, alert: StyledAlert, still = false, onFrame?: (time: number) => void) {
  const director = new Director(sceneFor(alert));
  director.signal(alert.kind, { text: alert.text, kind: alert.kind, image: alert.image }, alert.eventId);
  const run = director.runs[0];
  const layer = run?.scene.layers[0];
  if (!run || !layer) throw Error('Stage did not start the selected alert layer');
  const tracks = createTracks(layer.motions ?? []).get('root');
  node.dataset.stage = run.scene.id;
  node.dataset.position = alert.position;
  const art = node.querySelector<HTMLElement>('[data-stage-art]');
  const imageLayer = run.scene.layers.find(item => item.id === 'artwork' && !item.hidden);
  const imageTracks = imageLayer && createTracks(imageLayer.motions ?? []).get('root');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0;
  const start = performance.now();
  const draw = (now: number) => {
    director.advance(Math.max(0, now - start - run.time));
    const clock = layerClock(run, layer);
    if (!clock || !director.runs.length) {
      node.style.opacity = '0';
      return;
    }
    onFrame?.(clock.time);
    if (!reduced && tracks) {
      node.style.opacity = String(sampleTracks(tracks.get('opacity') ?? [], clock) ?? 1);
      node.style.transform = 'translateY(' + (sampleTracks(tracks.get('y') ?? [], clock) ?? 0) + 'px)';
    }
    if (art && imageLayer && imageTracks) {
      const imageClock = layerClock(run, imageLayer);
      if (imageClock) {
        art.style.transform = 'scale(' + (sampleTracks(imageTracks.get('scale') ?? [], imageClock) ?? 1) + ')';
        art.style.opacity = String(sampleTracks(imageTracks.get('opacity') ?? [], imageClock) ?? 1);
      }
    }
    frame = requestAnimationFrame(draw);
  };
  if (!still && !reduced && tracks) draw(start);
  return () => {
    cancelAnimationFrame(frame);
    art?.style.removeProperty('transform');
    art?.style.removeProperty('opacity');
    node.style.removeProperty('opacity');
    node.style.removeProperty('transform');
  };
}

// Shared between the editor and its host. Decoders select all wire fields.
const empty = (value: unknown) => value === null ? null : undefined;
function readEvent(value: unknown) {
  const alert = parseAlert(value);
  if (!alert || !value || typeof value !== 'object' || !('kind' in value)) return;
  const kind = kinds.find(key => key === value.kind);
  if (kind) return { ...alert, kind };
}
export const stageApi = definePluginApi({
  commands: {
    load: command(empty, parseSettings),
    ready: command(empty, empty),
    save: command(parseSettings, empty),
    preview: command(webAlert, empty),
    exportDocument: command(parseSettings, empty),
    close: command(empty, empty),
  },
  events: { alert: readEvent },
});

/** Portable overlay/v1 data for hosts without a local artwork store. */
export function stageDocument(settings: AlertSettings) {
  return encodeStage(settings);
}

/** Reject incompatible documents and references the browser cannot resolve. */
export function restoreStageDocument(input: unknown, localId: string): AlertSettings {
  return decodeStage(input, localId);
}
