import speechPins from '../../providers/crates/tts-engine/models.sha256.json' with {type: 'json'};

export interface ModelFile {
  readonly name: string;
  readonly url: string;
  readonly size: number;
  readonly sha256: string;
}

export interface Manifest {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly model: string;
  readonly webAction: string;
  readonly tutorial: string;
  readonly modelUrl: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly size: number;
  readonly languages: readonly string[];
  readonly files: readonly ModelFile[];
}

type Pins = Record<string, Pick<ModelFile, 'size' | 'sha256'>>;

function manifest(plugin: Pick<Manifest, 'id' | 'version' | 'name' | 'model' | 'languages' | 'license' | 'webAction' | 'tutorial'>,
  repo: string, revision: string, pins: Pins): Manifest {
  const modelUrl = 'https://huggingface.co/' + repo;
  const files = Object.entries(pins).map(([path, pin]) => Object.freeze({
    name: path.slice(path.lastIndexOf('/') + 1),
    url: modelUrl + '/resolve/' + revision + '/' + path,
    ...pin,
  }));
  return Object.freeze({
    ...plugin, modelUrl,
    languages: Object.freeze(plugin.languages),
    licenseUrl: modelUrl + '/blob/' + revision + '/LICENSE',
    size: files.reduce((total, file) => total + file.size, 0),
    files: Object.freeze(files),
  });
}

const speech = manifest({
  id: 'tts', version: '0.4.0', name: 'Local TTS', model: 'Supertonic 3 · F1', license: 'Open RAIL-M',
  webAction: 'web.speak', tutorial: 'webSpeak',
  languages: ['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi',
    'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'],
}, 'Supertone/supertonic-3', '3cadd1ee6394adea1bd021217a0e650ede09a323',
Object.fromEntries(Object.entries(speechPins).filter(([key]) => key.startsWith('onnx/') || key === 'voice_styles/F1.json')));

// Keep these aligned with plugins/moderation/src/model.rs. The parity test checks every file.
const moderation = manifest({
  id: 'moderation', version: '0.3.0', name: 'Neural Moderation', model: 'd1-omni-600M · Q8', license: 'LFM 1.0',
  webAction: 'web.moderate', tutorial: 'webModerate',
  languages: ['en', 'de', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'ar', 'hi', 'ja', 'ru', 'tr', 'vi', 'zh'],
}, 'onnx-community/d1-omni-600M-ONNX', '4ebc1b97bf1477485371c79d1cf8d5e4e8eebfa0', {
  'onnx/model_quantized.onnx': { size: 445782, sha256: 'e7b2d045b2efcdc38b9595aa5f00ec2c08098f997f136837c97ecad129834d74' },
  'onnx/model_quantized.onnx_data': { size: 405883392, sha256: '9b84acb248daac2299df481240f5e6d2cd2f763aa1b8ccf73e7200848fab60da' },
  'tokenizer.json': { size: 4733371, sha256: '1efc3a6609abf6b63b1f47188d139f3b59973a6a434dffe970a7261a51ed2711' },
});

export const manifests = Object.freeze({ speech, moderation });
export const models = Object.freeze({ speech: speech.files, moderation: moderation.files });
