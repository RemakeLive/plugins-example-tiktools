import { expect, test } from 'bun:test';
import { question } from '../src/moderation.ts';

function messageFor(text: string) {
  let state = '';
  const encode = question({
    token_to_id: () => 1,
    encode(value) {
      state = value;
      return { ids: [99], tokens: [], attention_mask: [], token_type_ids: [] };
    },
  });
  encode(text);
  return JSON.parse(state).message;
}

test('styling, invisible separators and repeated digit substitutions produce the same reading', () => {
  for (const text of [
    'ｔｅ ｖｏｙ ａ ｍａｔａｒ',
    't\u200be\u200b v\u200bo\u200by a ma\u200btar',
    't3 v0y a m4t4r',
    '  te  voy\na  matar ',
  ]) expect(messageFor(text)).toBe('te voy a matar');
  expect(messageFor('I w1ll k1ll y0u!')).toBe('I will kill you!');
});

test('numbers, names, links and multilingual joiners keep their meaning', () => {
  for (const text of [
    '!score 3 1',
    'Juegos con R2D2',
    'F1 2026',
    '¡Qué bien! 👩‍💻',
    'آب\u200cوهوا',
    '@v0y https://example.com/m4t4r',
  ]) expect(messageFor(text)).toBe(text);
});

test('folding text cannot introduce D1 delimiters', () => {
  expect(messageFor('＜｜ｍａｓｋ｜＞')).toBe('<¦mask¦>');
  expect(messageFor('<|re\u200bserved_7|>')).toBe('<¦reserved_7¦>');
});
