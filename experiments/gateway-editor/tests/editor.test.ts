import { expect, jest, test } from 'bun:test';
import { createEditor, STARTING_RETRIES, STARTING_RETRY_MS } from '../ui/src/editor.ts';
import { editorBridge, optionalActions, type OverlaysV1 } from '../ui/src/bridge.ts';
import { stringsFor } from '../ui/src/messages.ts';
import { widgetKinds } from '../ui/src/overlay-host.ts';

test('each locale covers all eight existing widget kinds', () => {
  const titles = new Set<string>();
  for (const locale of ['en', 'es', 'fr', 'pt-BR', 'zh-CN', 'ja']) {
    const t = stringsFor(locale);
    titles.add(t.editor.save);
    expect(t.previewUnavailable).toBeTruthy();
    expect(t.backupUnavailable).toBeTruthy();
    for (const kind of widgetKinds) expect(t.kinds[kind].name.length).toBeGreaterThan(0);
  }
  expect(titles.size).toBe(6);
  expect(stringsFor('unknown')).toBe(stringsFor('en'));
});

async function unexpected(): Promise<never> {
  throw new Error('Unexpected editor operation');
}

const fixture: OverlaysV1 = {
  status: unexpected, documentsList: unexpected, documentsGet: unexpected,
  documentsCreate: unexpected, documentsSave: unexpected, documentsDelete: unexpected,
  copyDocumentUrl: unexpected, previewDocument: unexpected, backupDocument: unexpected,
};

const { previewDocument, backupDocument, ...core } = fixture;

test('a missing or incomplete host contract disables the editor', () => {
  expect(editorBridge({})).toBeNull();
  expect(editorBridge({ overlaysV1: { status: unexpected } })).toBeNull();
  expect(editorBridge({ overlaysV1: fixture })).toBe(fixture);
});

test('a saved document retains its id and behavior when edited and copied', async () => {
  const requests: [keyof OverlaysV1, object][] = [];
  const saved = {
    id: 'old-doc', title: 'Winner', template: '<template>Hi</template>',
    behavior: { type: 'reveal', rankingId: 'board', competitionId: 'cup' },
  };
  const client: OverlaysV1 = {
    ...core,
    async documentsGet(input) {
      requests.push(['documentsGet', input]);
      return { ...saved, updatedAt: 1, css: '' };
    },
    async documentsSave(input) {
      requests.push(['documentsSave', input]);
      return { id: saved.id, diagnostics: [], updatedAt: 2, css: '' };
    },
    async copyDocumentUrl(input) {
      requests.push(['copyDocumentUrl', input]);
      return { ok: true };
    },
  };
  const api = editorBridge({ overlaysV1: client });
  if (!api) throw new Error('Seven local methods should enable editing');
  expect(optionalActions(api)).toEqual({ preview: false, backup: false });
  const model = createEditor(api);
  expect(await model.openDocument(saved.id)).toBe(true);
  model.current.value!.title = 'New name';
  expect(await model.saveCurrent()).toBe(true);
  expect((await model.copyCurrentUrl()).ok).toBe(true);
  expect((await model.publishBackup()).ok).toBe(false);
  expect(requests).toEqual([
    ['documentsGet', { id: saved.id }],
    ['documentsSave', { ...saved, title: 'New name' }],
    ['documentsGet', { id: saved.id }],
    ['copyDocumentUrl', { id: saved.id }],
  ]);
});

test('failed save retains draft and reports the host error', async () => {
  const model = createEditor({ ...fixture, async documentsSave() { throw new Error('Unable to save'); } });
  model.current.value = { id: 'local', title: 'Draft', template: '', behavior: {}, css: '', updatedAt: 0 };
  expect(await model.saveCurrent()).toBe(false);
  expect(model.current.value.title).toBe('Draft');
  expect(model.saveError.value).toBe('Unable to save');
});

test('each core method is mandatory even when both extras exist', () => {
  for (const name of Object.keys(core)) {
    expect(editorBridge({ overlaysV1: { ...fixture, [name]: undefined } })).toBeNull();
  }
});

test('preview and backup depend on their own broker methods', () => {
  expect(optionalActions(null)).toEqual({ preview: false, backup: false });
  expect(optionalActions(editorBridge({ overlaysV1: { ...core, previewDocument } })))
    .toEqual({ preview: true, backup: false });
  expect(optionalActions(editorBridge({ overlaysV1: { ...core, backupDocument } })))
    .toEqual({ preview: false, backup: true });
  expect(optionalActions(editorBridge({ overlaysV1: fixture }))).toEqual({ preview: true, backup: true });
});

