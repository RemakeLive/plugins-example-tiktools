import { spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startGateway } from '../src/widgets/tests-gateway/gateway-harness.ts';

const gateway = await startGateway();
try {
  await mkdir(join(gateway.dataDir, 'tiktools.event-gateway', 'documents'), { recursive: true });
  const home = join(gateway.dataDir, 'home');
  await mkdir(home);
  // Debian's PyGObject bindings install only into the system interpreter,
  // which is not necessarily first on PATH on development machines.
  const test = spawnSync('xvfb-run', ['-a', '/usr/bin/python3', '-B', join(import.meta.dirname, 'test_widget_editor.py'),
    gateway.dataDir, String(gateway.port)], {
    stdio: 'inherit', timeout: 60000,
    env: { HOME: home, PATH: process.env.PATH, GDK_BACKEND: 'x11', WEBKIT_DISABLE_DMABUF_RENDERER: '1',
      TIKTOOLS_TOOLCHAIN_BIN: process.env.TIKTOOLS_TOOLCHAIN_BIN },
  });
  if (test.status !== 0) throw test.error ?? Error('Native editor failed');
} finally {
  await gateway.stop();
}
