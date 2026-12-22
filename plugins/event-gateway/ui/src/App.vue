<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { PluginBroker } from '@tiktools/plugin-ui';
import { createEditor, templateHasScript } from './editor.ts';
import { editorBridge, optionalActions } from './bridge.ts';
import { stringsFor } from './messages.ts';
import { widgetKinds, type WidgetKind } from './overlay-host.ts';

// Do not fall back to network calls or settings if the host lacks the scoped bridge.
const broker = new PluginBroker();
const locale = ref('en');
const t = computed(() => stringsFor(locale.value));
const client = editorBridge(broker);
const available = optionalActions(client);
const editor = client ? createEditor(client) : null;
const current = computed(() => editor?.current.value ?? null);
const documents = computed(() => editor?.documents.value ?? []);
const diagnostics = computed(() => editor?.diagnostics.value ?? []);
const status = computed(() => editor?.status.value);
const failure = computed(() => editor?.saveError.value || editor?.documentsError.value || editor?.statusError.value);
const kind = ref<WidgetKind>('gift');
const ranking = ref('');
const competition = ref('');
const subjectKind = computed(() => kind.value === 'ranking' || kind.value === 'reveal');
const confirmation = ref<HTMLDialogElement | null>(null);
const busy = ref(false);
const notice = ref('');
const snapshot = ref('');
const dirty = computed(() => JSON.stringify(current.value) !== snapshot.value && !!current.value);
const pending = ref<'delete' | 'create' | 'open' | null>(null);
watch(pending, action => {
  if (action) confirmation.value?.showModal();
  else confirmation.value?.close();
}, { flush: 'post' });
const target = ref('');
const statusText = computed(() => t.value.gateway.states[status.value?.state ?? 'checking'].replace('{port}', String(status.value?.port ?? '')));
const fields = computed(() => {
  const type = current.value?.behavior.type;
  if (type === 'gift-combo') return ['visibleMs', 'comboTimeoutMs', 'minDiamonds'] as const;
  if (type === 'alert') return ['visibleMs'] as const;
  if (type === 'chat-list' || type === 'leaderboard') return ['limit'] as const;
  return [];
});

async function run(task: () => Promise<void>) {
  if (!editor || busy.value) return;
  busy.value = true;
  notice.value = '';
  editor.saveError.value = null;
  try { await task(); }
  catch (error) { editor.saveError.value = error instanceof Error ? error.message : String(error); }
  finally { busy.value = false; }
}

function request(action: 'delete' | 'open' | 'create', id = '') {
  target.value = id;
  pending.value = action;
  if (!dirty.value && action !== 'delete') proceed();
}

function proceed() {
  const action = pending.value;
  pending.value = null;
  if (!editor || !client) return;
  void run(async () => {
    if (action === 'create' && (kind.value === 'ranking' || kind.value === 'reveal') && ranking.value.trim()) {
      const result = await editor.findOrCreate({
        type: kind.value, rankingId: ranking.value.trim(),
        competitionId: kind.value === 'reveal' ? competition.value.trim() || undefined : undefined,
      });
      if (result) snapshot.value = result === 'draft' ? '' : JSON.stringify(current.value);
      return;
    }
    const changed = action === 'delete' ? await editor.deleteCurrent()
      : action === 'open' ? await editor.openDocument(target.value) : await editor.createDocument(kind.value);
    if (changed) snapshot.value = JSON.stringify(current.value);
  });
}

function save() {
  if (!editor || !client) return;
  void run(async () => {
    if (current.value?.behavior.competitionId === '') delete current.value.behavior.competitionId;
    if (await editor.saveCurrent()) {
      snapshot.value = JSON.stringify(current.value);
      if (!diagnostics.value.length) notice.value = t.value.editor.saved;
    }
  });
}

function output(action: 'copy' | 'backup' | 'preview' | 'duplicate') {
  if (!editor || !client) return;
  void run(async () => {
    if (!current.value || dirty.value) return;
    if (action === 'duplicate') {
      if (await editor.duplicateCurrent()) snapshot.value = JSON.stringify(current.value);
      return;
    }
    if (action === 'preview') {
      if (typeof client.previewDocument !== 'function') return;
      if (!(await client.previewDocument({ id: current.value.id })).ok) editor.saveError.value = t.value.gateway.states.unreachable;
      return;
    }
    if (action === 'backup' && !available.backup) return;
    const result = action === 'backup' ? await editor.publishBackup() : await editor.copyCurrentUrl(t.value.source.changed);
    if (result.ok) notice.value = action === 'backup' ? t.value.documents.backedUp : t.value.source.copied;
    else editor.saveError.value = result.message || t.value.gateway.states.unreachable;
  });
}

const unwatch = broker.watchLocale(value => { locale.value = value; });
onMounted(async () => {
  locale.value = await broker.getLocale().catch(() => locale.value);
  if (!editor) return;
  await run(async () => {
    await Promise.all([editor.refresh(), editor.loadDocuments()]);
    const first = documents.value[0];
    if (first && await editor.openDocument(first.id)) snapshot.value = JSON.stringify(current.value);
  });
});
onBeforeUnmount(() => {
  unwatch();
  editor?.dispose();
  broker.dispose();
});
</script>

