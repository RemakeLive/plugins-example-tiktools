// For verify-live-processors.yml, after verifying all three input hashes.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';

const { RUNNER_ENVIRONMENT, RUNNER_TEMP, DESKTOP_VERSION, TEXTINTEL, MODERATION } = process.env;
assert(RUNNER_ENVIRONMENT === 'github-hosted' && RUNNER_TEMP && DESKTOP_VERSION && TEXTINTEL && MODERATION);

const profile = mkdtempSync(join(RUNNER_TEMP, 'live-processors-'));
const windows = process.platform === 'win32';
const desktop = windows ? join(RUNNER_TEMP, 'desktop', 'tiktools-desktop.exe') : Bun.which('tiktools-desktop');
assert(desktop, 'The installer did not provide tiktools-desktop');
const cli = resolve('host', 'target', 'debug', windows ? 'tiktools.exe' : 'tiktools');
const env = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  WINDIR: process.env.WINDIR,
  TEMP: RUNNER_TEMP,
  TMP: RUNNER_TEMP,
  HOME: profile,
  USERPROFILE: profile,
  APPDATA: join(profile, 'config'),
  LOCALAPPDATA: join(profile, 'local'),
  DISPLAY: process.env.DISPLAY,
  XAUTHORITY: process.env.XAUTHORITY,
  DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
  LANG: process.env.LANG,
  TIKTOOLS_HOME: profile,
  TIKTOOLS_DATA_DIR: join(profile, 'data'),
  TIKTOOLS_IPC_NAME: `live-processors-${crypto.randomUUID()}`,
  TIKTOOLS_CLOUD_ORIGIN: '',
  WEBVIEW2_USER_DATA_FOLDER: join(profile, 'webview'),
  GIO_USE_VFS: 'local',
  GDK_BACKEND: 'x11',
  LIBGL_ALWAYS_SOFTWARE: '1',
  WEBKIT_DISABLE_DMABUF_RENDERER: '1',
};
const packages = [
  { id: 'textintel', archive: TEXTINTEL },
  { id: 'moderation', archive: MODERATION },
];

function run(...cmd: string[]) {
  const result = Bun.spawnSync({ cmd, env, cwd: profile, timeout: 60_000 });
  assert(result.success, `${cmd[1]} failed (${result.exitCode}): ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

function call(...args: string[]) {
  return JSON.parse(run(cli, '--json', ...args));
}

assert.equal(run(desktop, '--version'), DESKTOP_VERSION);
assert.equal(run(cli, '--version'), `tiktools ${DESKTOP_VERSION}`);
for (const { archive } of packages) {
  run(desktop, '--install-plugin', resolve('packed', archive), '--allow-unsigned');
}

const host = Bun.spawn([desktop], { env, cwd: profile, stdout: 'ignore', stderr: 'inherit' });
try {
  const log = join(profile, 'logs', 'tiktools.log');
  const deadline = Date.now() + 60_000;
  while (!(await Bun.file(log).exists()) || !(await Bun.file(log).text()).includes('WebView frontend-ready')) {
    assert.equal(host.exitCode, null, 'Desktop exited during startup');
    assert(Date.now() < deadline, 'Desktop WebView never became ready');
    await Bun.sleep(250);
  }

  // A successful install alone can hide an incompatible processor at startup.
  for (const { id } of packages) {
    call('plugin', 'enable', id);
    call('plugin', 'start', id);
  }
  const { plugins } = call('plugin', 'list');
  const { processors } = call('processor', 'status');
  for (const { id, archive } of packages) {
    const manifest = await Bun.file(join(profile, 'plugins', id, 'plugin.json')).json();
    assert.equal(manifest.id, id);
    assert(archive.startsWith(`${id}-${manifest.version}-`), `Unexpected version for ${id}`);
    const plugin = plugins.find((item: { descriptor: { id: string } }) => item.descriptor.id === id);
    assert.equal(plugin?.descriptor.source, 'user');
    assert.equal(plugin.descriptor.version, manifest.version);
    assert(plugin.installed && plugin.enabled && plugin.available && plugin.running, `${id} did not start`);
    assert.equal(manifest.processorTypes.length, 2);
    for (const expected of manifest.processorTypes) {
      const row = processors.find((item: { pluginId: string; processorId: string }) =>
        item.pluginId === id && item.processorId === expected.id);
      assert.equal(row?.status, 'ready', `${expected.id} is not ready`);
      assert.deepEqual(row.eventTypes, ['live.chat']);
      console.log(`${DESKTOP_VERSION}: ${archive} registered ${expected.id} for live.chat`);
    }
  }
  call('system', 'shutdown');
  await Promise.race([host.exited, Bun.sleep(15_000)]);
  assert.equal(host.exitCode, 0, 'Desktop did not shut down cleanly');
} finally {
  if (host.exitCode === null) host.kill();
  await host.exited;
}
