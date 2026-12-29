# RemakeLive Studio browser inference

Use the same ONNX model files as the desktop plugins in a web worker. This package contains ESM and types. The host supplies ONNX Runtime Web, selected model files, UI and playback.

| Provider | Model files | Browser behavior |
| --- | --- | --- |
| [Local TTS](https://huggingface.co/Supertone/supertonic-3) | 398,653,248 bytes · [Open RAIL-M](https://huggingface.co/Supertone/supertonic-3/blob/3cadd1ee6394adea1bd021217a0e650ede09a323/LICENSE) | Supertonic 3, F1 voice, 44.1 kHz mono PCM. At most 512 characters per call. |
| [Neural Moderation](https://huggingface.co/onnx-community/d1-omni-600M-ONNX) | 411,062,545 bytes · [LFM 1.0](https://huggingface.co/onnx-community/d1-omni-600M-ONNX/blob/4ebc1b97bf1477485371c79d1cf8d5e4e8eebfa0/LICENSE) | d1-omni-600M Q8, up to 220 characters within the 512-token input budget. Returns low, medium or high severity and a confidence score. |

Review each model's terms before use. The browser adapters omit desktop voice cloning and native textintel preprocessing, so verbalization and predictions can differ. A verdict is evidence for the host. This package never mutes viewers or calls a streaming platform.

## Enable from a file picker

Import `manifests` from `@tiktools/browser-inference/models` to show sizes, file names, languages and license links before loading the inference code. For local reuse, select the desktop TTS model directory or the moderation model directory. The host passes selected File objects to its worker and indexes them by basename. Check each name and size before reading a large file.

```ts
import * as ort from 'onnxruntime-web/wasm';
import { createSpeech, type ModelFile } from '@tiktools/browser-inference';

ort.env.wasm.numThreads = 1;
async function preview(selected: File[], signal: AbortSignal) {
  const files = new Map(selected.map(file => [file.name, file]));
  const load = async ({ name, size }: ModelFile) => {
    const file = files.get(name);
    if (!file || file.size !== size) throw Error('Check ' + name);
    return new Uint8Array(await file.arrayBuffer());
  };
  const speech = await createSpeech(ort, { load, signal });
  try {
    return await speech.synthesize('Gracias por seguirme.', 'es');
  } finally {
    await speech.close();
  }
}
```

Supertonic runs eight denoising steps per phrase. Set `speechProgress(completed, total)` on the speech loader to follow synthesis across all phrases. Audio decoding and playback follow the last step. Pass the message language, which can differ from the interface language. Catch `SpeechInputError` to skip empty, emoji-only, unsupported or over-budget input while retaining the loaded voice.

For moderation use `createModeration(ort, options)` and `await model.classify(text)`. A message that exceeds the character or token budget rejects with `ModerationInputError`. Keep the existing moderation rule for that message. The session remains available. A supplied loader never falls back to network access. Omitting `load` opts into downloading pinned files from Hugging Face without credentials. Both paths verify length and SHA-256 before use. Optional `progress(loadedBytes, totalBytes)` reports bytes read. Only display readiness when the factory resolves.

Use a secure context and serve the runtime's matching WASM and JavaScript modules from your own origin. The worker needs WebAssembly compilation. Use one inference at a time, bound the queue, report errors and close sessions on logout. CPU inference can take seconds per comment. Abort stops pending fetches and discards stale results between model calls. Terminate the worker to interrupt an active WASM call.

## Verify and package

Run from the plugin repository root with its pinned Bun version.

```sh
bun install --frozen-lockfile
bun run build:inference
bun test browser-inference/tests
(cd browser-inference && bun pm pack --filename ../tiktools-browser-inference-0.1.1.tgz)
```

For the optional offline Chromium test, install Playwright Chromium and use the host's ONNX Runtime Web distribution (tested with 1.31.1). The test loads local fixtures through the file input, checks that the PCM contains audio and checks greetings and threats in English and Spanish, including the web test messages. Browser requests outside the local fixture are blocked.

```sh
node browser-inference/smoke.mjs \
  /path/to/node_modules/onnxruntime-web/dist \
  /path/to/plugin-data/tts/models \
  /path/to/plugin-data/moderation/models/d1-omni-600m
```
