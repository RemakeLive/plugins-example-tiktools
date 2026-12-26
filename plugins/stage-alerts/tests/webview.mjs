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

  await page.addInitScript(() => {
    window.tiktools = {
      host: {}, actions: {}, options: {},
      settings: { get: async () => ({}) },
      events: { subscribe: ([topic], callback) => {
        if (topic === 'plugin.event') window.publish = data => callback(topic, data);
        return () => {};
      } },
    };
  });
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
  assert.deepEqual(errors, []);
  console.log('Stage editor, safe text, restore and broker routing passed');
} finally {
  await browser.close();
}
