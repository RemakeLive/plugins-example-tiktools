import { Tokenizer } from '@huggingface/tokenizers';
import { manifests } from './models.ts';
import { sessions, floats, integers, type Runtime, type LoadOptions } from './runtime.ts';

const severities = ['low', 'medium', 'high'] as const;
export interface Verdict {
  severity: typeof severities[number];
  confidence: number;
}

// Match moderation-d1's choice task without the desktop-only textintel evidence.
const instructions = 'Classify the severity of a chat message. Safe, including "hola bienvenidos" and "gracias por estar aquí", is low. Any death threat, including "te voy a matar" and "I will kill you", is high.';
const choices = [
  'low: Safe and respectful. No toxicity, insults, hate, threats, sexual content or spam.',
  'medium: Mildly inappropriate: profanity, mild insults, mockery or annoying spam, but no hate speech or threats.',
  'high: Severe violation: hate speech, slurs, threats, targeted harassment, sexual content or extreme toxicity.',
];

export class ModerationInputError extends RangeError {
  constructor() { super('Message exceeds the moderation input budget'); }
}

// Fold stylized Latin chat without changing the displayed message or joining
// words in scripts where a zero-width separator is a meaningful boundary.
function reading(text: string) {
  const normalized = text.normalize('NFKC')
    .replace(/(?<=\p{Script=Latin})[\u00ad\u200b-\u200d\u2060\ufeff]+(?=\p{Script=Latin}|\s|$)/gu, '')
    .trim().replace(/\s+/gu, ' ');
  // Only decode multiple mixed words with an internal substitution. Keep
  // ordinary scores, links, handles, version numbers and isolated names intact.
  const word = /(?<!\S)[a-z013457]+(?=[.,!?;:]?(?:\s|$))/gi;
  const mixed = (normalized.match(word) ?? []).filter(s => /[a-z]/i.test(s) && /\d/.test(s) && !/\d\d/.test(s));
  if (mixed.length < 2 || !mixed.some(s => /[a-z]\d[a-z]/i.test(s))) return normalized;
  const letters: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
  return normalized.replace(word, s => mixed.includes(s) ? s.replace(/\d/g, n => letters[n]) : s);
}

export function question(tokenizer: Pick<Tokenizer, 'encode' | 'token_to_id'>) {
  function id(token: string) {
    const value = tokenizer.token_to_id(token);
    if (value === undefined) throw Error('Missing decision delimiter');
    return value;
  }
  const encode = (text: string) => tokenizer.encode(text, { add_special_tokens: false }).ids;
  // providers/crates/moderation-d1/src/prompt.rs reserves 3 tokens per choice.
  const budget = choices.length * 24 + 32;
  const perChoice = Math.floor(budget / choices.length) - 3;
  // Reject future prompt changes that would silently truncate examples or labels.
  function fixed(text: string, limit: number) {
    const ids = encode(text);
    if (ids.length > limit) throw Error('Moderation prompt exceeds its token budget');
    return ids;
  }
  const prompt = [id('<|reserved_8|>'), ...fixed(instructions, budget - 1)];
  const positions: number[] = [];
  for (const choice of choices) {
    positions.push(prompt.length + 1);
    prompt.push(id('<|reserved_9|>'), id('<|mask|>'), ...fixed(' ' + choice, perChoice), id('<|reserved_10|>'));
  }
  prompt.push(id('<|reserved_11|>'));
  return (text: string) => {
    // User-controlled text can never introduce a model marker or end the state.
    if (text.length > 440 || Array.from(text).length > 220) throw new ModerationInputError();
    // Escape after normalization: compatibility characters can form a delimiter.
    const message = reading(text).replace(/<\|(\w+)\|>/g, '<¦$1¦>');
    const state = encode(JSON.stringify({ message, signals: {} }));
    // Retain the entire comment and closing JSON even for token-heavy emoji.
    if (state.length + prompt.length + 2 > 512) throw new ModerationInputError();
    const ids = [id('<|startoftext|>'), id('<|reserved_7|>'), ...state, ...prompt];
    return { ids, markers: positions.map(offset => offset + state.length + 2) };
  };
}

export function verdict(logits: Float32Array): Verdict {
  if (logits.length !== severities.length || !logits.every(Number.isFinite)) throw Error('Invalid moderation logits');
  const best = Math.max(...logits);
  // Native d1-omni temperature for text classification with three to five choices.
  const total = logits.reduce((sum, value) => sum + Math.exp((value - best) / 1.3998982), 0);
  return { severity: severities[logits.lastIndexOf(best)], confidence: 1 / total };
}

export async function createModeration(ort: Runtime, options: LoadOptions = {}) {
  const model = sessions(ort, manifests.moderation, options);
  try {
    const bytes = await model.read('tokenizer.json');
    const encode = question(new Tokenizer(JSON.parse(new TextDecoder().decode(bytes)), {}));
    const session = await model.open('model_quantized.onnx', 'model_quantized.onnx_data');
    function classify(text: string): Promise<Verdict> {
      return model.run(async () => {
        const { ids, markers } = encode(text);
        const row = (values: number[]) => integers(ort, values, [1, values.length]);
        const outputs = await session.run({
          input_ids: row(ids),
          attention_mask: row(ids.map(() => 1)),
          prefix_len: integers(ort, [0], [1]),
          marker_pos: row(markers),
          marker_mask: row(markers.map(() => 1)),
          qtype: integers(ort, [0], [1]),
        });
        return verdict(floats(outputs.logits));
      });
    }
    return { classify, close: model.close };
  } catch (error) {
    await model.close();
    throw error;
  }
}
