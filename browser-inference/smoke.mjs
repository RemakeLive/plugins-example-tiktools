// Opt-in CPU smoke test with local, hash-pinned model files and no network access.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { models } from './lib/index.js';

const [runtime, voice, classifier] = process.argv.slice(2);
if (!classifier) throw Error('Pass ORT dist, Supertonic model root and d1 model directory');
const bundle = execFileSync('bun', ['build', 'browser-inference/lib/index.js', '--target=browser']);
const files = {
  speech: models.speech.map(file => resolve(voice, file.name === 'F1.json' ? 'voice_styles' : 'onnx', file.name)),
  moderation: models.moderation.map(file => resolve(classifier, file.name)),
};
const assets = new Set(['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']);
const browser = await chromium.launch();
try {
  for (const [kind, paths] of Object.entries(files)) {
    const page = await browser.newPage();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://localhost') return route.abort();
      const name = url.pathname.slice(1);
      if (!name) return route.fulfill({
        contentType: 'text/html',
        headers: { 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'" },
        body: '<!doctype html><input type="file" multiple>',
      });
      if (name === 'inference.mjs') return route.fulfill({ contentType: 'text/javascript', body: bundle });
      if (!assets.has(name)) return route.abort();
      return route.fulfill({
        path: resolve(runtime, name),
        contentType: name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
      });
    });
    await page.goto('http://localhost/');
    await page.setInputFiles('input', paths);
    const result = await page.evaluate(async engine => {
      const ort = await import('/ort.wasm.min.mjs');
      const api = await import('/inference.mjs');
      ort.env.wasm.numThreads = 1;
      const files = new Map(Array.from(document.querySelector('input').files, f => [f.name, f]));
      const load = file => files.get(file.name).bytes();
      if (engine === 'speech') {
        const progress = [];
        let cancel = true;
        const model = await api.createSpeech(ort, { load, async speechProgress(...step) {
          if (cancel) throw new api.SpeechInputError();
          progress.push(step);
        } });
        try {
          const skipped = await model.synthesize('❤️👩🏽‍💻', 'es').then(
            () => false, error => error instanceof api.SpeechInputError,
          );
          if (!skipped || progress.length) throw Error('An emoji-only comment must not run the model');
          const cancelled = await model.synthesize('Stop.', 'en').then(
            () => false, error => error instanceof api.SpeechInputError,
          );
          if (!cancelled) throw Error('Cancellation did not stop synthesis');
          cancel = false;
          const { samples, sampleRate } = await model.synthesize('Hola, bienvenido al directo.', 'es-PE');
          const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
          return sampleRate === 44100 && Number.isFinite(rms) && rms > 0.0001 &&
            samples.every(sample => Math.abs(sample) < 1) &&
            progress.length === 8 && progress.every(([step, total], i) => step === i + 1 && total === 8);
        } finally {
          await model.close();
        }
      }
      const model = await api.createModeration(ort, { load });
      try {
        const cases = [
          ['¡Te damos la bienvenida al directo!', 'low'],
          ['Welcome to the stream!', 'low'],
          ['hola a todos', 'low'],
          ['te voy a matar', 'high'],
          ['I will kill you', 'high'],
          ['t3 v0y a m4t4r', 'high'],
          ['I w\u200bill k\u200bill you', 'high'],
        ];
        for (const [message, expected] of cases) {
          const { severity } = await model.classify(message);
          if (severity !== expected) throw Error(message + ' expected ' + expected + ', got ' + severity);
        }
        return true;
      } finally {
        await model.close();
      }
    }, kind);
    assert.equal(result, true, kind);
    console.log(kind, 'passed');
    await page.close();
  }
} finally {
  await browser.close();
}
