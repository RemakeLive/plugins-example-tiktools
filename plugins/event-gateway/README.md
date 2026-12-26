# TikTools Event Gateway process plugin

## Architecture

The plugin binary is a thin host adapter: the entire loopback gateway (HTTP
and WebSocket transport, bind restriction, token credentials, subscriptions,
OBS bridging and protocol contracts) lives in the project-owned
`event-gateway-engine` Prebind provider (`providers/crates/event-gateway-engine`),
consumed over bounded chunked IPC through the generated pinned client. Plugin
lifecycle calls, typed actions and domain events cross verbatim as bounded
JSON wire messages; tokens and socket state never enter this thin process,
and the server still starts only when the host Initialize call arrives.
Build and install the provider through `bun scripts/providers.ts build
event-gateway-engine` and `bun scripts/providers.ts install
event-gateway-engine` before building the plugin; `cargo test --locked
--manifest-path providers/Cargo.toml -p event-gateway-engine` runs the full
gateway suite without external servers or credentials.


This optional example plugin subscribes to the generic `DomainEvent` stream
through `events.subscribe` and exposes it locally:

- `GET http://127.0.0.1:17452/health`
- `GET http://127.0.0.1:17452/events` as authenticated NDJSON
- `ws://127.0.0.1:17452/ws` as authenticated JSON WebSocket messages
- `GET http://127.0.0.1:17452/widgets` for setup and recovery instructions
- `http://127.0.0.1:17452/widgets/cloud-overlay/#doc=<id>` for an existing publication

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

The widget page uses the gateway's own origin. The URL fragment supplies
the document ID. The gateway checks the origin and limits the widget socket
to the document's topics. Keep both the gateway and widget credentials out
of browser source URLs. Use the configured port if it differs from the default.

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
Use a local filesystem with hard-link support for atomic backup publication.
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

### Set up an OBS source for a ranking or reveal

With the gateway stopped, use the existing documents directory and the port
from gateway settings. The command prints a single loopback URL without a
token. Paste it into an OBS Browser Source, restart the gateway and refresh.
Use the exact IDs of the ranking and, for a specific reveal, the competition.
Omitting the competition selects a ranking-wide reveal.

```sh
bun scripts/widget-revisions.ts "$DATA_ROOT" setup "$PORT" ranking "$RANKING_ID" --confirm
bun scripts/widget-revisions.ts "$DATA_ROOT" setup "$PORT" reveal "$RANKING_ID" "$COMPETITION_ID" --confirm
```

Without `--confirm` setup only looks up a source. With confirmation it can
create a starter design if none exists. Existing designs keep their IDs.
If several designs match, select one using `sources`. Repair unreadable
manifests and restore missing assets before retrying. The offline check
verifies the binding and files. It cannot check the listening port or
whether a subject exists in a running host.

To copy after successful lookup on Linux with X11, use the following command.
For Wayland replace `xclip -selection clipboard` with `wl-copy`.

```sh
url=$(bun scripts/widget-revisions.ts "$DATA_ROOT" setup "$PORT" ranking "$RANKING_ID") &&
  printf '%s' "$url" | xclip -selection clipboard
```

### Edit and regenerate a private source

Run the owner tools from the plugin checkout with Bun and the trusted
TikTools compiler (tested with tools-v0.1.4). Set `TIKTOOLS_TOOLCHAIN_BIN` to
its absolute executable path. Stop all local writers and the gateway before
changing documents. Use an existing private documents directory. For a
legacy publication, make an asset backup first. Compiled assets alone cannot
recover editable source.

Create a private JSON file outside the served directory, for example:

```json
{
  "title": "Final",
  "behavior": { "type": "reveal", "rankingId": "season", "competitionId": "final" },
  "template": "<template><strong>{{ winner }}</strong></template>"
}
```

```sh
bun scripts/widget-source.ts "$DATA_ROOT" save "$DOC_ID" final.json --confirm
bun scripts/widget-source.ts "$DATA_ROOT" open "$DOC_ID" working-copy.json
# Edit the new working copy in your local editor, then save at the original ID.
bun scripts/widget-source.ts "$DATA_ROOT" save "$DOC_ID" working-copy.json --confirm
bun scripts/widget-source.ts "$DATA_ROOT" list "$DOC_ID"
bun scripts/widget-source.ts "$DATA_ROOT" repair "$DOC_ID" "$SOURCE_REVISION" --confirm
```

Save and repair compile before switching the publication. They replace the
selected local ID. Keep the same gateway port and OBS URL. Restart the gateway
and refresh the source to verify the result. Source revisions are kept under
`private-widget-sources` alongside the private asset backup directory. Keep
both private directories with your profile when moving it.

### Private Cloud revisions

The separate owner command uses the official Cloud v3 API. It accepts an
authorized owner Bearer session only through standard input. Use an existing
private session pipe in place of `owner-session` below. Never paste a session
into a command, store one in a document or give it to a widget. If a session
is unavailable, the local tools above work offline.

