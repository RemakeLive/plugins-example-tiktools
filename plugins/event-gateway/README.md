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
preview are outside this process package. Event types in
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

## Document compatibility

The shipped manifest remains process-only with `events.subscribe`. The
[editor prototype](../../experiments/gateway-editor/README.md) is excluded
from packages. Current TikTools builds do not provide its document broker.
The reader supports existing publications; it does not create, migrate or
delete documents.

A compatible publisher can place compiled files under
`$TIKTOOLS_PLUGIN_DATA_DIR/tiktools.event-gateway/documents`. For the existing
`/widgets/cloud-overlay/#doc=<id>` URL, the Gateway resolves only the
corresponding JSON, JS and CSS files under the documents route. WebSocket
topic selection reads the same manifest. Static assets stay in the bundle.
Older hosts use the bundle's document directory while the private directory
is absent. Once the private directory exists, a missing file returns 404
even if an older copy remains in the bundle. The host must regenerate the
whole set of saved documents when migrating.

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
Refresh previously loaded sources when deploying this runtime. The Gateway also snapshots JS and CSS digests in
`X-TikTools-JS-Revision` and `X-TikTools-CSS-Revision`. The runtime requests
each artifact at `documents/<digest>/<filename>`. Changed bytes return 404
instead of running a replacement under the previous subscription. Publish
complete sets together. There is no live update of already loaded modules.
The client buffers up to 256 events while confirming a document subscription.
A mismatch discards the buffer. Overflow reconnects without replay.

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

### Recover a local browser source

From the plugin repository, stop the gateway and any editor before changing
files. Use the private plugin data root containing
`tiktools.event-gateway/documents`. Keep this root outside the served bundle.
Only use your own trusted local files. A revision includes executable JavaScript.
Back up while the source still works and keep the returned revision ID.

```sh
bun scripts/widget-revisions.ts "$DATA_ROOT" sources ranking "$RANKING_ID"
bun scripts/widget-revisions.ts "$DATA_ROOT" sources reveal "$RANKING_ID" "$COMPETITION_ID"
bun scripts/widget-revisions.ts "$DATA_ROOT" check "$DOC_ID"
bun scripts/widget-revisions.ts "$DATA_ROOT" backup "$DOC_ID"
bun scripts/widget-revisions.ts "$DATA_ROOT" list "$DOC_ID"
bun scripts/widget-revisions.ts "$DATA_ROOT" restore "$DOC_ID" "$REVISION" --confirm
bun scripts/widget-revisions.ts "$DATA_ROOT" delete "$DOC_ID" "$REVISION" --confirm
```

Use the returned source path with your configured loopback gateway origin.
Lookup uses the manifest even when output is missing. Run `check` separately to verify the files.

Restore writes new assets before replacing the manifest at the original ID.
Restart the gateway and refresh the original browser source in OBS. Check
the subject and a real event. Existing asset files are retained because
other documents may share them. Deleting a revision removes only that backup.
The tool requires an existing documents directory to avoid hiding a legacy
bundle. It cannot regenerate a lost template without a backup. These are
local output snapshots, separate from Cloud source revisions.
