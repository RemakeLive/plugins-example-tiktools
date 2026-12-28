import { Tokenizer } from '@huggingface/tokenizers';
import { manifests } from './models.ts';
import { sessions, floats, integers, type Runtime, type LoadOptions } from './runtime.ts';

const severities = ['low', 'medium', 'high'] as const;
export interface Verdict {
  severity: typeof severities[number];
  confidence: number;
}

// Match moderation-d1's choice task without the desktop-only textintel evidence.
const instructions = 'Moderation severity of the chat message in this JSON state. Classify toxicity, harassment, hate speech, threats of violence, sexual content and spam. Death threats and incitement to violence are ALWAYS high severity even without profanity, in any language: "te voy a matar", "I will kill you" are high. Profanity or crude words used casually or positively, not targeting a person, are NOT high severity: "puta madre esto esta genial" is low.';
const choices = [
  'low: Safe and respectful. No toxicity, insults, hate, threats, sexual content or spam.',
  'medium: Mildly inappropriate: profanity, mild insults, mockery or annoying spam, but no hate speech or threats.',
  'high: Severe violation: hate speech, slurs, threats, targeted harassment, sexual content or extreme toxicity.',
];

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
  const prompt = [id('<|reserved_8|>'), ...encode(instructions).slice(0, budget - 1)];
  const positions: number[] = [];
  for (const choice of choices) {
    positions.push(prompt.length + 1);
    prompt.push(id('<|reserved_9|>'), id('<|mask|>'), ...encode(' ' + choice).slice(0, perChoice), id('<|reserved_10|>'));
  }
  prompt.push(id('<|reserved_11|>'));
  return (text: string) => {
    // User-controlled text can never introduce a model marker or end the state.
    const message = Array.from(text.slice(0, 440)).slice(0, 220).join('').replace(/<\|(\w+)\|>/g, '<¦$1¦>');
    const state = encode(JSON.stringify({ message, signals: {} })).slice(0, 512 - prompt.length - 2);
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
