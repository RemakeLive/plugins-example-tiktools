# TikTools Event Gateway process plugin

This optional example plugin subscribes to the generic `DomainEvent` stream
through `events.subscribe` and exposes it locally:

- `GET http://127.0.0.1:17452/health`
- `GET http://127.0.0.1:17452/events` as authenticated NDJSON
- `ws://127.0.0.1:17452/ws` as authenticated JSON WebSocket messages
- `GET http://127.0.0.1:17452/widgets/follow/` as the Follow Alert OBS page
- `GET http://127.0.0.1:17452/widgets/gift/` as the Gift Alert OBS page
- `GET http://127.0.0.1:17452/widgets/chat/` as the Chat Overlay OBS page
- `GET http://127.0.0.1:17452/widgets/share/` as the Share Alert OBS page
- `GET http://127.0.0.1:17452/widgets/subscribe/` as the Subscribe Alert OBS page

The plugin owns all transport behavior. TikTools core only sends serialized
`{ "topic": "...", "data": ... }` envelopes through the plugin protocol.

The bind address is loopback-only. Remote/LAN binding is rejected explicitly;
the gateway's own loopback origins are allowed automatically and other browser
origins must be listed in `allowedOrigins`. The first start generates separate
`token` and `widgetToken` credentials in the plugin's settings file. HTTP event
clients use `Authorization: Bearer <token>`; query-string credentials are
rejected. Full-access `/ws` clients send:

```json
{"type":"auth","token":"..."}
{"type":"subscribe","topics":["live.*","plugin.*"]}
```

Build the executable and place it beside `plugin.json` under the package
directory:

```bash
cargo build --release --locked --manifest-path plugins/event-gateway/Cargo.toml
```

Disabling or uninstalling the plugin stops its process and removes this
gateway. Its listeners run only while the plugin is enabled.

## Widget pages

`/widgets/<kind>/` serves the OBS widgets (follow, gift, chat, share,
subscribe, likes, ranking and cloud-overlay) when their assets are present.
Build the browser runtime from the root of this repository. The production
build uses a single Vue runtime and local assets for every supported URL.

```sh
bun install --frozen-lockfile
bun run test
bun run widgets
```

For browser tests, install Chromium and build the test-only event hook.
The gateway suite also builds and starts the Rust process.

```sh
VITE_TIKTOOLS_WIDGET_TEST_HOOK=1 bun run widgets
bunx playwright test -c src/widgets/playwright.config.ts
bunx playwright test -c src/widgets/playwright.gateway.config.ts
```

Run `bun scripts/build-widgets.ts --stage` here before manual packaging.
This creates a production bundle in the package's generated `dist/widgets`
directory, including the legacy source paths. Keep user documents outside
that directory. The catalog release command runs this step automatically
when the Gateway is selected.

From the TikTools checkout, select this repository with
`TIKTOOLS_PLUGINS_REPO` when it is not a sibling. Run
`bun scripts/task.ts plugins --plugin event-gateway` to package the staged
assets, or `bun scripts/task.ts prepare-plugins` for
development. Keep the test hook unset for packaging. Saved documents and
the local preview remain in the host. Event types in
`src/automation/contracts/generated` and identity helpers in `src/shared`
were imported from TikTools revision `77ff502a7`. Refresh these copies
and check the event parsing tests when the host contract changes.

The gateway probes `<executable-dir>/widgets/` then
`<executable-dir>/dist/widgets/`; the `widgetsDir` setting overrides both.
Without assets the widget routes answer 404 and the event APIs keep working.

Widget page files carry no secrets, so they stay unauthenticated (loopback-only,
behind the standard origin check like `/health`). The widget token travels in
the page URL fragment (`#token=...`), which browsers never send to the
server; see the TikTools Widgets settings page, which builds the full OBS
URL including the fragment from the gateway port and the scoped `widgetToken`.
The widget client authenticates to `/ws/widgets`, which accepts only that
credential and the explicit widget topic allowlist. The full gateway `token`
belongs to `/events` and `/ws`; do not put it in an OBS browser-source URL.

## Overlays editor integration draft

The proposed package keeps the process id `tiktools.event-gateway`, executable,
loopback configuration and existing `widgets/` tree. The schema 3 webview
page `overlays` loads `ui/index.html` through the standard isolated SFC
stager. Keep the UI outside the public widget directory. The catalog can
recommend this package first and show its details without installing it.
Only an explicit installation should contribute a page.

### Document storage