test('a successful open clears an earlier document error', async () => {
  const model = createEditor({
    ...fixture,
    async documentsGet({ id }) {
      if (id === 'A') throw new Error('A unavailable');
      return { id, title: id, behavior: {}, template: '', css: '', updatedAt: 1 };
    },
  });
  expect(await model.openDocument('A')).toBe(false);
  expect(model.documentsError.value).toBe('A unavailable');
  expect(await model.openDocument('B')).toBe(true);
  expect(model.documentsError.value).toBeNull();
});

for (const refreshFails of [true, false]) {
  test(`deletion removes the row when the list refresh ${refreshFails ? 'fails' : 'succeeds'}`, async () => {
    const opens: string[] = [];
    const model = createEditor({
      ...fixture,
      async documentsGet({ id }) {
        opens.push(id);
        return { id, title: id, behavior: {}, template: '', css: '', updatedAt: 1 };
      },
      async documentsDelete() { return { ok: true }; },
      async documentsList() {
        if (refreshFails) throw new Error('Refresh failed');
        return [rows[1]!];
      },
    });
    const rows = ['A', 'B'].map(id => ({ id, title: id, behaviorType: 'ranking', hasScript: false, updatedAt: 1 }));
    model.documents.value = rows;
    await model.openDocument('A');
    expect(await model.deleteCurrent()).toBe(true);
    expect(model.documents.value.map(doc => doc.id)).toEqual(['B']);
    expect(opens).toEqual(refreshFails ? ['A'] : ['A', 'B']);
    expect(model.documentsError.value).toBe(refreshFails ? 'Refresh failed' : null);
    expect(model.current.value?.id).toBe(refreshFails ? undefined : 'B');
  });
}

test('French discard and cancel labels distinguish the two outcomes', () => {
  const fr = stringsFor('fr');
  expect(fr.cancel).toBe('Annuler');
  expect(fr.editor.discardConfirm).toBe('Abandonner les modifications');
});

const starting = { state: 'starting' as const, port: 17452, error: null };

test('manual refresh supersedes a delayed automatic probe without spending its retry budget', async () => {
  jest.useFakeTimers();
  const delayed = Promise.withResolvers<typeof starting>();
  let calls = 0;
  const model = createEditor({
    ...fixture,
    status: () => ++calls === 2 ? delayed.promise : Promise.resolve(starting),
  });
  try {
    await model.refresh();
    jest.advanceTimersByTime(STARTING_RETRY_MS);
    expect(calls).toBe(2);
    await model.refresh();
    delayed.resolve(starting);
    await delayed.promise;
    for (let retry = 1; retry <= STARTING_RETRIES; retry++) {
      expect(jest.getTimerCount()).toBe(1);
      jest.advanceTimersByTime(STARTING_RETRY_MS);
      await Promise.resolve();
      expect(calls).toBe(3 + retry);
    }
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    model.dispose();
    jest.useRealTimers();
  }
});

test('disposal cancels pending retries and ignores late status responses', async () => {
  jest.useFakeTimers();
  const delayed = Promise.withResolvers<typeof starting>();
  let calls = 0;
  const model = createEditor({
    ...fixture,
    status: () => ++calls === 1 ? delayed.promise : Promise.resolve(starting),
  });
  try {
    const first = model.refresh();
    await model.refresh();
    model.dispose();
    delayed.resolve({ ...starting, port: 17453 });
    await first;
    jest.advanceTimersByTime(STARTING_RETRY_MS * 2);
    expect(calls).toBe(2);
    expect(model.status.value?.port).toBe(17452);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    model.dispose();
    jest.useRealTimers();
  }
});

test('disposal leaves no orphan timer after two overlapping refreshes finish', async () => {
  jest.useFakeTimers();
  let calls = 0;
  const model = createEditor({
    ...fixture,
    async status() { calls++; return starting; },
  });
  try {
    await Promise.all([model.refresh(), model.refresh()]);
    model.dispose();
    jest.advanceTimersByTime(STARTING_RETRY_MS);
    expect(calls).toBe(2);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    model.dispose();
    jest.useRealTimers();
  }
});

function documentFixture(id: string) {
  return { id, title: id, behavior: { type: 'chat' }, template: '', css: '', updatedAt: 1 };
}

test('the last selection wins when an older open finishes or fails late', async () => {
  const first = Promise.withResolvers<ReturnType<typeof documentFixture>>();
  const second = Promise.withResolvers<ReturnType<typeof documentFixture>>();
  const model = createEditor({
    ...core,
    documentsGet: ({ id }) => id === 'A' ? first.promise : id === 'B' ? second.promise : Promise.resolve(documentFixture(id)),
  });
  const a = model.openDocument('A');
  const b = model.openDocument('B');
  expect(await model.openDocument('C')).toBe(true);
  second.resolve(documentFixture('B'));
  expect(await b).toBe(false);
  first.reject(new Error('stale'));
  expect(await a).toBe(false);
  expect(model.current.value?.id).toBe('C');
  expect(model.documentsError.value).toBeNull();
});

