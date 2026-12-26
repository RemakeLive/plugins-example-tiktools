import { kinds, parseSettings, type AlertSettings } from './index.ts';

// Only reviewed display fields are portable. This renderer has no external
// assets. Reject unknown components, hashes and layout changes on restore.
export function portable(input: unknown) {
  const settings = parseSettings(input);
  if (!settings) throw Error('Invalid Stage settings');
  return {
    schema: 'overlay/v1', local_id: settings.document,
    stage: {
      version: 1, width: 640, height: 180,
      scenes: kinds.map(id => {
        const { message, accent, effect, badge, sound, seconds, enabled } = settings[id];
        return { id, layers: [
          { id: 'message', component: 'stage-message-v1', text: message },
          { id: 'style', component: 'stage-style-v1', text: JSON.stringify({ accent, effect, badge, sound, seconds, enabled }) },
        ] };
      }),
    },
  };
}

export function restore(input: unknown, localId: string): AlertSettings {
  const invalid = Error('Wrong Stage document, component or version');
  if (!input || typeof input !== 'object' || !('schema' in input) || input.schema !== 'overlay/v1'
    || !('local_id' in input) || input.local_id !== localId || !('stage' in input)) throw invalid;
  const stage = input.stage;
  if (!stage || typeof stage !== 'object' || !('version' in stage) || stage.version !== 1
    || !('width' in stage) || stage.width !== 640 || !('height' in stage) || stage.height !== 180
    || !('scenes' in stage) || !Array.isArray(stage.scenes) || stage.scenes.length !== kinds.length) throw invalid;
  const rules: Record<string, unknown> = {};
  for (const scene of stage.scenes) {
    if (!kinds.includes(scene?.id) || !Array.isArray(scene.layers) || scene.layers.length !== 2) throw invalid;
    const [message, style] = scene.layers;
    if (message?.id !== 'message' || message.component !== 'stage-message-v1' || message.asset_sha256 !== undefined
      || style?.id !== 'style' || style.component !== 'stage-style-v1' || style.asset_sha256 !== undefined
      || typeof style.text !== 'string' || style.text.length > 512) throw invalid;
    rules[scene.id] = { ...JSON.parse(style.text), message: message.text };
  }
  const result = parseSettings({ ...rules, version: 1, document: localId });
  if (!result) throw invalid;
  return result;
}
