// Proposed optional surface on the host-provided PluginBroker. SDK 4.4.8
// does not expose it. Only the verified, granted Gateway page may receive it.
import type { WidgetDocument, WidgetDocumentSummary, WidgetDiagnostic } from './editor.ts';
import type { WidgetKind, GatewayStatus } from './overlay-host.ts';

type Source = Pick<WidgetDocument, 'title' | 'template' | 'behavior'>;
type DocumentId = { id: string };
type Result = { ok: boolean };

export interface OverlaysV1 {
  status(): Promise<GatewayStatus>;
  documentsList(): Promise<WidgetDocumentSummary[]>;
  documentsGet(input: DocumentId): Promise<WidgetDocument>;
  documentsCreate(input: { kind: WidgetKind }): Promise<WidgetDocument>;
  documentsSave(input: Source & { id?: string }): Promise<{
    id: string; diagnostics: WidgetDiagnostic[]; css: string; updatedAt: number;
  }>;
  documentsDelete(input: DocumentId): Promise<Result>;
  copyDocumentUrl(input: DocumentId): Promise<Result>;
  previewDocument?(input: DocumentId): Promise<Result>;
  backupDocument?(input: { document: Source }): Promise<{ id: string; revision: number }>;
}

const coreMethods = [
  'status', 'documentsList', 'documentsGet', 'documentsCreate', 'documentsSave',
  'documentsDelete', 'copyDocumentUrl',
] as const;

export function editorBridge(broker: object): OverlaysV1 | null {
  const api = (broker as { overlaysV1?: OverlaysV1 }).overlaysV1;
  if (!api || !coreMethods.every(name => typeof api[name] === 'function')) return null;
  return api;
}

export function optionalActions(client: OverlaysV1 | null) {
  return {
    preview: typeof client?.previewDocument === 'function',
    backup: typeof client?.backupDocument === 'function',
  };
}
