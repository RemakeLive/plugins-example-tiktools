import { expect, test } from 'bun:test';
import { defaults } from '../shared/index.ts';
import { packProjects, projectValues, readProjects } from '../shared/projects.ts';
import { pixel } from './pixel.ts';

test('opening legacy settings and saving a second target preserves the original artwork', () => {
  const original = defaults();
  original.gift.image = pixel;
  const previous = readProjects(projectValues({ scene: JSON.stringify(original) }));
  const copy = { ...defaults(), document: 'second' };
  const values = packProjects(previous, original.document, copy);
  if (typeof values === 'string') throw Error(values);
  const next = readProjects(values);
  expect([...next.values()]).toEqual([copy, original]);
  expect(JSON.parse(values.scene)).toEqual(copy);
  expect(packProjects(next, copy.document, original)).toBe('duplicate');
  expect(packProjects(next, undefined, copy)).toBe('duplicate');
  const updated = packProjects(next, copy.document, { ...copy, gift: { ...copy.gift, message: 'Hello' } });
  if (typeof updated === 'string') throw Error(updated);
  expect(readProjects(updated).get(copy.document)?.gift.message).toBe('Hello');
  expect(readProjects(updated).get(original.document)).toEqual(original);
});

test('invalid project collections never silently discard saved targets', () => {
  const scene = JSON.stringify(defaults());
  for (const projects of ['{}', '[null]', '[', '[' + scene + ']']) {
    expect(() => readProjects({ scene, projects })).toThrow();
  }
  expect(() => readProjects({ scene: '', projects: '[' + scene + ']' })).toThrow();
  expect(() => projectValues({ scene, projects: [] })).toThrow();
  expect(readProjects(projectValues({})).size).toBe(0);
});

test('storage exhaustion refuses the write before mutating projects', () => {
  const previous = new Map();
  for (let i = 0; i < 600; i++) previous.set(String(i), { ...defaults(), document: String(i) });
  expect(packProjects(previous, undefined, defaults())).toBe('full');
  expect(previous.size).toBe(600);
});
