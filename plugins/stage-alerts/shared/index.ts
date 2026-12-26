import { Director, createTracks, layerClock, sampleTracks, validateDocument, type Motion } from '@remakelive/stage-engine';
import { parseAlert, toSignal, type OverlayAlert, type OverlaySignal } from '@tiktools/overlay-sdk';
import manifest from '../plugin.json';

export const { actionTypes, templates, translations, eventTypes, id: pluginId } = manifest;
export const kinds = ['gift', 'follow', 'chat'] as const;
export type AlertKind = typeof kinds[number];
export const accents = ['mint', 'gold', 'pink'] as const;
export const durations = [2, 5, 10] as const;
export const effects = ['rise', 'fade', 'none'] as const;
export const messageLimit = 100;
export interface Presentation {
  accent: typeof accents[number];
  effect: typeof effects[number];
  badge: boolean;
  sound: boolean;
}
export interface AlertRule extends Presentation {
  enabled: boolean;
  message: string;
  seconds: typeof durations[number];
}
export interface StyledAlert extends OverlayAlert, Presentation { kind: AlertKind }
export type AlertSettings = Record<AlertKind, AlertRule> & { version: 1; document: string };

export function defaults(gift = '{name} sent {gift}', follow = '{name} followed!'): AlertSettings {
  const base = { enabled: true, seconds: 5, effect: 'rise', badge: true, sound: false } as const;
  return {
    version: 1, document: 'main',
    gift: { ...base, message: gift, accent: 'gold' },
    follow: { ...base, message: follow, accent: 'mint' },
    chat: { ...base, enabled: false, message: '{name}: {message}', accent: 'pink' },
  };
}

function parseRule(input: unknown, legacy: boolean): AlertRule | undefined {
  if (!input || typeof input !== 'object' || !('enabled' in input) || !('message' in input)
    || !('seconds' in input) || !('accent' in input)) return;
  const { enabled, message } = input;
  const seconds = durations.find(value => value === input.seconds);
  const accent = accents.find(value => value === input.accent);
  const effect = 'effect' in input ? effects.find(value => value === input.effect) : legacy ? 'rise' : undefined;
  const badge = 'badge' in input ? input.badge : legacy ? true : undefined;
  const sound = 'sound' in input ? input.sound : legacy ? false : undefined;
  if (typeof enabled !== 'boolean' || typeof message !== 'string' || !message.trim()
    || message.includes("\0") || message.length > messageLimit || !seconds || !accent || !effect
    || typeof badge !== 'boolean' || typeof sound !== 'boolean') return;
  return { enabled, message: message.trim(), seconds, accent, effect, badge, sound };
}

export function parseSettings(input: unknown): AlertSettings | undefined {
  if (!input || typeof input !== 'object' || !('gift' in input) || !('follow' in input)) return;
  const legacy = !('version' in input);
  if (!legacy && input.version !== 1) return;
  const gift = parseRule(input.gift, legacy);
  const follow = parseRule(input.follow, legacy);
  const chat = 'chat' in input ? parseRule(input.chat, legacy) : legacy ? defaults().chat : undefined;
  const document = 'document' in input ? input.document : legacy ? 'main' : undefined;
  if (gift && follow && chat && typeof document === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(document)) {
    return { version: 1, document, gift, follow, chat };
  }
}

export function styledAlert(settings: AlertSettings, event: unknown, preview = false) {
  const signal = toSignal({ topic: 'live.event', data: { event } });
  if (signal) return alertFromSignal(settings, signal, preview);
}

function style(kind: AlertKind, { accent, effect, badge, sound }: Presentation, alert: OverlayAlert): StyledAlert {
  return { ...alert, kind, accent, effect, badge, sound };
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

// Compile a fixed, script-free scene. User text only enters through the signal.
export function sceneFor(alert: StyledAlert) {
  const duration = Math.min(240, Math.floor(alert.durationMs / 3));
  const motions: Motion[] = !duration || alert.effect === 'none' ? [] : [
    { at: 'start', duration, properties: { opacity: [0, 1], y: [alert.effect === 'rise' ? 16 : 0, 0] } },
    { at: 'end', duration, properties: { opacity: [1, 0] } },
  ];
  return validateDocument({
    version: 1, width: 640, height: 180,
    components: { message: { source: '<template><strong>{{ text }}</strong></template>' },
      badge: { source: '<template><span>{{ kind }}</span></template>' } },
    scenes: [{ id: alert.kind, start: { signal: alert.kind }, duration: alert.durationMs, layers: [
      { id: 'message', component: 'message', props: { text: { $from: 'text' } }, motions },
      { id: 'badge', component: 'badge', hidden: !alert.badge, props: { kind: { $from: 'kind' } } },
    ] }],
  });
}

export function playStage(node: HTMLElement, alert: StyledAlert, still = false) {
  const director = new Director(sceneFor(alert));
  director.signal(alert.kind, { text: alert.text, kind: alert.kind }, alert.eventId);
  const run = director.runs[0];
  const layer = run?.scene.layers[0];
  if (!run || !layer) throw Error('Stage did not start the selected alert layer');
  const tracks = createTracks(layer.motions ?? []).get('root');
  node.dataset.stage = run.scene.id;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0;
  let audio: AudioContext | undefined;
  if (!still && alert.sound && typeof AudioContext !== 'undefined') {
    try {
      audio = new AudioContext();
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      gain.gain.setValueAtTime(0.06, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.14);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start();
      oscillator.stop(audio.currentTime + 0.15);
    } catch { /* A blocked audio device must not prevent visual playback. */ }
  }
  const start = performance.now();
  const draw = (now: number) => {
    director.advance(Math.max(0, now - start - run.time));
    const clock = layerClock(run, layer);
    if (!clock || !director.runs.length) {
      node.style.opacity = '0';
      return;
    }
    if (!reduced && tracks) {
      node.style.opacity = String(sampleTracks(tracks.get('opacity') ?? [], clock) ?? 1);
      node.style.transform = 'translateY(' + (sampleTracks(tracks.get('y') ?? [], clock) ?? 0) + 'px)';
    }
    frame = requestAnimationFrame(draw);
  };
  if (!still && !reduced && tracks) draw(start);
  return () => {
    cancelAnimationFrame(frame);
    void audio?.close();
    node.style.removeProperty('opacity');
    node.style.removeProperty('transform');
  };
}
