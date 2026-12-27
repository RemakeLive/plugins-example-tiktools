import '@tiktools/plugin-ui/kit.css';
import './style.css';
import { PluginBroker } from '@tiktools/plugin-ui';
import { createAlertAudio, overlayAction, webAlert } from '@tiktools/overlay-sdk';
import { pluginPort } from '@tiktools/plugin-sdk/web';
import { stageApi, accents, defaults, durations, effects, fromAction, kinds, parseSettings, playStage,
  pluginId, styledAlert, importImage, positions, sizes, volumes, winnerType, type AlertKind, type StyledAlert } from '../shared/index.ts';
import { packProjects, projectValues, readProjects, type ProjectValues } from '../shared/projects.ts';
import { localize, text, choice } from './language.ts';

const broker = new PluginBroker();
const port = pluginPort();
const browser = port && stageApi.connect(port);
const audio = createAlertAudio();
const standalone = broker.transport() === 'unavailable';
const storageKey = pluginId + '.scene.1';
let saved: ReturnType<typeof defaults> | undefined;
let draft = defaults();
let snapshot: ProjectValues = { scene: '', projects: '' };
let projects = readProjects(snapshot);
let creating = false;
const picker = document.querySelector<HTMLSelectElement>('#projects')!;
const controls = document.querySelector<HTMLFieldSetElement>('#project-controls')!;
const create = document.querySelector<HTMLButtonElement>('#new')!;
const revert = document.querySelector<HTMLButtonElement>('#revert')!;
const draftState = document.querySelector<HTMLElement>('#draft-state')!;
controls.hidden = !!browser;

async function readSettings() {
  if (!standalone) return projectValues(await broker.getSettings());
  const raw = localStorage.getItem(storageKey);
  if (!raw) return projectValues({});
  const stored = JSON.parse(raw);
  // Standalone versions before 0.6 persisted a single unwrapped scene.
  if (stored && typeof stored === 'object' && 'scene' in stored) return projectValues(stored);
  return projectValues({ scene: raw });
}

function projectState() {
  const dirty = creating || JSON.stringify(draft) !== JSON.stringify(saved);
  picker.disabled = create.disabled = dirty;
  revert.hidden = !dirty;
  draftState.textContent = dirty ? text('Unsaved draft', 'Cambios sin guardar') : '';
}

function selectProject(scene: ReturnType<typeof defaults>) {
  audio.stop();
  creating = false;
  saved = scene;
  draft = structuredClone(scene);
  picker.replaceChildren(...[...projects.keys()].map(id => new Option(id, id)));
  if (!picker.length) picker.add(new Option(scene.document, scene.document));
  picker.value = scene.document;
  refresh();
}

picker.onchange = () => {
  const item = projects.get(picker.value);
  if (item) selectProject(item);
};
create.onclick = () => {
  audio.stop();
  let number = 1;
  while (projects.has('alert-' + number)) number++;
  creating = true;
  picker.selectedIndex = -1;
  draft = defaults();
  draft.document = 'alert-' + number;
  refresh();
  target.focus();
  target.select();
};
revert.onclick = () => {
  if (saved) selectProject(saved);
  picker.focus();
};
let kind: AlertKind = 'gift';
let stop = () => {};
let timer = 0;

function field(id: string) {
  const node = document.getElementById(id);
  if (!(node instanceof HTMLInputElement)) throw new Error(id);
  return node;
}

const artwork = document.querySelector<HTMLImageElement>('[data-stage-art]')!;
const removeImage = document.querySelector<HTMLButtonElement>('#remove')!;
const exportButton = document.querySelector<HTMLButtonElement>('#export')!;
const importFile = field('import');
const imageFile = field('image');
const form = document.querySelector<HTMLFieldSetElement>('#editor')!;
const card = document.querySelector('article')!;
const status = document.querySelector('output')!;
const target = field('document');
const message = field('message');
const badge = field('badge');
const sound = field('sound');
const enabled = field('enabled');
const audioStatus = document.querySelector<HTMLElement>('#audio-status')!;
const listen = document.querySelector<HTMLElement>('#listen')!;
listen.hidden = !browser;
function enableAudio() {
  if (sound.checked && !browser) audio.unlock();
  else audio.stop();
  audioStatus.textContent = sound.checked && browser ? text('The demo controls audio output. Enable sound on the landing page when embedded.', 'Activa el sonido de la demo para escuchar la alerta.') : '';
}
sound.addEventListener('change', enableAudio);

