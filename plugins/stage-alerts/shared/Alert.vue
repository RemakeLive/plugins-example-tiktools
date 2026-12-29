<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { onFrame, useLayer } from '@remakelive/stage-engine/component'

const props = defineProps({
  text: { type: String, default: '' }, kind: String, event: String,
  object: String, mesh: String, accent: String, tracked: Boolean, still: Boolean,
  badge: { type: Boolean, default: true }, image: String, size: Number, position: String,
})
const canvas = ref()
const ready = ref(false)
const object = computed(() => props.object || '__OBJECT__')
const layer = useLayer()
let draw, gl, time = 0, generation = 0
let program, vertices, indices
function release() {
  ++generation
  draw = undefined
  ready.value = false
  if (!gl) return
  gl.useProgram(null)
  if (vertices) gl.deleteBuffer(vertices)
  if (indices) gl.deleteBuffer(indices)
  if (program) gl.deleteProgram(program)
  program = vertices = indices = gl = undefined
}
onFrame(ms => {
  time = layer.reducedMotion || props.still ? 0 : ms
  draw?.(time)
})
onBeforeUnmount(release)

function shader(type, source) {
  const s = gl.createShader(type)
  gl.shaderSource(s, source)
  gl.compileShader(s)
  gl.attachShader(program, s)
  gl.deleteShader(s)
}

// A trigger change can overtake a pending mesh decode. Only the latest may draw.
function refresh() {
  release()
  if (props.image || typeof DecompressionStream === 'undefined') return
  const current = generation
  load(current).catch(() => { if (current === generation) release() })
}
onMounted(refresh)
watch(() => props.mesh, refresh)

