import '@tiktools/plugin-ui/kit.css';
import './style.css';
import { PluginBroker } from '@tiktools/plugin-ui';
import { overlayAction } from '@tiktools/overlay-sdk';
import { accents, defaults, durations, effects, fromAction, kinds, parseSettings, playStage,
  pluginId, styledAlert, type AlertKind, type StyledAlert } from '../shared/index.ts';

const broker = new PluginBroker();
const standalone = broker.transport() === 'unavailable';
const storageKey = pluginId + '.scene.1';
let saved: ReturnType<typeof defaults> | undefined;
let draft = defaults();
let kind: AlertKind = 'gift';
let stop = () => {};
let timer = 0;

function field(id: string) {
  const node = document.getElementById(id);
  if (!(node instanceof HTMLInputElement)) throw new Error(id);
  return node;
}

const form = document.querySelector('fieldset')!;
const card = document.querySelector('article')!;
const status = document.querySelector('output')!;
const target = field('document');
const message = field('message');
const badge = field('badge');
const sound = field('sound');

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

function render(alert: StyledAlert, still = false) {
  stop();
  clearTimeout(timer);
  card.hidden = false;
  card.dataset.accent = alert.accent;
  const label = card.querySelector('small')!;
  label.hidden = !alert.badge;
  label.textContent = alert.kind;
  card.querySelector('strong')!.textContent = alert.text;
  stop = playStage(card, alert, still);
  if (!still) timer = window.setTimeout(() => { stop(); card.hidden = true; }, alert.durationMs);
}

function sample() {
  return styledAlert(draft, { id: 'sample-' + kind, type: 'live.' + kind,
    user: { nickname: 'Luna' }, data: { giftName: 'Rose', comment: 'Hello!' } }, true);
}

function preview(still: boolean) {
  const alert = sample();
  if (alert && parseSettings(draft)) {
    render(alert, still);
    status.textContent = still ? '' : 'Preview · ' + draft.document;
  } else {
    stop();
    card.hidden = true;
    status.textContent = 'Check the document ID and messages for every event.';
  }
}

function refresh() {
  const rule = draft[kind];
  target.value = draft.document;
  message.value = rule.message;
  badge.checked = rule.badge;
  sound.checked = rule.sound;
  trigger.value = kind;
  accent.value = rule.accent;
  seconds.value = String(rule.seconds);
  motion.value = rule.effect;
  preview(true);
}

function edit() {
  draft.document = target.value;
  Object.assign(draft[kind], { message: message.value, badge: badge.checked, sound: sound.checked });
  preview(true);
}

form.onchange = edit;
message.oninput = edit;
target.oninput = edit;
document.getElementById('preview')!.onclick = () => preview(false);
document.getElementById('save')!.onclick = async () => {
  const scene = parseSettings(draft);
  if (!scene || !sample()) return preview(true);
  form.disabled = true;
  try {
    const json = JSON.stringify(scene);
    if (standalone) localStorage.setItem(storageKey, json);
    else await broker.setSettings({ scene: json });
    saved = scene;
    status.textContent = 'Saved · ' + scene.document;
  } catch {
    status.textContent = 'Save failed. Your draft is still open.';
  } finally {
    form.disabled = false;
  }
};

async function start() {
  try {
    const raw = standalone ? localStorage.getItem(storageKey) : (await broker.getSettings()).scene;
    const scene = raw == null || raw === '' ? defaults() : typeof raw === 'string' && parseSettings(JSON.parse(raw));
    if (!scene) throw new Error('Invalid document');
    saved = scene;
    draft = structuredClone(scene);
    refresh();
    form.disabled = false;
  } catch {
    status.textContent = 'Cannot open this document. Check Stage settings before reopening.';
  }
}

if (!standalone) {
  broker.subscribe('plugin.event', data => {
    if (!data || typeof data !== 'object' || !('pluginId' in data) || data.pluginId !== pluginId
      || !('eventType' in data) || data.eventType !== 'overlay.alert' || !('event' in data)) return;
    if (!saved) return;
    const alert = fromAction(saved, data.event);
    if (alert) render(alert);
    else status.textContent = 'Alert skipped. Check the target document in ' + overlayAction + '.';
  });
}
window.addEventListener('pagehide', () => { stop(); clearTimeout(timer); broker.dispose(); }, { once: true });
void start();
