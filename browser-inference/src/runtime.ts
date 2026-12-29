import type { Manifest, ModelFile } from './models.ts';

/** The application supplies its own self-hosted ONNX Runtime Web build. */
export interface Tensor {
  readonly data: unknown;
  readonly dims: readonly number[];
}

export interface Session {
  run(input: Record<string, Tensor>): Promise<Record<string, Tensor>>;
  release(): Promise<void>;
}

export interface Runtime {
  readonly Tensor: {
    new (type: 'float32', data: Float32Array, dims: number[]): Tensor;
    new (type: 'int64', data: BigInt64Array, dims: number[]): Tensor;
  };
  readonly InferenceSession: {
    create(bytes: Uint8Array, options: {
      executionProviders: ['wasm'];
      externalData?: Array<{ path: string; data: Uint8Array }>;
    }): Promise<Session>;
  };
}

export interface LoadOptions {
  signal?: AbortSignal;
  progress?: (loadedBytes: number, totalBytes: number) => void;
  /** Completed denoising steps across all phrases in the current utterance. */
  speechProgress?: (completed: number, total: number) => void | Promise<void>;
  /** Optional trusted local file reader. A rejected read never triggers a network retry. */
  load?: (file: ModelFile, signal?: AbortSignal) => Promise<Uint8Array>;
}

async function download(file: ModelFile, signal: AbortSignal | undefined, progress: (bytes: number) => void) {
  const response = await fetch(file.url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
  if (!response.ok || !response.body) throw Error('Cannot download ' + file.name);
  const reader = response.body.getReader();
  const bytes = new Uint8Array(file.size);
  let offset = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (offset + chunk.value.length > file.size) throw Error('Oversized file ' + file.name);
      bytes.set(chunk.value, offset);
      offset += chunk.value.length;
      progress(offset);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return bytes.subarray(0, offset);
}

export function modelReader(manifest: Manifest, options: LoadOptions) {
  let loaded = 0;
  const { progress, signal } = options;
  return async (name: string) => {
    signal?.throwIfAborted();
    const file = manifest.files.find(f => f.name === name);
    if (!file) throw Error('Unknown model file ' + name);
    const bytes = options.load
      ? await options.load(file, signal)
      : await download(file, signal, count => progress?.(loaded + count, manifest.size));
    signal?.throwIfAborted();
    if (bytes.byteLength !== file.size || !(bytes.buffer instanceof ArrayBuffer)) {
      throw Error('Unexpected size or storage for ' + file.name);
    }
    const view = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', view));
    if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== file.sha256) {
      throw Error('Integrity check failed for ' + file.name);
    }
    signal?.throwIfAborted();
    loaded += bytes.length;
    progress?.(loaded, manifest.size);
    return view;
  };
}

export function integers(ort: Runtime, values: number[], dims: number[]) {
  return new ort.Tensor('int64', BigInt64Array.from(values, BigInt), dims);
}

export function floats(tensor: Tensor) {
  if (!(tensor?.data instanceof Float32Array)) throw Error('Expected float32 model output');
  return tensor.data;
}

/** Own each session as soon as it opens, including partial setup and cancellation. */
export function sessions(ort: Runtime, manifest: Manifest, options: LoadOptions) {
  const read = modelReader(manifest, options);
  const instances: Session[] = [];
  let closed = false;
  let active: Promise<unknown> | undefined;
  function check() {
    if (closed) throw Error('Model closed');
    options.signal?.throwIfAborted();
  }
  async function open(name: string, external?: string) {
    const bytes = await read(name);
    const data = external ? await read(external) : undefined;
    check();
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
      ...(external && data ? { externalData: [{ path: external, data }] } : {}),
    });
    instances.push(session);
    check();
    return session;
  }
  async function run<T>(op: () => Promise<T>): Promise<T> {
    check();
    if (active) throw Error('Model busy');
    const request = op();
    active = request;
    try {
      const result = await request;
      check();
      return result;
    } finally {
      active = undefined;
    }
  }
  async function close() {
    closed = true;
    await active?.catch(() => {});
    await Promise.all(instances.splice(0).map(session => session.release()));
  }
  return { read, open, run, check, close };
}
