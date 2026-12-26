import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const prebindRevision = 'd0beb442c917ba8580531ebda71a35a377ff5a73';
const upstream = 'https://github.com/RemakeLive/prebind.git';
if (process.env.PREBIND_REV && process.env.PREBIND_REV !== prebindRevision) {
  throw new Error('Prebind CLI and library revisions differ');
}
for (const workspace of ['.', 'providers']) {
  const read = (file: string) => readFileSync(resolve(import.meta.dir, '..', workspace, file), 'utf8');
  const manifest = Bun.TOML.parse(read('Cargo.toml'));
  const dependency = manifest.workspace.dependencies.prebind;
  const expected = workspace === '.' ? ['prebind-lite'] : ['prebind', 'prebind-macros'];
  if (dependency.git !== upstream || dependency.rev !== prebindRevision || manifest.patch) {
    throw new Error('Unexpected Prebind source in ' + workspace);
  }
  const lock = Bun.TOML.parse(read('Cargo.lock'));
  const source = 'git+' + upstream + '?rev=' + prebindRevision + '#' + prebindRevision;
  for (const name of expected) {
    const matches = lock.package.filter((entry: { name: string }) => entry.name === name);
    if (matches.length !== 1 || matches[0].source !== source) throw new Error('Unexpected locked source for ' + name);
  }
}
