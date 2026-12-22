// Local document model migrated from TikTools-app c3136f36.
import { ref, shallowRef } from 'vue';
import { isRecord as isPlainRecord, parseGatewayStatus, type GatewayStatus, type WidgetKind } from './overlay-host.ts';

import type { OverlaysV1 } from './bridge.ts';

function errorMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

export const STARTING_RETRIES = 5;
export const STARTING_RETRY_MS = 2_000;

export interface WidgetDiagnostic {
  message: string;
  line?: number;
  column?: number;
}

export interface WidgetDocumentSummary {
  id: string;
  title: string;
  behaviorType: string;
  /** True when the saved template carries a `<script setup>` block. */
  hasScript: boolean;
  updatedAt: number;
}

/**
 * UI-side script detection for badges and guards. The host validator is
 * authoritative; this only mirrors its opt-in marker so the editor can
 * react live while typing.
 */
export function templateHasScript(template: string): boolean {
  return /<script[\s>]/.test(template);
}

export interface WidgetDocument {
  id: string;
  title: string;
  behavior: Record<string, unknown>;
  template: string;
  /** Compiled utility CSS from the last successful save, for the preview. */
  css: string;
  updatedAt: number;
}

export interface Subject {
  type: 'ranking' | 'reveal';
  rankingId: string;
  competitionId?: string;
}

function matchesSubject(behavior: Record<string, unknown>, subject: Subject) {
  return behavior.type === subject.type && behavior.rankingId === subject.rankingId
    && (subject.type === 'ranking' || (behavior.competitionId ?? '') === (subject.competitionId ?? ''));
}

function parseSummary(value: unknown): WidgetDocumentSummary | null {
  if (!isPlainRecord(value)) return null;
  const { id, title, behaviorType, hasScript, updatedAt } = value;
  if (typeof id !== 'string' || typeof title !== 'string' || typeof behaviorType !== 'string') return null;
  return {
    id,
    title,
    behaviorType,
    hasScript: hasScript === true,
    updatedAt: typeof updatedAt === 'number' ? updatedAt : 0,
  };
}

function parseDocument(value: unknown): WidgetDocument | null {
  if (!isPlainRecord(value)) return null;
  const { id, title, behavior, template, css, updatedAt } = value;
  if (typeof id !== 'string' || typeof title !== 'string' || typeof template !== 'string' || !isPlainRecord(behavior)) return null;
  return { id, title, behavior: { ...behavior }, template, css: typeof css === 'string' ? css : '', updatedAt: typeof updatedAt === 'number' ? updatedAt : 0 };
}

function parseDiagnostics(value: unknown): WidgetDiagnostic[] {
  if (!Array.isArray(value)) return [];
  const diagnostics: WidgetDiagnostic[] = [];
  for (const entry of value) {
    if (!isPlainRecord(entry) || typeof entry.message !== 'string') continue;
    diagnostics.push({
      message: entry.message,
      line: typeof entry.line === 'number' ? entry.line : undefined,
      column: typeof entry.column === 'number' ? entry.column : undefined,
    });
  }
  return diagnostics;
}

/**
 * Local widget documents. Everything is local-first: documents live in the
 * host (`widgets.documents*` RPCs), the template compiles on save, and the
 * cloud is only a backup store for the sources (later step).
 */