<template>
  <main>
    <p v-if="!editor" role="alert">{{ t.unavailable }}</p>
    <template v-else>
    <header>
      <h1>{{ t.title }}</h1>
      <span role="status">{{ statusText }}</span>
      <button :disabled="busy" @click="run(editor.refresh)">{{ t.gateway.refresh }}</button>
    </header>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <dialog ref="confirmation" @cancel="pending = null" role="alertdialog" aria-modal="true" :aria-label="pending === 'delete' ? t.documents.delete : t.editor.discardTitle">
      <p>{{ (pending === 'delete' ? t.documents.deleteMessage : t.editor.discardMessage).replace('{name}', current?.title ?? '') }}</p>
      <button autofocus @click="pending = null">{{ t.cancel }}</button>
      <button @click="proceed">{{ pending === 'delete' ? t.documents.delete : t.editor.discardConfirm }}</button>
    </dialog>
    <fieldset :disabled="busy" class="workspace">
      <aside>
        <label>{{ t.documents.kind }}
          <select v-model="kind">
            <option v-for="item in widgetKinds" :key="item" :value="item">{{ t.kinds[item].name }}</option>
          </select>
        </label>
        <small>{{ t.kinds[kind].description }}</small>
        <label v-if="subjectKind">{{ t.documents.rankingId }}<input v-model="ranking"></label>
        <label v-if="kind === 'reveal'">{{ t.documents.competitionId }}<input v-model="competition"></label>
        <button class="primary" :disabled="kind === 'reveal' && !!competition.trim() && !ranking.trim()" @click="request('create')">
          {{ subjectKind && ranking.trim() ? t.documents.findOrCreate : t.documents.new }}
        </button>
        <h2>{{ t.widgets }}</h2>
        <button v-for="doc in documents" :key="doc.id" :aria-current="current?.id === doc.id" @click="request('open', doc.id)">
          {{ doc.title }} <small v-if="doc.hasScript">{{ t.documents.scripted }}</small>
        </button>
      </aside>
      <article v-if="current">
        <label>{{ t.documents.title }}<input v-model="current.title" maxlength="120"></label>
        <div class="row">
          <label v-for="field in fields" :key="field">{{ t.documents[field] }}
            <input v-model.number="current.behavior[field]" type="number" :min="field === 'limit' ? 1 : 0" step="1">
          </label>
          <label v-if="current.behavior.type === 'ranking' || current.behavior.type === 'reveal'">
            {{ t.documents.rankingId }}<input v-model="current.behavior.rankingId">
          </label>
          <label v-if="current.behavior.type === 'reveal'">
            {{ t.documents.competitionId }}<input v-model="current.behavior.competitionId">
          </label>
        </div>
        <label>{{ t.documents.template }}<textarea v-model="current.template" spellcheck="false" rows="16"></textarea></label>
        <small v-if="templateHasScript(current.template)">{{ t.documents.scriptedWarning }}</small>
        <div v-if="diagnostics.length" role="alert">
          <strong>{{ t.documents.diagnostics }}</strong>
          <p v-for="(item, index) in diagnostics" :key="index">{{ item.line }} {{ item.message }}</p>
        </div>
        <div class="row">
          <button class="primary" @click="save">{{ t.editor.save }}</button>
          <button :disabled="!available.preview || dirty || !!diagnostics.length"
            :aria-describedby="available.preview ? undefined : 'preview-unavailable'"
            @click="output('preview')">{{ t.preview.title }}</button>
          <button :disabled="dirty || !!diagnostics.length || status?.state !== 'ready'" @click="output('copy')">{{ t.source.copy }}</button>
          <button :disabled="dirty" @click="output('duplicate')">{{ t.documents.duplicate }}</button>
          <button :disabled="!available.backup || dirty || !!diagnostics.length"
            :aria-describedby="available.backup ? undefined : 'backup-unavailable'"
            @click="output('backup')">{{ t.documents.backup }}</button>
          <button @click="request('delete')">{{ t.documents.delete }}</button>
        </div>
        <small v-if="!available.preview" id="preview-unavailable">{{ t.previewUnavailable }}</small>
        <small v-if="!available.backup" id="backup-unavailable">{{ t.backupUnavailable }}</small>
        <small v-if="dirty">{{ t.documents.saveFirst }}</small>
      </article>
      <p v-else-if="!busy">{{ t.documents.empty }}</p>
    </fieldset>
    </template>
    <footer>{{ t.gateway.obsWidgets }}</footer>
  </main>
</template>

<style scoped>
main { max-width: 78rem; margin: auto; padding: 1.25rem; font: 14px/1.5 system-ui, sans-serif; }
header, .row { display: flex; gap: .75rem; align-items: center; flex-wrap: wrap; }
h1 { margin-right: auto; font-size: 1.5rem; }
h2 { font-size: 1rem; }
.workspace { display: grid; grid-template-columns: minmax(12rem, 1fr) minmax(0, 3fr); gap: 1.5rem; border: 0; margin: 1rem 0; padding: 0; }
article, aside, label { display: flex; flex-direction: column; gap: .65rem; min-width: 0; }
label { flex: 1; gap: .25rem; }
input, textarea, button, select { color: inherit; font: inherit; border: 1px solid #8887; background: #8881; padding: .5rem .75rem; border-radius: .45rem; min-width: 0; }
textarea { font: 13px/1.55 monospace; resize: vertical; }
button { cursor: pointer; overflow-wrap: anywhere; }
button:hover, [aria-current=true] { border-color: #749aff; background: #749aff22; }
button:disabled { cursor: default; opacity: .5; }
.primary { background: #3454c5; color: white; }
[role=alert], [role=alertdialog] { border-left: 3px solid #ed9460; padding: .75rem; }
footer, small { opacity: .8; }
@media (max-width: 680px) { .workspace { grid-template-columns: minmax(0, 1fr); } }
</style>
