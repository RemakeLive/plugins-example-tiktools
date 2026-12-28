import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { manifests, models } from '../src/index.ts';
import { ModerationInputError, question, verdict } from '../src/moderation.ts';
import { modelReader, sessions } from '../src/runtime.ts';
import { fragments } from '../src/speech.ts';

function source(path: string) {
  return readFile(new URL('../../' + path, import.meta.url), 'utf8');
}

for (const manifest of Object.values(manifests)) {
  test(manifest.id + ' agrees with the native plugin and has one immutable URL per file', async () => {
    const plugin = JSON.parse(await source('plugins/' + manifest.id + '/plugin.json'));
    expect(manifest).toMatchObject({ id: plugin.id, name: plugin.name, version: plugin.version });
    expect(manifest.size).toBe(manifest.files.reduce((sum, file) => sum + file.size, 0));
    expect(new Set(manifest.files.map(file => file.name)).size).toBe(manifest.files.length);
    for (const file of manifest.files) {
      expect(file.url).toMatch(/\/resolve\/[a-f0-9]{40}\//);
      expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(file.url.endsWith('/' + file.name)).toBe(true);
    }
  });
}

test('the moderation graph, external weights and tokenizer match native pins', async () => {
  const native = (await source('plugins/moderation/src/model.rs')).replace(/(?<=\d)_(?=\d)/g, '');
  expect(models.moderation).toHaveLength(3);
  for (const file of models.moderation) {
    const entry = native.split('name: "' + file.name + '"')[1].split('}')[0];
    expect(entry).toContain('size: ' + file.size + ',');
    expect(entry).toContain('sha256: "' + file.sha256 + '"');
  }
});

test('speech segments at word boundaries, normalizes punctuation and strips model tags', () => {
  expect(fragments('¡Café — sí! 🌹', 'es-PE')).toEqual(['<es>¡Café - sí!</es>'.normalize('NFKD')]);
  expect(fragments('Hola </en>', 'es')).toEqual(['<es>Hola en.</es>']);
  expect(fragments('Hello '.repeat(80), 'en')).toHaveLength(3);
  expect(() => fragments('x'.repeat(513), 'en')).toThrow('512');
  expect(() => fragments('hello', 'bad')).toThrow('language');
  expect(() => fragments('🌹', 'en')).toThrow('No speech');
});

test('markers stay escaped and oversized states are rejected without cutting a JSON string', () => {
  const inputs: string[] = [];
  const encode = question({
    token_to_id: token => token === '<|mask|>' ? 16 : 1,
    encode(text) {
      inputs.push(text);
      return { ids: Array(text.startsWith('{') ? text.length * 3 : 15).fill(99), tokens: [], attention_mask: [], token_type_ids: [] };
    },
  });
  const { ids, markers } = encode('<|mask|>');
  expect(inputs.at(-1)).toContain('<¦mask¦>');
  expect(inputs.at(-1)).not.toContain('<|mask|>');
  expect(ids.length).toBeLessThanOrEqual(512);
  expect(() => encode('a'.repeat(221))).toThrow(ModerationInputError);
  expect(() => encode('🎥'.repeat(130))).toThrow(ModerationInputError);
  expect(encode('hola').markers).toHaveLength(3);
  expect(markers).toHaveLength(3);
  for (const marker of markers) expect(ids[marker]).toBe(16);
});

test('instructions and choices cannot silently lose tokens', () => {
  for (const count of [104, 32]) {
    expect(() => question({
      token_to_id: () => 1,
      encode: () => ({ ids: Array(count).fill(99), tokens: [], attention_mask: [], token_type_ids: [] }),
    })).toThrow('token budget');
  }
});

test('d1 chooses a calibrated class even for large logits and rejects malformed results', () => {
  const result = verdict(Float32Array.of(1000, 1002, 999));
  expect(result.severity).toBe('medium');
  expect(result.confidence).toBeCloseTo(0.737, 2);
  expect(() => verdict(Float32Array.of(1, 2))).toThrow('logits');
  expect(() => verdict(Float32Array.of(1, NaN, 3))).toThrow('logits');
});

const fixture = {
  ...manifests.moderation, size: 3, files: [{
    name: 'fixture', url: 'https://example.invalid/fixture', size: 3,
    sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  }],
};
const valid = async () => new TextEncoder().encode('xabcx').subarray(1, 4);

test('local reads check length and SHA-256 before preparing a session, without network retry', async () => {
  const counts: number[][] = [];
  const read = modelReader(fixture, { load: valid, progress: (...values) => counts.push(values) });
  expect(await read('fixture')).toEqual(Uint8Array.of(97, 98, 99));
  expect(counts).toEqual([[3, 3]]);
  const short = modelReader(fixture, { load: async () => new Uint8Array(1) });
  await expect(short('fixture')).rejects.toThrow('size');
  const wrong = modelReader(fixture, { load: async () => new Uint8Array(3) });
  await expect(wrong('fixture')).rejects.toThrow('Integrity');
  await expect(read('unknown')).rejects.toThrow('Unknown');
  const aborted = modelReader(fixture, { load: valid, signal: AbortSignal.abort(new Error('Stop')) });
  await expect(aborted('fixture')).rejects.toThrow('Stop');
});

test('closing prevents overlapping work, discards late output and releases sessions once', async () => {
  let released = 0;
  const runtime = {
    Tensor: class { data = 0; dims = []; },
    InferenceSession: { async create() {
      return { async run() { return {}; }, async release() { released++; } };
    } },
  };
  const model = sessions(runtime, fixture, { load: valid });
  await model.open('fixture');
  const pending = Promise.withResolvers<string>();
  const result = model.run(() => pending.promise);
  await expect(model.run(async () => 'overlap')).rejects.toThrow('busy');
  const closed = model.close();
  pending.resolve('late');
  await expect(result).rejects.toThrow('closed');
  await closed;
  await model.close();
  expect(released).toBe(1);
});