function options<T extends string | number>(id: string, values: readonly T[], select: (value: T) => void) {
  const node = document.getElementById(id);
  if (!(node instanceof HTMLSelectElement)) throw new Error(id);
  for (const value of values) node.add(new Option(String(value), String(value)));
  node.onchange = () => select(values[node.selectedIndex]);
  return node;
}
const trigger = options('trigger', kinds, value => { kind = value; refresh(); });
const accent = options('accent', accents, value => { draft[kind].accent = value; });
const seconds = options('seconds', durations, value => { draft[kind].seconds = value; });
const motion = options('motion', effects, value => { draft[kind].effect = value; });

const position = options('position', positions, value => { draft[kind].position = value; });
const size = options('image-size', sizes, value => { draft[kind].imageSize = value; });
const volume = options('volume', volumes, value => { draft[kind].volume = value; });
for (const option of volume.options) option.text += '%';
for (const option of size.options) option.text += ' px';

function render(alert: StyledAlert, still = false) {
  stop();
  clearTimeout(timer);
  card.hidden = false;
  card.dataset.accent = alert.accent;
  const label = card.querySelector('small')!;
  artwork.hidden = !alert.image;
  if (alert.image) artwork.src = alert.image;
  else artwork.removeAttribute('src');
  artwork.width = artwork.height = alert.imageSize;
  label.hidden = !alert.badge;
  label.textContent = choice(alert.kind);
  card.querySelector('strong')!.textContent = alert.text;
  stop = playStage(card, alert, still);
  if (!still && !browser && alert.sound) {
    audioStatus.textContent = audio.play(alert.volume) ? '' : text('Press Play preview to enable audio.', 'Pulsa Probar para activar el sonido.');
  }
  if (!still) timer = window.setTimeout(() => { stop(); card.hidden = true; }, alert.durationMs);
}

function sample() {
  if (kind === 'winner') return styledAlert(draft, {
    id: 'sample-winner', type: winnerType, data: { winnerId: 'Luna', winnerScore: 42 },
  }, true);
  return styledAlert(draft, { id: 'sample-' + kind, type: 'live.' + kind,
    user: { nickname: 'Luna' }, data: { giftName: 'Rose', comment: 'Hello!' } }, true);
}

function preview(still: boolean, savedDocument = false) {
  projectState();
  const alert = sample();
  if (alert && parseSettings(draft)) {
    render(alert, still);
    status.textContent = still ? '' : (savedDocument ? text('Saved · ', 'Guardado · ') : text('Preview · ', 'Prueba · ')) + draft.document;
    const display = webAlert(alert);
    if (!still && display && browser) {
      void browser.call('preview', display).catch(() => { status.textContent = (savedDocument ? text('Saved. ', 'Guardado. ') : '') + text('Preview unavailable.', 'No se pudo reproducir la alerta.'); });
    }
  } else {
    stop();
    card.hidden = true;
    status.textContent = text('Check the document ID and messages for every event.', 'Revisa el ID del proyecto y los mensajes de cada evento.');
  }
}

function refresh() {
  const rule = draft[kind];
  target.value = draft.document;
  message.value = rule.message;
  badge.checked = rule.badge;
  sound.checked = rule.sound;
  enabled.checked = rule.enabled;
  audioStatus.textContent = sound.checked && browser ? text('The demo controls audio output. Enable sound on the landing page when embedded.', 'Activa el sonido de la demo para escuchar la alerta.') : '';
  trigger.value = kind;
  accent.value = rule.accent;
  seconds.value = String(rule.seconds);
  motion.value = rule.effect;
  position.value = rule.position;
  size.value = String(rule.imageSize);
  volume.value = String(rule.volume);
  volume.disabled = !rule.sound;
  size.disabled = position.disabled = removeImage.disabled = !rule.image;
  imageFile.value = '';
  document.getElementById('tokens')!.textContent = {
    gift: '{name} · {gift}', follow: '{name}', chat: '{name} · {message}', winner: '{name} · {score}',
  }[kind];
  preview(true);
}

function edit() {
  volume.disabled = !sound.checked;
  draft.document = target.value;
  Object.assign(draft[kind], { message: message.value, badge: badge.checked, sound: sound.checked, enabled: enabled.checked });
  preview(true);
}

function busy(value: boolean) {
  controls.disabled = form.disabled = exportButton.disabled = importFile.disabled = value;
}

