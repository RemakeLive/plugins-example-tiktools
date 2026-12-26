// Exercise the production build without a network service or a desktop account.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://localhost' || !/^\/(?:index.html|assets\/[\w.-]+)$/.test(url.pathname)) {
      return route.abort();
    }
    const body = await readFile(new URL('../ui/dist' + url.pathname, import.meta.url));
    const type = url.pathname.endsWith('js') ? 'text/javascript' : url.pathname.endsWith('css') ? 'text/css' : 'text/html';
    await route.fulfill({ body, contentType: type });
  });
  page.setDefaultTimeout(5000);
  await page.goto('http://localhost/index.html');
  await page.fill('#message', '<b>{name}</b> {gift}');
  await page.selectOption('#motion', 'fade');
  await page.click('#save');
  await page.locator('output', { hasText: 'Saved' }).waitFor();
  await page.reload();
  await page.click('#preview');
  const card = page.locator('article[data-stage="gift"]');
  await card.waitFor();
  assert.equal(await card.locator('strong').textContent(), '<b>Luna</b> Rose');
  assert.equal(await card.locator('b').count(), 0);
  assert.equal(await page.inputValue('#motion'), 'fade');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await page.selectOption('#trigger', 'winner');
  const winner = page.locator('article[data-stage="winner"]');
  await winner.getByText('Luna · 42', { exact: true }).waitFor();
  const bytes = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ff7897';
    context.fillRect(0, 0, 24, 24);
    return canvas.toDataURL().split(',')[1];
  });
  await page.setInputFiles('#image', { name: 'badge.png', mimeType: 'image/png', buffer: Buffer.from(bytes, 'base64') });
  const art = winner.locator('img');
  await art.waitFor();
  await page.selectOption('#position', 'right');
  await page.selectOption('#image-size', '64');
  await page.check('#sound');
  await page.selectOption('#volume', '25');
  await page.fill('#message', '{name} wins · {score}');
  await page.click('#save');
  await page.locator('output', { hasText: 'Saved' }).waitFor();
  const downloading = page.waitForEvent('download');
  await page.click('summary');
  await page.click('#export');
  const download = await downloading;
  const exported = await readFile(await download.path());
  assert.equal(JSON.parse(exported).winner.volume, 25);
  await page.click('#remove');
  await art.waitFor({ state: 'hidden' });
  const file = { name: 'main.json', mimeType: 'application/json', buffer: exported };
  await page.setInputFiles('#import', { ...file, buffer: Buffer.from(JSON.stringify({
    ...JSON.parse(exported), document: 'wrong',
  })) });
  await page.locator('output', { hasText: 'Cannot open' }).waitFor();
  assert.equal(await art.isVisible(), false);
  await page.setInputFiles('#import', file);
  await page.locator('output', { hasText: 'Draft opened' }).waitFor();
  await art.waitFor();
  assert.equal(await art.getAttribute('width'), '64');
  assert.equal(await winner.getAttribute('data-position'), 'right');
  assert.equal(await art.evaluate(node => node.naturalWidth), 24);
  await page.click('#preview');
  await winner.getByText('Luna wins · 42', { exact: true }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await page.addInitScript(scene => {
    window.tiktools = {
      host: {}, actions: {}, options: {},
      settings: { get: async () => ({ scene }), set: async () => {} },
      events: { subscribe: ([topic], callback) => {
        if (topic === 'plugin.event') window.publish = data => callback(topic, data);
        return () => {};
      } },
    };
  }, exported.toString());
  await page.reload();
  await card.waitFor();
  await page.evaluate(() => {
    const emit = document => window.publish({
      pluginId: 'tiktools.stage-alerts', eventType: 'overlay.alert',
      event: { kind: 'follow', text: document, document, durationMs: 2000, eventId: 'demo' },
    });
    emit('other');
    if (document.querySelector('strong').textContent === 'other') throw Error('Misdirected alert');
    emit('main');
  });
  await page.locator('article[data-stage="follow"]', { hasText: 'main' }).waitFor();
  await page.evaluate(() => window.publish({
    pluginId: 'tiktools.stage-alerts', eventType: 'overlay.alert',
    event: { kind: 'winner', text: 'Kai · 10', document: 'main', durationMs: 2000, eventId: 'final' },
  }));
  await winner.getByText('Kai · 10', { exact: true }).waitFor();
  assert.equal(await art.getAttribute('width'), '64');
  assert.equal(await winner.getAttribute('data-position'), 'right');
  await page.addInitScript(scene => {
    window.displays = [];
    const channel = new MessageChannel();
    window.tiktoolsPort = channel.port1;
    channel.port2.onmessage = ({ data }) => {
      const { id, name, value } = data;
      if (name === 'preview') window.displays.push(value);
      if (name === 'exportDocument') window.exportedScene = value;
      channel.port2.postMessage({ id, ok: true, value: name === 'load' ? scene : null });
    };
  }, JSON.parse(exported.toString()));
  await page.reload();
  await page.selectOption('#trigger', 'winner');
  await page.uncheck('#enabled');
  assert.equal(await page.evaluate(() => window.displays.length), 0);
  await page.click('#preview');
  await page.waitForFunction(() => window.displays.length === 1);
  const [display] = await page.evaluate(() => window.displays);
  assert.equal(display.text, 'Luna wins · 42');
  assert.equal(display.volume, 25);
  assert.equal(display.sound, true);
  assert.equal('image' in display, false);
  await page.click('#save');
  await page.locator('output', { hasText: 'Saved' }).waitFor();
  await page.waitForFunction(() => window.displays.length === 2);
  await page.click('summary');
  await page.click('#export');
  await page.waitForFunction(() => window.exportedScene);
  assert.equal(await page.evaluate(() => window.exportedScene.winner.enabled), false);
  assert.deepEqual(errors, []);
  console.log('Stage editor, safe text, restore and broker routing passed');
} finally {
  await browser.close();
}
