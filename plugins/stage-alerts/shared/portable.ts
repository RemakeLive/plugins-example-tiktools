import { createHash } from 'node:crypto';
import { encodeStage, decodeStage } from './document.ts';
import { imageBytes, imageSource } from './images.ts';

const digest = (image: Uint8Array) => createHash('sha256').update(image).digest('hex');
type AssetWriter = (hash: string, data: Uint8Array) => void;
type AssetReader = (hash: string) => Uint8Array | undefined;

export function portable(input: unknown, write?: AssetWriter) {
  return encodeStage(input, source => {
    const bytes = imageBytes(source);
    if (!bytes || !write) throw Error('Stage artwork requires a local asset store');
    const hash = digest(bytes);
    write(hash, bytes);
    return hash;
  });
}

export function restore(input: unknown, localId: string, read?: AssetReader) {
  return decodeStage(input, localId, hash => {
    const bytes = read?.(hash);
    if (!bytes || bytes.length > 8192 || digest(bytes) !== hash) throw Error('Missing or modified Stage artwork');
    return imageSource(bytes);
  });
}
