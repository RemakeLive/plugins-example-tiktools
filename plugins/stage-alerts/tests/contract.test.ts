import { describe, expect, test } from 'bun:test';
import { Director, createTracks, layerClock, sampleTracks } from '@remakelive/stage-engine';
import { overlayAction } from '@tiktools/overlay-sdk';
import guest from '../src/index.ts';
import { defaults, fromAction, parseSettings, sceneFor, styledAlert, templates, translations } from '../shared/index.ts';

const event = { type: 'live.gift', id: 'gift-42', user: { uniqueId: 'Luna' }, data: { giftName: 'Rose' } };
const call = (config: Record<string, unknown>) => guest.call({
  type: 'action', action: { typeId: overlayAction, config }, event,
});

describe('Stage browser and guest contract', () => {
  for (const template of templates) {
    test(template.id + ' delivers only display data to the selected document', async () => {
      for (const locale of Object.values(translations)) {
        expect(Object.keys(locale)).toContain(template.title.i18key);
      }
      const source = { ...event, type: template.event.trigger, data: {
        giftName: 'Rose', comment: '{{ globals.private }}', metadata: 'never forwarded',
      } };
      const action = template.actions[0];
      const result = await guest.call({ type: 'action', event: source,
        action: { ...action, config: { ...action.config, document: 'main' } } });
      const output = result.events[0];
      expect(output.type).toBe('overlay.alert');
      expect(JSON.stringify(output.data)).not.toContain('never forwarded');
      expect(fromAction({ ...defaults(), document: 'another' }, output.data)).toBeUndefined();
      const alert = fromAction(defaults(), output.data);
      if (!alert) throw new Error('Missing alert');
      expect(alert.text).toBe(template.id === 'gift-alert' ? 'Luna sent Rose' :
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
      const source = { ...event, type: trigger, user, data: { ...event.data, comment: 'hola' } };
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

  test('rejects unsupported fields, targets, durations and oversized UTF-8 text', async () => {
    for (const bad of [{ document: '../other' }, { text: '🌹'.repeat(129) },
      { durationMs: '0' }, { durationMs: 60001 }, { text: '{{ globals.private }}' }]) {
      await expect(call({ text: 'hello', ...bad })).rejects.toThrow();
    }
  });

  test('reopens v1, rejects invalid replacements and never interprets viewer markup', () => {
    const settings = defaults();
    expect(parseSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
    expect(parseSettings({ ...settings, version: 2 })).toBeUndefined();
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
