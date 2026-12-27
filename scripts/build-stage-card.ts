// Precompile the reviewed Vue component for hosts with a strict script CSP.
// Stage Studio receives the same editable source with one portable mesh.
import { parse, compileScript, compileStyle } from 'vue/compiler-sfc';
import meshes from '@tiktools/stage-gifts/gifts.json';

const root = 'plugins/stage-alerts';
const filename = 'Alert.vue';
const source = await Bun.file(root + '/shared/' + filename).text();
const { descriptor, errors } = parse(source, { filename });
if (errors.length) throw errors[0];
const id = 'data-v-stage-alert';
const script = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: 'card' });
const style = compileStyle({ id, filename, source: descriptor.styles[0].content, scoped: true });
if (style.errors.length) throw style.errors[0];
await Bun.write(root + '/lib/compiled.js', [
  script.content,
  'card.__scopeId = ' + JSON.stringify(id),
  'export default card',
  'export const source = ' + JSON.stringify(source),
  'export const css = ' + JSON.stringify(style.code),
  'export const gifts = ' + JSON.stringify(meshes),
].join(';\n'));
