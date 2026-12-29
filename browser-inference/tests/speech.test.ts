import { expect, test } from 'bun:test';
import { SpeechInputError } from '../src/index.ts';
import { fragments, preventClipping } from '../src/speech.ts';

test('emoji and formatting characters separate words without turning into utterances', () => {
  expect(fragments('Welcome🌹back! 👩🏽‍💻', 'en-US')).toEqual(['<en>Welcome back!</en>']);
  expect(fragments('Hola ＜/en＞', 'es')).toEqual(['<es>Hola en.</es>']);
  for (const message of ['❤️👩🏽‍💻', '...!!', '🇵🇪', '\u200d\ufe0f']) {
    expect(() => fragments(message, 'es')).toThrow(SpeechInputError);
  }
});

test('unpronounceable input can be skipped before passing language tags to the voice model', () => {
  const ascii = Array.from({ length: 128 }, (_, i) => i);
  expect(() => fragments('雪', 'en', ascii)).toThrow(SpeechInputError);
  expect(fragments('hi雪there', 'en', ascii)).toEqual(['<en>hi there.</en>']);
  expect(() => fragments('Hello', 'unsupported')).toThrow(SpeechInputError);
  expect(() => fragments('x'.repeat(513), 'es')).toThrow(SpeechInputError);
});

test('long comments favor sentence boundaries and shorter Japanese phrases', () => {
  const first = 'Gracias '.repeat(14) + 'a todos!';
  const rest = 'Bienvenidos '.repeat(10).trim();
  expect(fragments(first + ' ' + rest, 'es')).toEqual(['<es>' + first + '</es>', '<es>' + rest + '.</es>']);
  expect(fragments('あ'.repeat(121), 'ja')).toHaveLength(2);
});

test('one gain adjustment preserves relative volume across the whole utterance', () => {
  const loud = Float32Array.of(-1.2, -0.6, 0, 0.3);
  preventClipping(loud);
  expect(loud[0]).toBeCloseTo(-0.98);
  expect(loud[1]).toBeCloseTo(-0.49);
  expect(loud[2]).toBe(0);
  expect(loud[3]).toBeCloseTo(0.245);
  const quiet = Float32Array.of(-0.05, 0.2);
  const original = quiet.slice();
  preventClipping(quiet);
  expect(quiet).toEqual(original);
  for (const sample of [NaN, Infinity, 0]) {
    expect(() => preventClipping(Float32Array.of(sample))).toThrow('Invalid speech audio');
  }
});
