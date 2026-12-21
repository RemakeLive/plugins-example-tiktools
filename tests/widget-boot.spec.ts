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
