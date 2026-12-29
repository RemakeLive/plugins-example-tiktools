import { manifests } from './models.ts';
import { sessions, integers, floats, type Runtime, type LoadOptions } from './runtime.ts';

interface Style {
  data: number[][][];
  dims: number[];
}

interface Config {
  ae: { sample_rate: number; base_chunk_size: number };
  ttl: { chunk_compress_factor: number; latent_dim: number };
}

export interface Speech {
  samples: Float32Array<ArrayBuffer>;
  sampleRate: number;
}

/** An invalid chat message can be skipped without unloading the voice. */
export class SpeechInputError extends Error {}

const ending = /[.!?;:,'"\)\]}…。」』】〉》›»]/u;

// Prefer a complete sentence over a mid-phrase breath. Fall back to the
// nearest word boundary for long comments without sentence punctuation.
function phraseLength(chars: string[], limit: number) {
  if (chars.length <= limit) return chars.length;
  let word = 0;
  for (let i = limit - 1; i >= limit / 2; i--) {
    if (chars[i] === '。' || (/[.!?]/.test(chars[i]) && chars[i + 1] === ' ')) return i + 1;
    if (!word && chars[i] === ' ') word = i;
  }
  return word || limit;
}

// Same tag, punctuation and NFKD conventions as providers/crates/tts-engine/src/engine.rs.
// No native textintel normalization or voice-reference processing runs in the browser.
export function fragments(text: string, language: string, indexer?: readonly number[]) {
  const lang = language.toLowerCase().split(/[-_]/)[0];
  if (!manifests.speech.languages.includes(lang)) throw new SpeechInputError('Unsupported speech language');
  if (text.length > 1024 || Array.from(text).length > 512) throw new SpeechInputError('Speech text exceeds 512 characters');
  // Normalize compatibility characters before removing markup. Treat emoji
  // clusters as separators so "welcome🌹back" stays two distinct words.
  let cleaned = text.replaceAll('´', "'").normalize('NFKC')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\p{Variation_Selector}\p{Cf}\u20e3]/gu, ' ')
    .replace(/[–‐‑—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’\x60]/g, "'")
    .replace(/(["'])\1+/g, '$1')
    .replace(/[_\[\]|\/#→←\\<>]/g, ' ');
  if (lang === 'en') cleaned = cleaned.replaceAll('@', ' at ').replaceAll('e.g.,', 'for example, ').replaceAll('i.e.,', 'that is, ');
  if (indexer) {
    // An unsupported script must not leave only the language tag for synthesis.
    cleaned = Array.from(cleaned.normalize('NFKD'), c => indexer[c.codePointAt(0) ?? 0] >= 0 ? c : ' ').join('').normalize('NFC');
  }
  const chars = Array.from(cleaned.trim().replace(/\s+/g, ' ').replace(/ ([,.!?;:'])/g, '$1'));
  if (chars.length > 1024) throw new SpeechInputError('Speech expansion exceeds the input budget');
  const result: string[] = [];
  const limit = lang === 'ko' || lang === 'ja' ? 120 : 200;
  while (chars.length) {
    const phrase = chars.splice(0, phraseLength(chars, limit)).join('').trim();
    if (!/[\p{L}\p{N}]/u.test(phrase)) continue;
    const punctuation = ending.test(phrase.slice(-1)) ? '' : '.';
    result.push(('<' + lang + '>' + phrase + punctuation + '</' + lang + '>').normalize('NFKD'));
  }
  if (!result.length) throw new SpeechInputError('No speech text');
  return result;
}

// The vocoder can exceed full scale. Attenuate the whole utterance together
// so Web Audio doesn't hard-clip peaks or pump the level between phrases.
export function preventClipping(samples: Float32Array) {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  if (!Number.isFinite(peak) || !peak) throw Error('Invalid speech audio');
  if (peak > 0.98) {
    const gain = 0.98 / peak;
    for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  }
}

function noise(length: number) {
  const values = new Float32Array(length);
  for (let i = 0; i < length; i += 2) {
    const radius = Math.sqrt(-2 * Math.log(1 - Math.random()));
    const angle = 2 * Math.PI * Math.random();
    values[i] = radius * Math.cos(angle);
    values[i + 1] = radius * Math.sin(angle);
  }
  return values;
}

export async function createSpeech(ort: Runtime, options: LoadOptions = {}) {
  const model = sessions(ort, manifests.speech, options);
  const read = async (file: string) => JSON.parse(new TextDecoder().decode(await model.read(file)));
  try {
    const indexer: number[] = await read('unicode_indexer.json');
    const voice: { style_dp: Style; style_ttl: Style } = await read('F1.json');
    const config: Config = await read('tts.json');
    const sampleRate = config.ae.sample_rate;
    const block = config.ae.base_chunk_size * config.ttl.chunk_compress_factor;
    const channels = config.ttl.latent_dim * config.ttl.chunk_compress_factor;
    const style = ({ data, dims }: Style) => new ort.Tensor('float32', Float32Array.from(data.flat(2)), dims);
    const style_dp = style(voice.style_dp);
    const style_ttl = style(voice.style_ttl);
    // Sequential loading keeps the browser from retaining all four source graphs at once.
    const predictor = await model.open('duration_predictor.onnx');
    const encoder = await model.open('text_encoder.onnx');
    const estimator = await model.open('vector_estimator.onnx');
    const vocoder = await model.open('vocoder.onnx');
    const mask = (length: number) => new ort.Tensor('float32', new Float32Array(length).fill(1), [1, 1, length]);
    const scalar = (value: number) => new ort.Tensor('float32', Float32Array.of(value), [1]);
    // Match the Supertonic 3 web reference's eight denoising passes.
    const steps = 8;
    const total_step = scalar(steps);
    async function synthesizeChunk(phrase: string, onStep: () => void | Promise<void>) {
      model.check();
      const ids = Array.from(phrase, character => indexer[character.codePointAt(0) ?? 0]).filter(id => id >= 0);
      if (!ids.length || ids.length > 1024) throw new SpeechInputError('Invalid voice input');
      const text_ids = integers(ort, ids, [1, ids.length]);
      const text_mask = mask(ids.length);
      const { duration } = await predictor.run({ text_ids, style_dp, text_mask });
      const seconds = floats(duration).reduce((sum, next) => sum + next, 0) / 1.05;
      if (!Number.isFinite(seconds) || seconds <= 0) throw Error('Invalid speech duration');
      if (seconds > 30) throw new SpeechInputError('Speech duration exceeds the chunk limit');
      model.check();
      const { text_emb } = await encoder.run({ text_ids, style_ttl, text_mask });
      const samples = Math.floor(seconds * sampleRate);
      const frames = Math.ceil(samples / block);
      const latent_mask = mask(frames);
      let latent = new ort.Tensor('float32', noise(frames * channels), [1, channels, frames]);
      for (let step = 0; step < steps; step++) {
        model.check();
        const output = await estimator.run({
          noisy_latent: latent, text_emb, style_ttl, latent_mask, text_mask,
          current_step: scalar(step), total_step,
        });
        latent = output.denoised_latent;
        model.check();
        await onStep();
      }
      model.check();
      const { wav_tts } = await vocoder.run({ latent });
      const wave = floats(wav_tts).slice(0, samples);
      if (!wave.length) throw Error('Invalid speech audio');
      return wave;
    }
    function synthesize(text: string, language: string): Promise<Speech> {
      return model.run(async () => {
        const chunks = [];
        const pause = Math.ceil(0.3 * sampleRate);
        let length = 0;
        const phrases = fragments(text, language, indexer);
        let completed = 0;
        const onStep = () => options.speechProgress?.(++completed, steps * phrases.length);
        for (const phrase of phrases) {
          const wave = await synthesizeChunk(phrase, onStep);
          if (length) length += pause;
          chunks.push({ wave, offset: length });
          length += wave.length;
        }
        const samples = new Float32Array(length);
        for (const { wave, offset } of chunks) samples.set(wave, offset);
        preventClipping(samples);
        return { samples, sampleRate };
      });
    }
    return { synthesize, close: model.close };
  } catch (error) {
    await model.close();
    throw error;
  }
}
