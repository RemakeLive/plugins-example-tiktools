import { describe, expect, test } from 'bun:test';
import { Director, createTracks, layerClock, sampleTracks } from '@remakelive/stage-engine';
import { overlayAction } from '@tiktools/overlay-sdk';
import { NATIVE_PROVIDER, widgetTopic } from '../../../src/widgets/shared/widget-topic.ts';
import { displayEvent } from '../shared/action.ts';
import guest from '../src/index.ts';
import { projectStageAction, winnerType, defaults, fromAction, parseSettings, sceneFor, styledAlert, templates, translations } from '../shared/index.ts';

const event = { type: 'live.gift', id: 'gift-42', user: { uniqueId: 'Luna' }, data: { giftName: 'Rose' } };
const call = (config: Record<string, unknown>) => guest.call({
  type: 'action', action: { typeId: overlayAction, config }, event,
});

describe('Stage browser and guest contract', () => {
  test('the browser package and guest advertise the same version', async () => {
    const manifest = await Bun.file(import.meta.dir + '/../plugin.json').json();
    const pkg = await Bun.file(import.meta.dir + '/../package.json').json();
    expect(pkg.version).toBe(manifest.version);
  });

  test('historical member and viewer events share the widget projection in the browser and guest', async () => {
    const config = { text: '{{ event.user.nickname }}' };
    for (const [type, action] of [
      ['tiktok.subscribe', 0], ['tiktok.join', 3], ['tiktok.join', 0],
      ['tiktok.like', 0], ['tiktok.share', 0], ['tiktok.emote_chat', 0],
    ] as const) {
      const source = { ...event, platform: NATIVE_PROVIDER, type, data: { action } };
      const canonical = { ...source, platform: 'other.provider', type: widgetTopic(type, action) };
      expect(displayEvent(source)?.type).toBe(canonical.type);
      expect(displayEvent(canonical)).toBe(canonical);
      const expected = projectStageAction(config, canonical);
      expect(expected.text).toBe('Luna');
      expect(projectStageAction(config, source)).toEqual(expected);
      const result = await guest.call({ type: 'action', action: { typeId: overlayAction, config }, event: source });
      expect(result.events).toEqual([{ type: 'overlay.alert', data: expected }]);
      expect(source.type).toBe(type);
      expect(() => projectStageAction(config, { ...source, platform: 'other.provider' })).toThrow('native TikTok');
    }
  });

  test('reserved event names cannot invent aliases or turn a plugin event into a viewer', async () => {
    const config = { text: 'Ready' };
    for (const type of ['tiktok.subscription', 'tiktok.chat.extra', 'tiktok.connected', 'live.subscribe']) {
      const source = { ...event, type, platform: NATIVE_PROVIDER };
      expect(() => projectStageAction(config, source)).toThrow('LIVE event');
      await expect(guest.call({ type: 'action', action: { typeId: overlayAction, config }, event: source }))
        .rejects.toThrow('LIVE event');
    }
    const custom = { ...event, type: 'example.tiktok.chat' };
    expect(displayEvent(custom)).toBe(custom);
    expect(projectStageAction(config, custom).text).toBe('Ready');
    expect(() => projectStageAction({ text: '{{ event.user.nickname }}' }, custom)).toThrow('Unsupported display field');
  });

  test('saved native rules project the same alert as current rules without rewriting the input', async () => {
    for (const kind of ['gift', 'follow', 'chat'] as const) {
      const source = {
        ...event, type: 'tiktok.' + kind, platform: 'org.remakelive.tiktok',
        match: { gift: 'Rose' }, data: { ...event.data, repeatCount: 4, comment: 'Hola' },
      };
      const config = { text: kind === 'gift' ? '{{match.gift}} × {{event.data.repeatCount}}' : '{{event.user.nickname}}' };
      const result = await guest.call({ type: 'action', action: { typeId: overlayAction, config }, event: source });
      expect(result.events).toEqual([{ type: 'overlay.alert',
        data: projectStageAction(config, { ...source, type: 'live.' + kind }) }]);
      expect(result.events[0].data.kind).toBe(kind);
      expect(source.type).toBe('tiktok.' + kind);
    }
  });

  test('historical topics require the native stamp and current SDK display data', () => {
    const gift = { ...event, type: 'tiktok.gift' };
    const config = { text: 'Gift' };
    for (const platform of [undefined, null, 'org.remakelive.twitch']) {
      expect(() => projectStageAction(config, { ...gift, platform })).toThrow('native TikTok');
    }
    expect(() => projectStageAction(config, {
      ...gift, platform: 'org.remakelive.tiktok', data: { ...event.data, isHistory: true },
    })).toThrow('current LIVE');
  });

  for (const template of templates) {
    test(template.id + ' delivers only display data to the selected document', async () => {
      for (const locale of Object.values(translations)) {
        expect(Object.keys(locale)).toContain(template.title.i18key);
      }
      const source = { ...event, type: template.event.trigger, data: {
        winnerId: 'Luna', winnerScore: 0, giftName: 'Rose', comment: '{{ globals.private }}', metadata: 'never forwarded',
      } };
      const action = template.actions[0];
      const result = await guest.call({ type: 'action', event: source,
        action: { ...action, config: { ...action.config, document: 'main' } } });
      const output = result.events[0];
      expect(output.type).toBe('overlay.alert');
      expect(projectStageAction({ ...action.config, document: 'main' }, source)).toEqual(output.data);
      expect(JSON.stringify(output.data)).not.toContain('never forwarded');
      expect(fromAction({ ...defaults(), document: 'another' }, output.data)).toBeUndefined();
      const alert = fromAction(defaults(), output.data);
      if (!alert) throw new Error('Missing alert');
      expect(alert.text).toBe(template.id === 'gift-alert' ? 'Luna sent Rose' :
        template.id === 'winner-alert' ? 'Luna · 0' :
        template.id === 'chat-alert' ? 'Luna: {{ globals.private }}' : 'Luna followed!');
      const director = new Director(sceneFor(alert));
      expect(director.signal(alert.kind, { text: alert.text }, alert.eventId)).toBe(true);
      expect(director.signal(alert.kind, {}, alert.eventId)).toBe(false);
      const run = director.runs[0];
      const layer = run.scene.layers[0];
      const tracks = createTracks(layer.motions ?? []).get('root')?.get('opacity');
      director.advance(120);
      const clock = layerClock(run, layer);
      if (!clock || !tracks) throw new Error('Missing Stage track');
      expect(sampleTracks(tracks, clock)).toBeGreaterThan(0);
      expect(sampleTracks(tracks, clock)).toBeLessThan(1);
      director.advance(alert.durationMs);
      expect(director.runs).toHaveLength(0);
    });
  }

  test('starter templates prefer the public name and preserve explicit identity fields', async () => {
    const user = { uniqueId: 'provider:demo:3:123', nickname: 'Demo' };
    for (const template of templates) {
      const trigger = template.event.trigger;
      const source = { ...event, type: trigger, user, data: { ...event.data, winnerId: 'Demo', winnerScore: 20, comment: 'hola' } };
      const action = template.actions[0];
      const display = await guest.call({ type: 'action', event: source,
        action: { ...action, config: { ...action.config, document: 'main' } } });
      expect(display.events[0].data.text).toStartWith('Demo');
      expect(display.events[0].data.text).not.toContain(user.uniqueId);
    }
    const saved = await guest.call({ type: 'action', event: { ...event, user },
      action: { typeId: overlayAction, config: { text: '{{ event.user.uniqueId }}' } } });
    expect(saved.events[0].data.text).toBe(user.uniqueId);
  });

  test('shares only the projected gift count and a matching public gift label with previews', async () => {
    const config = { text: '{{match.gift}} × {{event.data.repeatCount}}' };
    const source = { ...event, data: { ...event.data, repeatCount: 4 }, match: { gift: 'Rose' } };
    const preview = projectStageAction(config, source);
    expect(preview).toMatchObject({ text: 'Rose × 4', document: 'main', durationMs: 5000 });
    const result = await guest.call({ type: 'action', event: source, action: { typeId: overlayAction, config } });
    expect(result.events[0].data).toEqual(preview);
    expect(() => projectStageAction(config, { ...source, match: { gift: 'private' } })).toThrow();
    expect(() => projectStageAction({ text: '{{match.other}}' }, source)).toThrow();
  });

  test('rejects unsupported fields, targets, durations and oversized UTF-8 text', async () => {
    for (const bad of [{ document: '../other' }, { text: '🌹'.repeat(129) },
      { durationMs: '0' }, { durationMs: 60001 }, { text: '{{ globals.private }}' }]) {
      expect(() => projectStageAction({ text: 'hello', ...bad }, event)).toThrow();
      await expect(call({ text: 'hello', ...bad })).rejects.toThrow();
    }
  });

  test('reopens v1, rejects invalid replacements and never interprets viewer markup', () => {
    const settings = defaults();
    expect(parseSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
    expect(parseSettings({ ...settings, version: 3 })).toBeUndefined();
    const { gift, follow, chat } = settings;
    expect(parseSettings({ version: 1, document: 'main', gift, follow, chat })).toEqual(settings);
    expect(parseSettings({ ...settings, gift: { ...settings.gift, effect: 'url(x)' } })).toBeUndefined();
    expect(styledAlert(settings, { ...event, data: { isHistory: true } })).toBeUndefined();
    const alert = styledAlert(settings, { ...event, data: { giftName: '<script>bad()</script>' } });
    if (!alert) throw new Error('Missing sample');
    expect(alert.text).toContain('<script>');
    expect(JSON.stringify(sceneFor(alert))).not.toContain('bad()');
  });
});

test('portable scenes preserve document identity and refuse unreviewed layers or assets', async () => {
  const { portable, restore } = await import('../shared/portable.ts');
  const saved = defaults();
  saved.gift.effect = 'fade';
  saved.chat.sound = true;
  const doc = portable(saved);
  expect(restore(doc, 'main')).toEqual(saved);
  expect(() => restore(doc, 'other')).toThrow();
  const layer = doc.stage.scenes[0].layers[0];
  Object.assign(layer, { asset_sha256: '0'.repeat(64) });
  expect(() => restore(doc, 'main')).toThrow();
  layer.component = 'unknown';
  expect(() => restore(doc, 'main')).toThrow();
});

test('winner preview and guest reject stale, missing and unsafe ranking fields', async () => {
  const source = { id: 'winner-1', type: winnerType, data: { winnerId: '{{ globals.private }}', winnerScore: 0 } };
  const action = { typeId: overlayAction, config: { text: '{{ event.data.winnerId }} · {{ event.data.winnerScore }}' } };
  expect(styledAlert(defaults(), source)?.text).toBe('{{ globals.private }} · 0');
  for (const replacement of [{ winnerScore: -1 }, { winnerScore: undefined }, { winnerId: '' },
    { winnerScore: Number.MAX_SAFE_INTEGER + 1 }, { isHistory: true }]) {
    const bad = { ...source, data: { ...source.data, ...replacement } };
    expect(styledAlert(defaults(), bad)).toBeUndefined();
    await expect(guest.call({ type: 'action', action, event: bad })).rejects.toThrow();
  }
});

test('PNG layers are content addressed and require the original local bytes', async () => {
  const { portable, restore } = await import('../shared/portable.ts');
  const { pixel } = await import('./pixel.ts');
  const settings = defaults();
  Object.assign(settings.winner, { image: pixel, position: 'top', volume: 25, imageSize: 64 });
  const assets = new Map<string, Uint8Array>();
  expect(() => portable(settings)).toThrow();
  const doc = portable(settings, (key, data) => assets.set(key, data));
  const artwork = doc.stage.scenes.find(scene => scene.id === 'winner')?.layers.at(-1);
  if (!artwork) throw Error('Missing image layer');
  expect(artwork.asset_sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(doc)).not.toContain(pixel);
  expect(restore(doc, 'main', hash => assets.get(hash))).toEqual(settings);
  expect(() => restore(doc, 'main')).toThrow();
  expect(() => restore(doc, 'main', () => new Uint8Array([0]))).toThrow();
  artwork.asset_sha256 = '../other';
  expect(() => restore(doc, 'main', () => { throw Error('Unexpected read'); })).toThrow('Wrong Stage');
  for (const image of ['https://invalid.test', 'data:image/svg+xml,<svg/>', pixel + 'AAAA']) {
    expect(parseSettings({ ...settings, winner: { ...settings.winner, image } })).toBeUndefined();
  }
});

test('old three-scene checkpoints upgrade without accepting mixed components or duplicate scenes', async () => {
  const { portable, restore } = await import('../shared/portable.ts');
  const doc = portable(defaults());
  doc.stage.scenes.pop();
  expect(() => restore(doc, 'main')).toThrow();
  for (const scene of doc.stage.scenes) {
    scene.layers[1].component = 'stage-style-v1';
  }
  expect(restore(doc, 'main')).toEqual(defaults());
  doc.stage.scenes[0] = doc.stage.scenes[1];
  expect(() => restore(doc, 'main')).toThrow();
});

test('browser documents round-trip through the native adapter without account data', async () => {
  const { stageDocument, restoreStageDocument } = await import('../shared/index.ts');
  const { portable, restore } = await import('../shared/portable.ts');
  const settings = defaults();
  settings.document = 'session-a';
  settings.follow.message = 'Hola, {name}!';
  settings.chat.seconds = 10;
  const draft = { ...settings, privateField: 'host-only' };
  const value = stageDocument(draft);
  expect(value).toEqual(portable(settings));
  expect(JSON.stringify(value)).not.toContain('host-only');
  expect(restore(value, settings.document)).toEqual(settings);
  expect(restoreStageDocument(portable(settings), settings.document)).toEqual(settings);
  expect(() => restoreStageDocument(value, 'session-b')).toThrow();
  settings.gift.message = ' ';
  expect(() => stageDocument(settings)).toThrow();
});

test('browser interchange rejects artwork instead of losing it on the next save', async () => {
  const { stageDocument, restoreStageDocument } = await import('../shared/index.ts');
  const { portable } = await import('../shared/portable.ts');
  const { pixel } = await import('./pixel.ts');
  const settings = defaults();
  settings.winner.image = pixel;
  const value = portable(settings, () => {});
  expect(() => stageDocument(settings)).toThrow('local asset store');
  expect(() => restoreStageDocument(value, 'main')).toThrow('local asset store');
});
