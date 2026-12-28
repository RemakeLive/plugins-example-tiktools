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

// Same tag, punctuation and NFKD conventions as providers/crates/tts-engine/src/engine.rs.
// No native textintel normalization or voice-reference processing runs in the browser.
export function fragments(text: string, language: string) {
  const lang = language.toLowerCase().split(/[-_]/)[0];
  if (!manifests.speech.languages.includes(lang)) throw Error('Unsupported speech language');
  if (text.length > 1024 || Array.from(text).length > 512) throw Error('Speech text exceeds 512 characters');
  let cleaned = text
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\\<>]/gu, '')
    .replace(/[–‑—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’´\x60]/g, "'")
    .replace(/[_\[\]|\/#→←]/g, ' ');
  if (lang === 'en') cleaned = cleaned.replaceAll('@', ' at ').replaceAll('e.g.,', 'for example, ').replaceAll('i.e.,', 'that is, ');
  const chars = Array.from(cleaned.trim().replace(/\s+/g, ' ').replace(/ ([,.!?;:'])/g, '$1'));
  if (!chars.length) throw Error('No speech text');
  const result: string[] = [];
  const end = /[.!?;:,'"\)\]}…。」』】〉》›»]/u;
  while (chars.length) {
    let count = 200;
    if (chars.length > count) {
      for (let i = count - 1; i >= 100; i--) {
        if (chars[i] === ' ' || end.test(chars[i])) {
          count = i + 1;
          break;
        }
      }
    }
    const phrase = chars.splice(0, count).join('').trim();
    const punctuation = end.test(phrase.slice(-1)) ? '' : '.';
    result.push(('<' + lang + '>' + phrase + punctuation + '</' + lang + '>').normalize('NFKD'));
  }
  return result;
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
    const steps = 3;
    async function synthesizeChunk(phrase: string) {
      model.check();
      const ids = Array.from(phrase, character => indexer[character.codePointAt(0) ?? 0]).filter(id => id >= 0);
      if (!ids.length || ids.length > 1024) throw Error('Invalid voice input');
      const text_ids = integers(ort, ids, [1, ids.length]);
      const text_mask = mask(ids.length);
      const { duration } = await predictor.run({ text_ids, style_dp, text_mask });
      const seconds = floats(duration).reduce((sum, next) => sum + next, 0) / 1.05;
      if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 30) throw Error('Invalid speech duration');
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
          current_step: scalar(step), total_step: scalar(steps),
        });
        latent = output.denoised_latent;
      }
      model.check();
      const { wav_tts } = await vocoder.run({ latent });
      const wave = floats(wav_tts).slice(0, samples);
      if (!wave.length || !wave.every(Number.isFinite)) throw Error('Invalid speech audio');
      return wave;
    }
    function synthesize(text: string, language: string): Promise<Speech> {
      return model.run(async () => {
        const chunks = [];
        const pause = Math.ceil(0.3 * sampleRate);
        let length = 0;
        for (const phrase of fragments(text, language)) {
          const wave = await synthesizeChunk(phrase);
          if (length) length += pause;
          chunks.push({ wave, offset: length });
          length += wave.length;
        }
        const samples = new Float32Array(length);
        for (const { wave, offset } of chunks) samples.set(wave, offset);
        return { samples, sampleRate };
      });
    }
    return { synthesize, close: model.close };
  } catch (error) {
    await model.close();
    throw error;
  }
}