removeImage.onclick = () => { draft[kind].image = ''; refresh(); };
imageFile.onchange = async event => {
  event.stopPropagation();
  const file = imageFile.files?.[0];
  if (!file) return;
  busy(true);
  try {
    draft[kind].image = await importImage(file);
    refresh();
  } catch {
    imageFile.value = '';
    status.textContent = text('Select a static PNG up to 256 × 256 and 8 KiB.', 'Selecciona un PNG estático de hasta 256 × 256 y 8 KiB.');
  } finally { busy(false); }
};
exportButton.onclick = event => {
  const scene = parseSettings(draft);
  if (!scene) return preview(true);
  if (browser) {
    if (!event.isTrusted || !navigator.userActivation?.isActive) return;
    void browser.call('exportDocument', scene).catch(() => {
      status.textContent = text('Could not export the document.', 'No se pudo exportar el proyecto.');
    });
    return;
  }
  const anchor = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(scene)], { type: 'application/json' }));
  anchor.href = url;
  anchor.download = scene.document + '.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
importFile.onchange = async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  busy(true);
  try {
    if (file.size > 65536) throw Error();
    const scene = parseSettings(JSON.parse(await file.text()));
    if (!scene || scene.document !== draft.document) throw Error();
    draft = scene;
    refresh();
    status.textContent = text('Draft opened · review and save to apply.', 'Borrador abierto. Revísalo y guarda los cambios.');
  } catch { status.textContent = text('Cannot open file. Check the version, document ID and images.', 'Revisa la versión, el ID y las imágenes del archivo.'); }
  finally { importFile.value = ''; busy(false); }
};

form.onchange = edit;
message.oninput = edit;
target.oninput = edit;
document.getElementById('preview')!.onclick = () => {
  if (!browser) enableAudio();
  preview(false);
};
document.getElementById('save')!.onclick = async () => {
  const scene = parseSettings(draft);
  if (!scene || !sample()) return preview(true);
  busy(true);
  try {
    if (browser) {
      await browser.call('save', scene);
      saved = scene;
      draft = structuredClone(scene);
      refresh();
    } else {
      const next = packProjects(projects, creating ? undefined : saved?.document, scene);
      if (typeof next === 'string') {
        status.textContent = next === 'duplicate'
          ? text('That project already exists. Choose a new ID or revert this draft to switch projects.', 'Ese ID ya existe. Elige otro o descarta los cambios para cambiar de proyecto.')
          : text('Project storage is full. Export your draft or reduce the image size.', 'Almacenamiento lleno. Exporta el borrador o reduce el tamaño de las imágenes.');
        return;
      }
      const latest = await readSettings();
      if (latest.scene !== snapshot.scene || latest.projects !== snapshot.projects) {
        status.textContent = text('Projects changed in another window. Export this draft before reopening.', 'Los proyectos han cambiado en otra ventana. Exporta este borrador antes de volver a abrirlo.');
        return;
      }
      if (standalone) localStorage.setItem(storageKey, JSON.stringify(next));
      else await broker.setSettings(next);
      snapshot = next;
      projects = readProjects(next);
      selectProject(scene);
    }
    status.textContent = text('Saved · ', 'Guardado · ') + scene.document;
    if (browser) preview(false, true);
  } catch {
    status.textContent = text('Save failed. Your draft is still open.', 'No se pudo guardar. Tu borrador sigue abierto.');
  } finally {
    busy(false);
  }
};

async function start() {
  try {
    if (browser) {
      const scene = await browser.call('load', null);
      await browser.call('ready', null);
      selectProject(scene);
    } else {
      snapshot = await readSettings();
      projects = readProjects(snapshot);
      selectProject(projects.values().next().value ?? defaults());
    }
    busy(false);
  } catch {
    status.textContent = text('Cannot open this document. Check Stage settings before reopening.', 'No se pudo abrir el proyecto. Revisa los ajustes de Stage Alerts.');
  }
}

function receive(event: unknown) {
  if (!saved || creating || draft.document !== saved.document) return;
  const alert = fromAction(saved, event);
  if (alert) render(alert);
  else status.textContent = text('Alert skipped. Check the target document in ', 'Alerta omitida. Revisa el ID del proyecto en ') + overlayAction + '.';
}
if (browser) {
  browser.on('alert', receive);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') void browser.call('close', null).catch(() => {});
  });
} else if (!standalone) {
  broker.subscribe('plugin.event', data => {
    if (!data || typeof data !== 'object' || !('pluginId' in data) || data.pluginId !== pluginId
      || !('eventType' in data) || data.eventType !== 'overlay.alert' || !('event' in data)) return;
    receive(data.event);
  });
}
window.addEventListener('pagehide', () => { stop(); clearTimeout(timer); audio.dispose(); browser?.dispose(); broker.dispose(); }, { once: true });
localize(navigator.language);
if (!standalone && !browser) broker.watchLocale(localize);
void start();
