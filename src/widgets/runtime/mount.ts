/**
 * Single-bundle boot for widget documents.
 *
 * The OBS URL fragment carries only `#doc=<id>` — no credential ever
 * enters the page. The host wrote the manifest (`documents/{id}.json`),
 * the compiled component (`{id}.js`) and the compiled stylesheet
 * (`{id}.css`) next to this bundle when the document was saved. Boot
 * fetches the manifest, validates the behavior config, injects the
 * stylesheet and mounts the behavior host, which connects the gateway
 * stream (same-origin pages authenticate by Origin) before importing the
 * component module; its bare `vue` import resolves through the page
 * importmap. Preview mode (`#demo=1`) needs no gateway connection:
 * samples drive the behavior.
 */
import { createApp, h } from 'vue';
import WidgetHost from './WidgetHost.vue';
import type { WidgetManifest } from './document.ts';
import { DOC_ID, readManifest } from './manifest.ts';

export function isPreviewHash(hash: string): boolean {
  const demo = new URLSearchParams(hash.replace(/^#/, '')).get('demo');
  return demo !== null && demo !== '';
}

function fail(message: string): void {
  const app = document.querySelector('#app');
  if (app) app.textContent = message;
}

export async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const id = params.get('doc') ?? '';
  if (!DOC_ID.test(id)) {
    fail('TikTools widget: missing document id in URL');
    return;
  }
  let manifest: WidgetManifest | null = null;
  let manifestRevision: string | undefined;
  let jsPrefix = '';
  let cssPrefix = '';
  try {
    const response = await fetch(`documents/${id}.json`, { cache: 'no-store' });
    if (response.ok) {
      manifest = readManifest(await response.json(), id);
      manifestRevision = response.headers.get('X-TikTools-Manifest-Revision') ?? undefined;
      const js = response.headers.get('X-TikTools-JS-Revision');
      const css = response.headers.get('X-TikTools-CSS-Revision');
      if (js !== null || css !== null) {
        if (!js || !css || !/^[a-f0-9]{64}$/.test(js) || !/^[a-f0-9]{64}$/.test(css)) {
          throw new Error('Invalid document asset revisions');
        }
        jsPrefix = js + '/';
        cssPrefix = css + '/';
      }
    }
  } catch {
    manifest = null;
  }
  if (!manifest) {
    fail('TikTools widget: document not found. Restore the original document and assets in Event Gateway, then refresh this source.');
    return;
  }

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL(`documents/${cssPrefix}${manifest.css}`, window.location.href).href;
  if (cssPrefix) {
    const loaded = new Promise<boolean>(resolve => {
      link.onload = () => resolve(true);
      link.onerror = () => resolve(false);
    });
    document.head.append(link);
    if (!await loaded) {
      fail('Widget stylesheet unavailable. Refresh this browser source in OBS using its original URL.');
      return;
    }
  } else {
    document.head.append(link);
  }

  const componentUrl = new URL(`documents/${jsPrefix}${manifest.js}`, window.location.href).href;

  const mode = isPreviewHash(window.location.hash) ? 'preview' : 'live';
  createApp({
    render: () => h(WidgetHost, { componentUrl, behavior: manifest.behavior, docId: id, manifestRevision, mode }),
  }).mount('#app');
  reportHeightToParent();
}

/**
 * Reports the rendered widget height to the embedding page (the
 * editor's scripted preview iframe) so it can size the frame to the
 * content instead of showing scrollbars. The payload is a number
 * only; receivers must validate origin/source themselves. Top-level
 * OBS loads ignore it (parent is this window).
 */
function reportHeightToParent(): void {
  const host = document.querySelector('.widget-host');
  if (!host || !('ResizeObserver' in window)) return;
  let scheduled = false;
  const report = (): void => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const height = Math.ceil(host.getBoundingClientRect().height);
      if (height > 0) {
        window.parent.postMessage({ type: 'tiktools:widget-resize', height }, '*');
      }
    });
  };
  new ResizeObserver(report).observe(host);
  report();
}