export function createEditor(client: OverlaysV1) {
  const status = shallowRef<GatewayStatus | null>(null);
  const statusError = ref<string | null>(null);
  const refreshing = ref(false);
  const documents = shallowRef<WidgetDocumentSummary[]>([]);
  const documentsError = ref<string | null>(null);
  const current = ref<WidgetDocument | null>(null);
  const diagnostics = ref<WidgetDiagnostic[]>([]);
  const saving = ref(false);
  const saveError = ref<string | null>(null);
  /** Bumped after every successful save so the preview iframe reloads. */
  const savedTick = ref(0);
  let probeGeneration = 0;
  let selection = 0;
  let listRequest = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  let disposed = false;

  function clearRetry(): void {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  }

  async function probe(generation: number, retriesLeft: number): Promise<void> {
    if (disposed || generation !== probeGeneration) return;
    refreshing.value = true;
    try {
      const result = await client.status();
      if (generation !== probeGeneration) return;
      status.value = parseGatewayStatus(result);
      statusError.value = null;
    } catch (failure) {
      if (generation !== probeGeneration) return;
      statusError.value = errorMessage(failure);
    } finally {
      if (generation === probeGeneration) refreshing.value = false;
    }
    if (generation === probeGeneration && status.value?.state === 'starting' && retriesLeft > 0) {
      retryTimer = setTimeout(() => void probe(generation, retriesLeft - 1), STARTING_RETRY_MS);
    }
  }

  function refresh(): Promise<void> {
    // A manual refresh owns a new retry chain, even if the old request is still pending.
    clearRetry();
    return probe(++probeGeneration, STARTING_RETRIES);
  }

  async function loadDocuments(): Promise<void> {
    if (disposed) return;
    const request = ++listRequest;
    try {
      const result = await client.documentsList();
      if (request !== listRequest) return;
      documents.value = Array.isArray(result) ? result.map(parseSummary).filter((doc) => doc !== null) : [];
      documentsError.value = null;
    } catch (failure) {
      if (request === listRequest) documentsError.value = errorMessage(failure);
    }
  }

  async function openDocument(id: string): Promise<boolean> {
    if (disposed) return false;
    const request = ++selection;
    try {
      const loaded = parseDocument(await client.documentsGet({ id }));
      if (request !== selection || loaded?.id !== id) return false;
      documentsError.value = null;
      current.value = loaded;
      diagnostics.value = [];
      saveError.value = null;
      return true;
    } catch (failure) {
      if (request === selection) documentsError.value = errorMessage(failure);
      return false;
    }
  }

  async function createDocument(kind: WidgetKind): Promise<boolean> {
    if (disposed) return false;
    const request = ++selection;
    try {
      const created = parseDocument(await client.documentsCreate({ kind }));
      if (!created) return false;
      await loadDocuments();
      if (request !== selection) return false;
      current.value = created;
      diagnostics.value = [];
      saveError.value = null;
      return true;
    } catch (failure) {
      if (request === selection) documentsError.value = errorMessage(failure);
      return false;
    }
  }

  // A failed lookup must never create a second document. A new starter
  // remains a draft until the owner reviews the binding and saves it.
  async function findOrCreate(subject: Subject): Promise<'found' | 'draft' | null> {
    if (disposed || !subject.rankingId.trim()) return null;
    const request = ++selection;
    try {
      const rows = await client.documentsList();
      if (request !== selection) return null;
      if (!Array.isArray(rows) || rows.some(row => !parseSummary(row))) throw new Error('Invalid document list');
      for (const row of rows) {
        if (row.behaviorType !== subject.type) continue;
        const doc = parseDocument(await client.documentsGet({ id: row.id }));
        if (request !== selection) return null;
        if (!doc || doc.id !== row.id) throw new Error('Invalid document response');
        if (!matchesSubject(doc.behavior, subject)) continue;
        documents.value = rows;
        documentsError.value = null;
        current.value = doc;
        diagnostics.value = [];
        saveError.value = null;
        return 'found';
      }
      if (!await createDocument(subject.type)) return null;
      const draft = current.value;
      if (!draft || draft.behavior.type !== subject.type) return null;
      draft.behavior.rankingId = subject.rankingId;
      if (subject.type === 'reveal') {
        if (subject.competitionId) draft.behavior.competitionId = subject.competitionId;
        else delete draft.behavior.competitionId;
      }
      return 'draft';
    } catch (failure) {
      if (request === selection) documentsError.value = errorMessage(failure);
      return null;
    }
  }

  async function saveCurrent(): Promise<boolean> {
    const draft = current.value;
    if (disposed || !draft || saving.value) return false;
    const source = { title: draft.title, template: draft.template, behavior: { ...draft.behavior } };
    saving.value = true;
    saveError.value = null;
    try {
      const result = await client.documentsSave({
        id: draft.id,
        ...source,
      });
      if (disposed || !isPlainRecord(result) || result.id !== draft.id) return false;
      const summary: WidgetDocumentSummary = {
        id: draft.id,
        title: source.title,
        behaviorType: String(source.behavior.type ?? ''),
        hasScript: templateHasScript(source.template),
        updatedAt: typeof result.updatedAt === 'number' ? result.updatedAt : draft.updatedAt,
      };
      documents.value = documents.value.map((doc) => (doc.id === draft.id ? summary : doc));
      // The list still needs the saved metadata even if a newer selection won.
      if (current.value !== draft) return false;
      diagnostics.value = parseDiagnostics(result.diagnostics);
      const savedCss = typeof result.css === 'string' ? result.css : '';
      current.value = { ...draft, css: savedCss, updatedAt: summary.updatedAt };
      savedTick.value += 1;
      return true;
    } catch (failure) {
      if (!disposed && current.value === draft) saveError.value = errorMessage(failure);
      return false;
    } finally {
      saving.value = false;
    }
  }

  /** Duplicates the current document as a new local document. */
  async function duplicateCurrent(): Promise<boolean> {
    const draft = current.value;
    if (!draft || disposed) return false;
    const request = ++selection;
    try {
      const result = await client.documentsSave({
        title: `${draft.title} copy`,
        behavior: { ...draft.behavior },
        template: draft.template,
      });
      if (!isPlainRecord(result) || typeof result.id !== 'string') return false;
      await loadDocuments();
      if (request !== selection) return false;
      return await openDocument(result.id);
    } catch (failure) {
      if (request === selection) documentsError.value = errorMessage(failure);
      return false;
    }
  }

  /**
   * Deletes any document by id (list context menu). Deleting a
   * background document leaves the open editor untouched; deleting
   * the open one adopts the first remaining document.
   */
  async function deleteDocumentById(id: string): Promise<boolean> {
    if (disposed) return false;
    const request = selection;
    try {
      if (!(await client.documentsDelete({ id })).ok || disposed) return false;
      documents.value = documents.value.filter(doc => doc.id !== id);
      const wasCurrent = current.value?.id === id;
      if (wasCurrent) {
        current.value = null;
        diagnostics.value = [];
      }
      await loadDocuments();
      if (request === selection && wasCurrent && documentsError.value === null) {
        const next = documents.value.find(doc => doc.id !== id);
        if (next) await openDocument(next.id);
      }
      return true;
    } catch (failure) {
      documentsError.value = errorMessage(failure);
      return false;
    }
  }

  async function deleteCurrent(): Promise<boolean> {
    const draft = current.value;
    return draft ? deleteDocumentById(draft.id) : false;
  }

  /**
   * Publishes a backup copy of the current document to the cloud. The cloud
   * stores the source (title, behavior, template) as a new revisioned row;
   * it never edits or executes it. Scripted documents back up too: the
   * server re-validates them with the shared compiler (allowlisted imports
   * only) and labels them `hasScript`. Restoring happens from the cloud
   * library, where a scripted backup is flagged before it is applied.
   */
  async function publishBackup(): Promise<{ ok: boolean; message: string }> {
    const draft = current.value;
    if (!draft || typeof client.backupDocument !== 'function') return { ok: false, message: '' };
    try {
      const result = await client.backupDocument({
        document: { title: draft.title, behavior: { ...draft.behavior }, template: draft.template },
      });
      const ok = typeof result?.id === 'string' && typeof result?.revision === 'number';
      return { ok, message: ok ? '' : 'invalid backup response' };
    } catch (failure) {
      return { ok: false, message: errorMessage(failure) };
    }
  }

  async function copyDocumentUrlById(id: string): Promise<{ ok: boolean; message: string }> {
    try {
      const result = await client.copyDocumentUrl({ id });
      return { ok: result?.ok === true, message: '' };
    } catch (failure) {
      return { ok: false, message: errorMessage(failure) };
    }
  }

  async function copyCurrentUrl(changedMessage = 'Document changed. Reopen before copying.'): Promise<{ ok: boolean; message: string }> {
    const draft = current.value;
    if (!draft || disposed) return { ok: false, message: '' };
    const { type, rankingId, competitionId } = draft.behavior;
    if (type === 'ranking' || type === 'reveal') {
      const request = selection;
      const failed = { ok: false, message: changedMessage };
      if (disposed || typeof rankingId !== 'string' || !rankingId.trim()) return failed;
      if (competitionId != null && typeof competitionId !== 'string') return failed;
      const subject: Subject = { type, rankingId, competitionId: competitionId ?? undefined };
      try {
        const saved = parseDocument(await client.documentsGet({ id: draft.id }));
        if (request !== selection || draft !== current.value || saved?.id !== draft.id
          || !matchesSubject(saved.behavior, subject) || !matchesSubject(draft.behavior, subject)) return failed;
      } catch (failure) {
        return { ok: false, message: errorMessage(failure) };
      }
    }
    return copyDocumentUrlById(draft.id);
  }

  return {
    status,
    statusError,
    refreshing,
    documents,
    documentsError,
    current,
    diagnostics,
    saving,
    saveError,
    savedTick,
    refresh,
    loadDocuments,
    openDocument,
    createDocument,
    findOrCreate,
    saveCurrent,
    deleteCurrent,
    deleteDocumentById,
    duplicateCurrent,
    publishBackup,
    copyCurrentUrl,
    copyDocumentUrlById,
    dispose() {
      disposed = true;
      selection++;
      listRequest++;
      probeGeneration++;
      clearRetry();
      refreshing.value = false;
    },
  };
}
