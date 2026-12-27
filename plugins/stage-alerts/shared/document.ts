import { kinds, parseSettings, type AlertSettings } from './index.ts';

type Layer = { id: string; component: string; text?: string; asset_sha256?: string };
// The native owner keeps local assets and the account. Cloud receives only
// compact reviewed presentation fields and content-addressed references.
export function encodeStage(input: unknown, store?: (image: string) => string) {
  const settings = parseSettings(input);
  if (!settings) throw Error('Invalid Stage settings');
  return {
    schema: 'overlay/v1' as const, local_id: settings.document,
    stage: {
      version: 1, width: 640, height: 180,
      scenes: kinds.map(id => {
        const { message, image, ...style } = settings[id];
        const layers: Layer[] = [
          { id: 'message', component: 'stage-message-v1', text: message },
          { id: 'style', component: 'stage-style-v2', text: JSON.stringify(style) },
        ];
        if (image) {
          if (!store) throw Error('Stage artwork requires a local asset store');
          layers.push({ id: 'artwork', component: 'stage-image-v1', asset_sha256: store(image) });
        }
        return { id, layers };
      }),
    },
  };
}

export function decodeStage(input: unknown, localId: string, load?: (hash: string) => string): AlertSettings {
  const invalid = Error('Wrong Stage document, component or version');
  if (!input || typeof input !== 'object' || !('schema' in input) || input.schema !== 'overlay/v1'
    || !('local_id' in input) || input.local_id !== localId || !('stage' in input)) throw invalid;
  const stage = input.stage;
  if (!stage || typeof stage !== 'object' || !('version' in stage) || stage.version !== 1
    || !('width' in stage) || stage.width !== 640 || !('height' in stage) || stage.height !== 180
    || !('scenes' in stage) || !Array.isArray(stage.scenes)) throw invalid;
  const legacy = stage.scenes.length === 3;
  if (!legacy && stage.scenes.length !== kinds.length) throw invalid;
  const rules: Record<string, unknown> = {};
  for (const scene of stage.scenes) {
    if (!kinds.includes(scene?.id) || Object.hasOwn(rules, scene.id) || !Array.isArray(scene.layers)
      || (scene.layers.length !== 2 && (legacy || scene.layers.length !== 3))) throw invalid;
    const [message, style, artwork] = scene.layers;
    if (message?.id !== 'message' || message.component !== 'stage-message-v1' || message.asset_sha256 !== undefined
      || style?.id !== 'style' || style.component !== (legacy ? 'stage-style-v1' : 'stage-style-v2')
      || style.asset_sha256 !== undefined || typeof style.text !== 'string' || style.text.length > 512) throw invalid;
    const fields = JSON.parse(style.text);
    if (!fields || typeof fields !== 'object' || Array.isArray(fields) || 'image' in fields || 'message' in fields) throw invalid;
    let image = '';
    if (scene.layers.length === 3) {
      const hash = artwork?.asset_sha256;
      if (artwork?.id !== 'artwork' || artwork.component !== 'stage-image-v1' || artwork.text !== undefined
        || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) throw invalid;
      if (!load) throw Error('Stage artwork requires a local asset store');
      image = load(hash);
    }
    rules[scene.id] = { ...fields, message: message.text, image };
  }
  const result = parseSettings({ ...rules, version: legacy ? 1 : 2, document: localId });
  if (!result) throw invalid;
  return result;
}