test('a background save updates its list row without replacing the selected document or preview', async () => {
  const result = Promise.withResolvers<Awaited<ReturnType<OverlaysV1['documentsSave']>>>();
  const model = createEditor({
    ...core,
    documentsGet: async ({ id }) => documentFixture(id),
    documentsSave: () => result.promise,
  });
  model.documents.value = [{ id: 'A', title: 'old', behaviorType: 'chat', hasScript: false, updatedAt: 1 }];
  await model.openDocument('A');
  const saving = model.saveCurrent();
  await model.openDocument('B');
  result.resolve({ id: 'A', updatedAt: 2, css: '.a{}', diagnostics: [{ message: 'from A' }] });
  expect(await saving).toBe(false);
  expect(model.documents.value[0]?.updatedAt).toBe(2);
  expect(model.current.value).toEqual(documentFixture('B'));
  expect(model.diagnostics.value).toEqual([]);
  expect(model.savedTick.value).toBe(0);
});

test('disposal fences pending document reads', async () => {
  const model = createEditor({ ...core, documentsGet: async ({ id }) => documentFixture(id) });
  const open = model.openDocument('A');
  model.dispose();
  expect(await open).toBe(false);
  expect(model.current.value).toBeNull();
});

function revealSummary(id: string) {
  return { id, title: id, behaviorType: 'reveal', hasScript: false, updatedAt: 1 };
}

function reveal(id: string, rankingId: string, competitionId?: string) {
  return { ...documentFixture(id), behavior: { type: 'reveal', rankingId, competitionId } };
}

test('competition setup only reuses a document matching both requested IDs', async () => {
  const copied: string[] = [];
  let competition = 'cup';
  const model = createEditor({
    ...core,
    documentsList: async () => ['other', 'unbound', 'exact'].map(revealSummary),
    documentsGet: async ({ id }) => reveal(id, id === 'other' ? 'other' : 'board', id === 'unbound' ? undefined : competition),
    async copyDocumentUrl({ id }) {
      copied.push(id);
      return { ok: true };
    },
  });
  expect(await model.findOrCreate({ type: 'reveal', rankingId: 'board', competitionId: 'cup' })).toBe('found');
  expect(model.current.value?.id).toBe('exact');
  expect((await model.copyCurrentUrl()).ok).toBe(true);
  competition = 'other';
  expect((await model.copyCurrentUrl()).ok).toBe(false);
  expect(copied).toEqual(['exact']);
  expect(await model.findOrCreate({ type: 'reveal', rankingId: 'board' })).toBe('found');
  expect(model.current.value?.id).toBe('unbound');
});

test('a missing subject creates a draft without silently saving or copying an unbound URL', async () => {
  const calls: string[] = [];
  const model = createEditor({
    ...core,
    documentsList: async () => [],
    async documentsCreate({ kind }) {
      calls.push(kind);
      return reveal('starter', 'default');
    },
    documentsGet: async () => reveal('starter', 'default'),
    async copyDocumentUrl() {
      calls.push('copy');
      return { ok: true };
    },
  });
  expect(await model.findOrCreate({ type: 'reveal', rankingId: 'board', competitionId: 'final' })).toBe('draft');
  expect(model.current.value?.behavior).toEqual({ type: 'reveal', rankingId: 'board', competitionId: 'final' });
  expect((await model.copyCurrentUrl()).ok).toBe(false);
  expect(calls).toEqual(['reveal']);
});

test('a failed lookup never creates another starter', async () => {
  let creates = 0;
  const model = createEditor({
    ...core,
    documentsList: async () => [revealSummary('offline')],
    async documentsGet() { throw new Error('unavailable'); },
    async documentsCreate() {
      creates++;
      return reveal('new', 'default');
    },
  });
  expect(await model.findOrCreate({ type: 'reveal', rankingId: 'board' })).toBeNull();
  expect(model.documentsError.value).toBe('unavailable');
  expect(creates).toBe(0);
});

test('a newer list refresh wins and a mismatched document ID never becomes current', async () => {
  const older = Promise.withResolvers<ReturnType<typeof revealSummary>[]>();
  let request = 0;
  const model = createEditor({
    ...core,
    documentsList: () => ++request === 1 ? older.promise : Promise.resolve([revealSummary('B')]),
    documentsGet: async () => documentFixture('wrong'),
  });
  const pending = model.loadDocuments();
  await model.loadDocuments();
  older.resolve([revealSummary('A')]);
  await pending;
  expect(model.documents.value.map(row => row.id)).toEqual(['B']);
  expect(await model.openDocument('B')).toBe(false);
  expect(model.current.value).toBeNull();
});