async function load(current) {
  const compressed = Uint8Array.from(atob(props.mesh || mesh()), c => c.charCodeAt(0))
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
  const bytes = await new Response(stream).arrayBuffer()
  if (current !== generation) return
  const start = 2 + new DataView(bytes).getUint16(0, true) * 10
  gl = canvas.value?.getContext('webgl2', { antialias: true, alpha: true })
  if (!gl) return

  program = gl.createProgram()
  shader(gl.VERTEX_SHADER, `#version 300 es
    layout(location=0) in vec3 pos;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec4 tint;
    uniform vec3 spin;
    out vec3 color;
    out vec3 n;
    mat2 rotate(float a){ return mat2(cos(a),sin(a),-sin(a),cos(a)); }
    vec3 pose(vec3 p){
      p.yz = rotate(spin.x)*p.yz;
      p.xz = rotate(spin.y)*p.xz;
      p.xy = rotate(spin.z)*p.xy;
      return p;
    }
    void main(){
      vec3 p = pose(2.*pos-1.);
      gl_Position = vec4(.89*p.xy,-.5*p.z,1.-.09*p.z);
      n = pose(normal);
      color = tint.rgb*(.65+.35*tint.a);
    }`)
  shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    in vec3 n;
    in vec3 color;
    out vec4 pixel;
    void main(){
      vec3 N = normalize(n);
      float key = max(0.,dot(N,normalize(vec3(-.5,.8,1.))));
      float glint = pow(max(0.,dot(N,normalize(vec3(-.3,.4,1.)))),32.);
      float rim = pow(1.-abs(N.z),3.);
      pixel = vec4(color*(.76+.44*key)+.45*glint+vec3(.19,.13,.09)*rim,1.);
    }`)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return release()
  gl.useProgram(program)
  vertices = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(bytes, 2, start - 2), gl.STATIC_DRAW)
  indices = gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(bytes, start), gl.STATIC_DRAW)
  for (const i of [0, 1, 2]) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, i === 2 ? 4 : 3, i === 1 ? gl.BYTE : gl.UNSIGNED_BYTE, true, 10, 3*i)
  }
  gl.enable(gl.DEPTH_TEST)
  const spin = gl.getUniformLocation(program, 'spin')
  draw = ms => {
    const t = ms / 1000
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.uniform3f(spin, object.value === 'coin' ? 1.22 : .1, .58*Math.sin(3*t) - .24, .11*Math.cos(4*t) - .12)
    gl.drawElements(gl.TRIANGLES, (bytes.byteLength-start)/2, gl.UNSIGNED_SHORT, 0)
  }
  draw(time)
  ready.value = true
}

// This mesh travels with the component, including when pasted into a quick template.
function mesh() { return '__MESH__' }
</script>

<template>
  <div class="stage-gift" :data-gift="object" :class="{ tracked, still: still || layer.reducedMotion }">
    <article :data-stage="event" :data-accent="accent" :data-position="position" role="status">
      <img v-if="image" data-stage-art :src="image" alt="" :width="size" :height="size" />
      <div v-else class="token" aria-hidden="true">
        <canvas ref="canvas" @webglcontextlost.prevent="release" @webglcontextrestored="refresh" width="384" height="384" :data-rendered="ready"></canvas>
        <span v-if="!ready">{{ { rose: '🌹', coin: '🏆', heart: '❤️', bubble: '💬' }[object] }}</span>
      </div>
      <div class="copy">
        <small v-if="badge">{{ kind }}</small>
        <strong :class="{ long: text.length > 45 }">{{ text }}</strong>
      </div>
    </article>
  </div>
</template>

<style scoped>
.stage-gift {
  --tone: #ff587b;
  container-type: inline-size;
  width: 100%;
  height: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  color: white;
}
[data-gift=bubble] { --tone: #28f4db; }
[data-gift=coin] { --tone: #ffd153; }
[data-gift=heart] { --tone: #ff83c8; }
[data-accent=mint] { --tone: #56e7ce; }
[data-accent=gold] { --tone: #ffd278; }
[data-accent=pink] { --tone: #ff7897; }
article {
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  font: 700 clamp(15px, 4.5cqi, 36px)/1.14 system-ui;
  padding: 3.75cqi 5.5cqi 3.75cqi 20.5cqi;
  width: 81.25%;
  min-height: 19cqi;
  border: max(1px, .25cqi) solid color-mix(in srgb,var(--tone),white 22%);
  border-radius: 6.25cqi 10.75cqi 10.75cqi 6.25cqi;
  background: radial-gradient(ellipse at top left,color-mix(in srgb,var(--tone) 52%,#25142d),transparent 90%), #221226f7;
  box-shadow: 0 2cqi 6cqi #07031680, inset 0 2px 1px #fff4;
}
.token {
  position: absolute;
  left: -4.75cqi;
  width: 25.25cqi;
  height: 25.25cqi;
  display: grid;
  place-items: center;
  filter: drop-shadow(0 1.5cqi 1.25cqi #18051a66);
}
canvas, span { grid-area: 1/1; width: 100%; text-align: center; font-size: 13cqi; }
article:has(img) { padding-inline: 5.5cqi; gap: 3cqi; }
img { flex: none; object-fit: contain; }
[data-position=right]:has(img) { flex-direction: row-reverse; }
[data-position=top]:has(img) { flex-direction: column; text-align: center; }
.copy { min-width: 0; }
small { display: block; font-size: max(11px, 2.75cqi); letter-spacing: .07em; color: color-mix(in srgb,var(--tone),white 60%); margin-bottom: 1cqi; }
strong { display: block; overflow-wrap: anywhere; }
.long { font-size: max(13px, 3cqi); }
@media (prefers-reduced-motion: no-preference) {
  .stage-gift:not(.tracked):not(.still) article { animation: arrive .55s cubic-bezier(.2,.9,.35,1.3) both; }
  .stage-gift:not(.still) .token { animation: lift 2s ease-in-out infinite alternate; }
}
@keyframes arrive { from { opacity: 0; transform: translateY(42px) scale(.7); } }
@keyframes lift { from { transform: translateY(3%); } to { transform: translateY(-4%); } }
</style>
