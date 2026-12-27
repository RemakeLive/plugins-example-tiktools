import { expect, test } from 'bun:test';

for (const [plugin, templates] of [
  ['tts', { 'chat-command-tts': 'live.chat' }],
  ['sonicboom', { 'chat-tts': 'live.chat', 'gift-tts': 'live.gift' }],
] as const) {
  test(`${plugin} ships LIVE templates only to hosts that stamp the TikTok provider ID`, async () => {
    const manifest = await Bun.file(`plugins/${plugin}/plugin.json`).json();
    expect(Bun.semver.satisfies('4.7.0', manifest.engines.tiktools)).toBe(false);
    expect(Bun.semver.satisfies('4.8.0', manifest.engines.tiktools)).toBe(true);
    for (const [id, trigger] of Object.entries(templates)) {
      expect(manifest.templates).toContainEqual(expect.objectContaining({
        id,
        event: expect.objectContaining({ trigger }),
      }));
    }
  });
}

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
