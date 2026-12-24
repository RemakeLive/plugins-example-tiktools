import { expect, test } from 'bun:test';

test('TikTok example templates keep their source restriction under canonical LIVE triggers', async () => {
  const files = [
    ...new Bun.Glob('examples/{templates,profiles}/*.json').scanSync('.'),
    'plugins/sonicboom/plugin.json',
    'plugins/tts/plugin.json',
    'examples/sonicboom-server-declarative/plugin.json',
  ];
  const triggers = new Set<string>();
  for (const path of files) {
    const document = await Bun.file(path).json();
    for (const template of document.templates ?? [document]) {
      const { trigger, filters, matchMode } = (template.template ?? template).event;
      expect(trigger).toMatch(/^live\./);
      expect(matchMode ?? 'and').toBe('and');
      expect(filters).toContainEqual({
        path: 'event.platform',
        operator: 'eq',
        value: 'org.remakelive.tiktok',
      });
      triggers.add(trigger);
    }
  }
  expect(triggers).toContain('live.share');
  expect(triggers).toContain('live.chat');
});