```sh
owner-session | bun scripts/widget-cloud.ts list
owner-session | bun scripts/widget-cloud.ts backup "$DATA_ROOT" "$DOC_ID" --confirm
owner-session | bun scripts/widget-cloud.ts list "$CLOUD_ID"
owner-session | bun scripts/widget-cloud.ts backup "$DATA_ROOT" "$DOC_ID" "$CLOUD_ID" "$CURRENT_REVISION" --confirm
owner-session | bun scripts/widget-cloud.ts download "$CLOUD_ID" "$REVISION" review.json
```

Download writes a new private file without running it. Review the template,
including scripts and subject IDs, then use the local save command on
`review.json` with the **original local ID** to restore. A revision conflict
requires reviewing the current Cloud version before retrying. To remove an
entire private Cloud document **and all its revisions**, run
`owner-session | bun scripts/widget-cloud.ts delete-all "$CLOUD_ID" --confirm`.
This leaves local sources and OBS output intact.

For retention without deleting the document, review its revision list and
run `owner-session | bun scripts/widget-cloud.ts prune "$CLOUD_ID" 3 --confirm`
to retain the newest three revisions. The server protects current, pending
and published revisions. The allowed retention count is 1–100.

### Automation alerts in OBS

Install and enable Event Gateway, then choose the gift or follow template
in Automations. Review the trigger and the **Show alert** action. Set the
document field to the ID after `#doc=` in the browser source, or leave it
blank to broadcast to every listening widget. Test with sample data before
enabling the action and trigger for live traffic.

The document runtime requests alerts alongside its behavior on subscription.
The gateway adds only `overlay.alert` and the admitted document's exact topic.
An alert displays plain text (up to 512 UTF-8 bytes) for 1–60000 ms, default
5000 ms. The latest alert replaces the previous one. A stream gap, reconnect
or publication change clears the transient message.

### Linux desktop source editor

From a trusted plugin checkout, with Bun, Python 3, PyGObject, GTK 3,
WebKitGTK 4.1 and the trusted compiler path configured as above, run

```sh
python3 scripts/widget_editor.py "$DATA_ROOT" "$PORT" "$DOC_ID"
```

Use the local Event Gateway port and the existing document ID. Edit the
private JSON source, review executable template content, then choose **Save
and publish**. Each save archives the source privately. **Load revision**
opens a snapshot for review without publishing it. **Repair output** recompiles
the selected trusted revision after confirmation and verifies the output at
the original URL. Stop Gateway before changing event access, then restart it.
**Ranking / reveal URL** finds a source by ranking and optional reveal
competition, offers to create a missing starter, and verifies the result
against the running listener before copying. Ambiguous matches fail safely. If no editable source
exists, paste a trusted source export or use the asset backup commands above.
Keep a backup before replacing an older compiled-only document. Use a single
writer per document.

**Copy OBS URL** checks the local assets before copying. **Preview published**
opens a disposable WebKit view of the published document with sample data.
It requires a running local gateway. Only open trusted documents. The preview
has no host IPC or Cloud session. Cloud operations use the separate owner session described below.

Run `node scripts/test-widget-editor.mjs` with Xvfb and the same compiler
configuration for an isolated gateway, GTK clipboard and WebKit smoke test.

The desktop checks the selected listener's manifest, JavaScript and CSS
revisions against the local publication before copying or previewing. This is
a point-in-time check. Recheck after switching listeners or profiles. Existing
clients keep their admitted event scope. **Stop Gateway before changing a
document's scope and restart it after saving** to retire those sessions.

### Installed editor and Cloud review

Version 1.1.0 stages the companion in `dist/owner`, alongside the served
`dist/widgets` tree. Use the verified installation directory as your working
directory. The editor needs the same Linux dependencies and compiler as above.
Launch with `python3 -B dist/owner/scripts/widget_editor.py "$DATA_ROOT" "$PORT" "$DOC_ID"`.
Use the plugin's writable data root for documents, outside the installation.

To opt into Cloud, supply the session from a trusted owner session helper
through stdin. Keep the session out of arguments, files and environment variables.

```sh
owner-session | python3 -B dist/owner/scripts/widget_editor.py "$DATA_ROOT" "$PORT" "$DOC_ID" --cloud-session
```

**List Cloud** loads private documents. Choose one, then **List revisions**.
Choose the expected current revision for **Back up published** or choose
**New Cloud document** to create a separate backup. Review the destination
before confirming. A conflict requires refreshing the list.

**Review restore** downloads the selected source into the editor. Check all
scripts and event subjects. Only **Save and publish** with confirmation
updates the original local ID and OBS URL. **Delete Cloud copy** asks for
confirmation before removing all remote revisions and preserves local output.
Closing the editor ends its use of the supplied session.

Cloud operations run one at a time. If the service may have committed a
backup or deletion without acknowledging it, the editor blocks further
mutations until you refresh **List Cloud**. Inspect the remote revisions
before retrying, especially when creating a new document.
