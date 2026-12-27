import { expect, test } from 'bun:test';
import { createNodeCompiler } from '@remakelive/stage-engine/compiler/node';
import { defaults, kinds } from '../shared/index.ts';
import { alertProject } from '../shared/visual.ts';

test('every portable starter compiles without external imports or message interpolation', async () => {
  const compiler = await createNodeCompiler();
  const settings = defaults();
  for (const kind of kinds) {
    settings[kind].message = '<script>neverRun()</script>';
    settings[kind].seconds = 10;
    const project = alertProject(settings, kind, 'Test');
    const source = project.components.Alert.source;
    expect(source).not.toContain('neverRun');
    expect(source).not.toContain('__MESH__');
    expect(source).not.toContain('__OBJECT__');
    expect(source.length).toBeLessThan(65536);
    const bundle = await compiler.compile(project);
    const scene = bundle.document.scenes[0];
    expect(scene.start).toEqual({ signal: kind });
    expect(scene.duration).toBe(10000);
    expect(scene.layers[0].props?.text).toEqual({ $from: 'text', default: settings[kind].message });
  }
});

test('the editable card respects disabled motion and fade-only transitions', () => {
  const settings = defaults();
  settings.gift.effect = 'none';
  const still = alertProject(settings, 'gift', 'Gift').scenes[0].layers[0];
  expect(still.props?.still).toBe(true);
  expect(still.motions).toEqual([]);

  settings.gift.effect = 'fade';
  const fade = alertProject(settings, 'gift', 'Gift').scenes[0].layers[0];
  expect(fade.props?.still).toBe(false);
  expect(fade.props?.tracked).toBe(true);
  expect(fade.motions?.[0].properties.y).toEqual([0, 0]);
});
