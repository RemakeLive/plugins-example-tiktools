import { expect, test } from 'bun:test';
import { createEditor } from './editor.ts';
import { editorBridge, type OverlaysV1 } from './bridge.ts';
import { stringsFor } from './messages.ts';
import { widgetKinds } from './overlay-host.ts';

test('each locale covers all eight existing widget kinds', () => {
  const titles = new Set<string>();
  for (const locale of ['en', 'es', 'fr', 'pt-BR', 'zh-CN', 'ja']) {
    const t = stringsFor(locale);
    titles.add(t.editor.save);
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
    ...fixture,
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
  const model = createEditor(client);
  expect(await model.openDocument(saved.id)).toBe(true);
  model.current.value!.title = 'New name';
  expect(await model.saveCurrent()).toBe(true);
  expect((await model.copyCurrentUrl()).ok).toBe(true);
  expect(requests).toEqual([
    ['documentsGet', { id: saved.id }],
    ['documentsSave', { ...saved, title: 'New name' }],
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

test('the seven-method host foundation cannot enable a partial editor', () => {
  const { previewDocument, backupDocument, ...foundation } = fixture;
  expect(editorBridge({ overlaysV1: foundation })).toBeNull();
  expect(editorBridge({ overlaysV1: { ...foundation, previewDocument } })).toBeNull();
  expect(editorBridge({ overlaysV1: { ...foundation, backupDocument } })).toBeNull();
});
