// Exercise the production build without a network service or a desktop account.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 360, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  async function serveAsset(route) {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://localhost' || !/^\/(?:index.html|assets\/[\w.-]+)$/.test(url.pathname)) {
      return route.abort();
    }
    const body = await readFile(new URL('../ui/dist' + url.pathname, import.meta.url));
    const type = url.pathname.endsWith('js') ? 'text/javascript' : url.pathname.endsWith('css') ? 'text/css' : 'text/html';
    await route.fulfill({ body, contentType: type });
  }
  await page.route('**/*', serveAsset);
  page.setDefaultTimeout(5000);
  await page.goto('http://localhost/index.html');
  const rose = page.locator('[data-gift="rose"] canvas');
  await rose.waitFor();
  assert.equal(await page.locator('[data-stage]').count(), 1);
  const canvas = await rose.elementHandle();
  if (await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2')))) {
    await page.locator('[data-gift="rose"] canvas[data-rendered="true"]').waitFor();
  } else {
    await page.locator('[data-gift="rose"] .token span').waitFor();
  }
  await page.fill('#message', '<b>{name}</b> {gift}');
  assert(await canvas.evaluate(node => node.isConnected), 'typing must not create a new WebGL context');
  await page.selectOption('#motion', 'none');
  await page.click('#preview');
  assert.equal(await page.locator('#display').evaluate(node => node.getAnimations({ subtree: true }).length), 0);
  assert(await page.locator('.stage-gift.still').isVisible());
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

  const activeCanvas = await page.locator('[data-gift="rose"] canvas').elementHandle();
  const rendered = (await activeCanvas.getAttribute('data-rendered')) === 'true';
  for (const kind of ['follow', 'chat', 'gift', 'winner']) {
    await page.selectOption('#trigger', kind);
    assert(await activeCanvas.evaluate(node => node.isConnected), 'trigger changes must reuse the canvas');
  }
  if (rendered) await page.locator('[data-gift="coin"] canvas[data-rendered="true"]').waitFor();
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
  assert.equal(await winner.locator('canvas').count(), 0);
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
  await page.locator('[data-gift="coin"] canvas').waitFor();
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

  // The local editor keeps an independent saved document per target.
  await page.click('#new');
  assert.equal(await page.inputValue('#document'), 'alert-1');
  assert(await page.isDisabled('#projects'));
  await page.fill('#document', 'main');
  await page.click('#save');
  await page.locator('output', { hasText: 'already exists' }).waitFor();
  await page.fill('#document', 'concert');
  await page.fill('#message', 'Encore {name}');
  await page.click('#save');
  await page.locator('output', { hasText: 'Saved · concert' }).waitFor();
  await page.reload();
  await page.locator('#projects option[value="main"]').waitFor({ state: 'attached' });
  assert.equal(await page.inputValue('#document'), 'concert');
  await page.selectOption('#trigger', 'winner');
  await winner.getByText('Encore Luna').waitFor();
  assert.equal(await art.isVisible(), false);
  await page.selectOption('#projects', 'main');
  await winner.getByText('Luna wins · 42', { exact: true }).waitFor();
  await art.waitFor();
  await page.fill('#message', 'Unsaved');
  assert(await page.isDisabled('#projects'));
  await page.click('#revert');
  assert.equal(await page.inputValue('#message'), '{name} wins · {score}');
  await page.selectOption('#projects', 'concert');
  await page.fill('#document', 'x'.repeat(64));
  await page.click('#save');
  await page.locator('output', { hasText: 'Saved' }).waitFor();
  for (const width of [320, 360, 768, 800, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width);
    assert(await page.evaluate(() => {
      const preview = document.querySelector('section').getBoundingClientRect();
      const action = document.querySelector('#preview').getBoundingClientRect();
      return action.left >= preview.right || action.top >= preview.bottom;
    }));
  }
  await page.setViewportSize({ width: 360, height: 720 });
  await page.evaluate(() => localStorage.clear());
  await page.fill('#message', 'Draft during another save');
  await page.click('#save');
  await page.locator('output', { hasText: 'another window' }).waitFor();
  assert.equal(await page.inputValue('#message'), 'Draft during another save');

  await page.addInitScript(scene => {
    window.tiktools = {
      host: {}, actions: {}, options: {},
      settings: {
        get: async () => window.stored ?? { scene },
        set: async values => { window.stored = values; },
      },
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
  await page.click('#new');
  await page.fill('#document', 'second');
  await page.selectOption('#accent', 'pink');
  await page.click('#save');
  await page.locator('output', { hasText: 'Saved · second' }).waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(window.stored.projects)[0].document), 'main');
  async function sendGift(target) {
    await page.evaluate(document => window.publish({
      pluginId: 'tiktools.stage-alerts', eventType: 'overlay.alert',
      event: { kind: 'gift', text: 'Only ' + document, document, durationMs: 2000, eventId: 'gift' },
    }), target);
  }
  await sendGift('second');
  await card.getByText('Only second').waitFor();
  assert.equal(await card.getAttribute('data-accent'), 'pink');
  await page.selectOption('#projects', 'main');
  await sendGift('main');
  await sendGift('second');
  await card.getByText('Only main').waitFor();
  assert.equal(await card.getAttribute('data-accent'), 'gold');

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
  assert(await page.isHidden('#project-controls'));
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
  const spanish = await browser.newPage({ locale: 'es-PE', viewport: { width: 320, height: 640 } });
  spanish.on('pageerror', error => errors.push(error.message));
  await spanish.route('**/*', serveAsset);
  await spanish.goto('http://localhost/index.html');
  await spanish.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await spanish.locator('#document').fill('gift');
  await spanish.getByRole('button', { name: 'Guardar proyecto' }).click();
  await spanish.getByText('Guardado · gift').waitFor();
  assert.equal(await spanish.locator('#projects option:checked').textContent(), 'gift');
  assert.equal(await spanish.locator('#trigger option:checked').textContent(), 'Regalo');
  assert(await spanish.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await spanish.close();
  assert.deepEqual(errors, []);
  console.log('Stage editor, safe text, restore and broker routing passed');
} finally {
  await browser.close();
}