The manifest requests `widgets.documents` in both permissions and capabilities.
[TikTools #480](https://github.com/RemakeLive/TikTools-app/pull/480) at
`de5d6ed` implements seven native methods. The experimental adapter in
[SDK #10](https://github.com/RemakeLive/tiktools-plugin-sdk/pull/10) at
`a3164f1` exposes those methods. Signed integration and the complete
migration remain release blockers.

The host writes compiled files under
`$TIKTOOLS_PLUGIN_DATA_DIR/tiktools.event-gateway/documents`. For the existing
`/widgets/cloud-overlay/#doc=<id>` URL, the Gateway resolves only the
corresponding JSON, JS and CSS files under the documents route. WebSocket
topic selection reads the same manifest. Static assets stay in the bundle.
Older hosts use the bundle's document directory while the private directory
is absent. Once the private directory exists, a missing file returns 404
even if an older copy remains in the bundle. The host must regenerate the
whole set of saved documents when migrating.

### Required host support

This draft requires the proposed `PluginBroker.overlaysV1` interface in
[`ui/src/bridge.ts`](ui/src/bridge.ts). SDK 4.4.8 lacks it. The page displays
a compatibility message if any of the first seven methods below are missing.
Preview and cloud backup are independently optional. Each stays disabled
with a localized explanation until the broker exposes that method. The host
must verify the installed package identity, integrity and grant before
dispatch, deny other callers, and validate each payload. Keep existing
authorization and confirmation checks. Do not expose a general RPC bridge,
credentials, raw settings or clipboard contents.

| overlaysV1 method | Input | Response |
| --- | --- | --- |
| status | No arguments | Existing state, port and sanitized error |
| documentsList | No arguments | Existing document summaries |
| documentsGet | id | Existing document |
| documentsCreate | kind | New document |
| documentsSave | Optional id, title, behavior, template | id, diagnostics, css, updatedAt |
| documentsDelete | id | { ok } |
| copyDocumentUrl | id | Host copies the URL and returns ok |
| previewDocument (optional) | id | { ok } after opening an isolated preview of the saved document with demo samples |
| backupDocument (optional) | document containing title, behavior, template | id, revision |

Each method takes one object unless noted. The host maps status, document
management and clipboard operations to their existing `widgets.*` counterparts.
Map `backupDocument` to `bundles.overlays.create` with explicit user consent.
The new `previewDocument` method requires a host implementation. All methods
return promises. The host must sanitize errors before returning them.

Keep existing data in place and preserve document IDs and served paths on
upgrade. Resolve preview destinations from validated saved IDs in the host.
Never evaluate a saved template in the editor. The plugin CSP and sandbox
remain unchanged. Do not start a listener on the editor's behalf.

### Integration gates

Before enabling the page, pin a compatible SDK and minimum app version,
stage the process plus SFC and widget assets, and run the following checks.

1. A clean profile has no feature routes, navigation, demo, widget files,
   editor strings or Gateway listener. Opening catalog details changes none
   of these.
2. An explicitly installed, verified package supplies one localized page.
   An old document opens, saves under the same id and previews in isolation.
   Existing OBS document links and supported static paths still work.
3. Removing the package removes the page and listener. Reinstallation can
   still open the same document. An unverified package has no bridge access.

### Publication and rollback

Keep the host and Gateway on compatible versions. Stage the updated
Gateway and its matching browser runtime first. Before switching readers,
pause edits, preserve the document database and previous publication, then
regenerate and verify the complete private set from the current saved
sources. A partial directory is unsafe for cutover because it takes
precedence for every ID. Verify the same OBS URLs, assets and expected
events for existing, edited and newly created IDs before resuming edits.

The Gateway labels each manifest response with
`X-TikTools-Manifest-Revision` and its document subscription acknowledgment
with `manifestRevision`. Both identify the JSON bytes used for that read.
On connection or reconnection the runtime requires matching markers and
all requested topics. Older servers omit both markers. If the document
changed, refresh the original browser source in OBS to load it again.
Refresh previously loaded sources when deploying this runtime. The marker
does not track edits to JS or CSS alone or push changes to open sockets.

After private publication, rolling back the Gateway alone to a bundle-only
version is unsupported. It can show stale content or lose access to new
IDs even when its health check passes. Prefer a rollback version that
reads the same private publication. If a legacy version is required,
stop the Gateway and edits, preserve current sources and use a compatible
host's controlled restore to regenerate the **current** complete bundle
publication with the same IDs and deletions. Never modify a signed package
in place. If a supported restore is unavailable, retain the compatible
reader. Verify the same source URLs and event delivery before resuming.
Regenerate the private set before upgrading again after any legacy edits.
