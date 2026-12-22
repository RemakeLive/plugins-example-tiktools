import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';

test('invalid configuration renders an error before opening a socket or importing a template', async ({ page }) => {
  const sockets: string[] = [];
  const errors: Error[] = [];
  const imports: string[] = [];
  page.on('websocket', socket => sockets.push(socket.url()));
  page.on('pageerror', error => errors.push(error));
  await page.route('http://127.0.0.1/widgets/overlay/**', route => {
    const path = new URL(route.request().url()).pathname.slice('/widgets/overlay/'.length);
    if (path === 'documents/sample.json') {
      return route.fulfill({ json: {
        id: 'sample', js: 'sample.js', css: 'sample.css',
        behavior: { type: 'chat-list', limit: 10 },
      } });
    }
    if (path === 'documents/sample.css') return route.fulfill({ contentType: 'text/css', body: '' });
    if (path === 'documents/sample.js') {
      imports.push(path);
      return route.abort();
    }
    return route.fulfill({ path: resolve('dist/widgets/overlay', path || 'index.html') });
  });
  await page.goto('http://127.0.0.1/widgets/overlay/#doc=sample&host=example.invalid');
  await expect(page.getByRole('alert')).toContainText('loopback host');
  expect(new URL(page.url()).hash).toBe('');
  expect(sockets).toEqual([]);
  expect(imports).toEqual([]);
  expect(errors).toEqual([]);
});

test('a publication between manifest and socket requires a source refresh', async ({ page }) => {
  const base = 'http://127.0.0.1/widgets/cloud-overlay/';
  let revision = 'first';
  let imports = 0;
  const js = 'a'.repeat(64);
  const css = 'b'.repeat(64);
  await page.route(base + '**', route => {
    const path = new URL(route.request().url()).pathname.slice('/widgets/cloud-overlay/'.length);
    if (path === 'documents/sample.json') {
      return route.fulfill({
        headers: {
          'X-TikTools-Manifest-Revision': revision,
          'X-TikTools-JS-Revision': js,
          'X-TikTools-CSS-Revision': css,
        },
        json: { id: 'sample', js: 'sample.js', css: 'sample.css', behavior: { type: 'ranking', rankingId: revision } },
      });
    }
    if (path === `documents/${css}/sample.css`) return route.fulfill({ contentType: 'text/css', body: '' });
    if (path === `documents/${js}/sample.js`) {
      imports++;
      if (imports === 1) return route.fulfill({ status: 404 });
      return route.fulfill({
        contentType: 'text/javascript',
        body: "import { h } from 'vue'; export default {render: () => h('p', 'Current ranking')}",
      });
    }
    return route.fulfill({ path: resolve('dist/widgets/cloud-overlay', path || 'index.html') });
  });
  await page.routeWebSocket('ws://127.0.0.1:17452/ws/widgets?doc=sample', socket => {
    socket.onMessage(data => {
      const request = JSON.parse(String(data));
      if (request.type === 'subscribe') {
        socket.send(JSON.stringify({ type: 'subscribed', topics: request.topics, manifestRevision: 'second' }));
      }
    });
  });
  await page.goto(base + '#doc=sample');
  await expect(page.getByRole('alert')).toContainText('Refresh this browser source');
  expect(imports).toBe(0);

  revision = 'second';
  await page.goto('about:blank');
  await page.goto(base + '#doc=sample');
  await expect(page.getByRole('alert')).toContainText('Widget template unavailable');
  // Boot removes the fragment. OBS reopens its configured source URL.
  await page.goto('about:blank');
  await page.goto(base + '#doc=sample');
  await expect(page.getByText('Current ranking')).toBeVisible();
  expect(imports).toBe(2);
});
