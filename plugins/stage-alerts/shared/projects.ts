import { parseSettings, type AlertSettings } from './index.ts';

// The active document stays readable by the native owner adapter and earlier editors.
export type ProjectValues = { scene: string; projects: string };
export const storageLimit = 512 * 1024;

export function projectValues(input: Record<string, unknown>): ProjectValues {
  const { scene = '', projects = '' } = input;
  if (typeof scene !== 'string' || typeof projects !== 'string') throw Error('Invalid project settings');
  return { scene, projects };
}

export function readProjects({ scene, projects }: ProjectValues): Map<string, AlertSettings> {
  const result = new Map<string, AlertSettings>();
  const others: unknown = projects ? JSON.parse(projects) : [];
  if (!Array.isArray(others) || (!scene && others.length)) throw Error('Invalid project list');
  if (scene) {
    for (const input of [JSON.parse(scene), ...others]) {
      const item = parseSettings(input);
      if (!item || result.has(item.document)) throw Error('Invalid or duplicate document');
      result.set(item.document, item);
    }
  }
  return result;
}

export function packProjects(projects: Map<string, AlertSettings>, current: string | undefined, scene: AlertSettings) {
  if (scene.document !== current && projects.has(scene.document)) return 'duplicate';
  const values = {
    scene: JSON.stringify(scene),
    projects: JSON.stringify([...projects.values()].filter(value => value.document !== scene.document)),
  };
  // Allow space for broker framing and the remaining settings in the 1 MiB host request.
  if (new TextEncoder().encode(JSON.stringify(values)).length > storageLimit) return 'full';
  return values;
}
