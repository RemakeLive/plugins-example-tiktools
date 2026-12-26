// Only bounded raster images are displayable. Never interpret a URL, markup,
// filename or code supplied by an overlay document.
const prefix = 'data:image/png;base64,';
const maxBytes = 8192;
const maxSize = 256;

export function imageBytes(source: string) {
  if (!source.startsWith(prefix) || source.length > prefix.length + 4 * Math.ceil(maxBytes / 3)) return;
  const encoded = source.slice(prefix.length);
  if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4) return;
  const raw = atob(encoded);
  if (raw.length < 45 || raw.length > maxBytes || btoa(raw) !== encoded) return;
  const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a
    || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return;
  for (const offset of [16, 20]) {
    const size = view.getUint32(offset);
    if (!size || size > maxSize) return;
  }
  // No animated frames or bytes following the PNG end marker.
  let pixels = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const type = view.getUint32(offset + 4);
    offset += 12 + length;
    if (type === 0x6163544c) return;
    if (type === 0x49444154 && length) pixels = true;
    if (type === 0x49454e44) return pixels && !length && offset === bytes.length ? bytes : undefined;
  }
}

export function imageSource(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > maxBytes) throw Error('Invalid Stage image size');
  const source = prefix + btoa(String.fromCharCode(...bytes));
  if (!imageBytes(source)) throw Error('Invalid Stage image');
  return source;
}

export async function importImage(file: File) {
  if (file.size > maxBytes || file.type !== 'image/png') throw Error('Select a small PNG');
  const source = imageSource(new Uint8Array(await file.arrayBuffer()));
  const image = new Image();
  image.src = source;
  await image.decode();
  return source;
}
