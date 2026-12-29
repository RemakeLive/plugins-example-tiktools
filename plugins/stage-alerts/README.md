# Stage Alerts

Install the reviewed `tiktools.stage-alerts` package through Plugins, enable
it and open Stage Alerts. Choose a document ID, event, accent, motion, label
and optional sound. Save the document and keep the page open. The standalone
WebView build also works on localhost for synthetic preview, with browser-local
settings. It cannot contact a host from an arbitrary page.

On desktop and in the standalone editor, **New project** starts a separate
draft. Changing an existing ID and saving creates a copy, leaving the original
available. Save or revert edits before switching with **Projects**. The open
saved project receives matching actions. A new target starts listening after
its first save. On reopen, the last saved project is selected. In a browser
host that supplies documents through the SDK, the host owns project selection.

The editor reads older single-scene settings. It keeps the last saved scene
in `scene` and the other documents in `projects`. Back up both before a
downgrade. Combined storage is limited to 512 KiB including JSON framing.
Export important drafts before closing or switching editors. Save checks for
changes since opening, but two simultaneous saves cannot be locked across
windows. Use one editor at a time.

In Automations choose the gift, follow, chat or ranking winner template and enter the same
document ID. The action owns the message and duration for automations.
The preview message and seconds are sample inputs. A test can be run with
a synthetic LIVE event using the isolated host test below. The normal host
dry-run never executes a guest. A successful action means the event was
published, not that a page acknowledged it. An open page skips other targets.
Closing a page stops playback. Disabled plugins leave existing rules in place.

## Contract

Saved TikTok rules can retain their historical gift, follow, chat, emote chat,
like, share, join and subscription triggers. Stage requires the native provider
stamp on those inputs and applies the same SDK display checks as for current
LIVE events. Historical `tiktok.subscribe` and member joins with action 3 map
to `live.subscription`. Existing filters and captures stay in the host.

New templates display the viewer nickname when available. Previously saved
`{{ event.user.uniqueId }}` fields still request the identifier. To switch a
saved action to the display name, use `{{ event.user.nickname }}`.

The manifest is the source of actions, triggers, fields, localized templates
and the output event. The guest resolves the declared viewer, gift and chat
display paths once using the SDK projection. Browser hosts can call the same pure `projectStageAction(config, event)`
function to validate a preview without executing a guest. Gift messages support
`{{ event.data.repeatCount }}`. The `{{ match.gift }}` shortcut only accepts a
capture identical to the projected gift name. Other captures, globals and
undeclared fields are rejected. Omitting the target selects `main`, while an
explicitly empty ID is invalid. The guest publishes only the kind, text,
document, duration and event ID through `overlay.alert`. No network, filesystem,
input hooks, native addons or account access are required. Never treat chat
or saved settings as markup, component source or host commands.

The plugin owns the portable 3D card in `shared/Alert.vue`. The WebView
precompiles this reviewed component at build time. The `@tiktools/stage-alerts/visual`
entry exports `createDisplay` and `alertStyles` for fixed browser displays and
`alertProject(settings, kind, label)` for the editable Stage Engine document.
The latter embeds just the selected mesh from the pinned Stage Gifts release.
Local artwork overrides the built-in object on fixed displays. It stays in
the local asset store and is never injected into editable source. A static
symbol appears if WebGL 2 or decompression is unavailable. Hosts must call
`clear()` on teardown and treat user-authored components as sandbox-only.

The shared package contains the manifest and typed display adapter. The
demo consumes it without the guest. The renderer uses Stage Engine's validated
scene, Director, layer clock and motion tracks. The reviewed layers support text, a badge and a local static PNG up to
8 KiB and 256 × 256 pixels. Choose image size and placement per rule.
The browser owns the optional short audio cue and its volume. Ranking alerts
use the selected entry's ID and score from `competition.winner.selected`.
The editor reads previous settings and saves version 2. Export JSON includes
the artwork. Import it as a draft with the same document ID, then save to
replace the active scene. Keep a backup before upgrading.

## Local checks and release assets

From this repository root with the pinned Bun and Chromium installed, run

```sh
bun install --frozen-lockfile
bun run build:stage-api
bun run e2e:stage
bun test plugins/stage-alerts/tests
bunx tsc -p plugins/stage-alerts
tiktools-plugin validate plugins/stage-alerts
tiktools-plugin pack plugins/stage-alerts --out-dir dist/plugins
python3 plugins/stage-alerts/tests/host.py /path/to/tiktools dist/plugins/tiktools.stage-alerts-0.7.3.plugin
# Linux with dbus-run-session, xvfb-run, xdotool and xclip
python3 plugins/stage-alerts/tests/host.py /path/to/tiktools dist/plugins/tiktools.stage-alerts-0.7.3.plugin --desktop /path/to/remakelive-studio
# Linux with dbus-run-session, xvfb-run, xdotool, at-spi2-core, PyGObject and the Atspi 2.0 typelib
/usr/bin/python3 plugins/stage-alerts/tests/host.py /path/to/tiktools dist/plugins/tiktools.stage-alerts-0.7.3.plugin --desktop /path/to/remakelive-studio --inline
bun plugins/stage-alerts/tests/recovery.ts /path/to/minimal-cloud /path/to/minimal-cloud-cli
(cd plugins/stage-alerts && bun pm pack --destination ../../dist/plugins)
```

The optional desktop test launches a disposable copy of the Linux portable executable with a small main-window test page and the packaged plugin WebView. It compares the visible text in a private Xvfb clipboard before and after a synthetic gift.
With `--inline` the test launches the original portable app in English inside
a fresh Xvfb and D-Bus session. It follows the Stage Alerts sidebar link,
plays a preview, edits the document ID, saves, navigates away and reopens
the editor. It checks the restored ID and the live automation result through
the WebView accessibility tree. Use a trusted package and a matching CLI.
The IPC smoke test accepts an unsigned fixture only in its disposable home.
The recovery test uses a disposable SQLite store on loopback. The browser
package and plugin are separate GitHub release assets.

## Owner recovery

Pass JSON from `tiktools --json plugin settings get tiktools.stage-alerts` to
`bun scripts/stage-document.ts export RECORD LOCAL_ID [ASSET_DIR]` after saving. The local ID selects any saved project, including an inactive one. Use its
document in the native minimal-cloud client's revision-checked put operation.
For recovery, feed the selected get result to
`bun scripts/stage-document.ts restore RECORD LOCAL_ID [ASSET_DIR]`. Review the returned
settings, then open that project in the editor and import the restored JSON as a draft. Verify the ID before saving.
The adapter never selects an account or changes a browser URL. It rejects
mismatched identities, unsupported components and hash mismatches.
For scenes with images, supply an existing private directory as ASSET_DIR in
both commands. Export writes PNGs named by SHA-256 and never overwrites an
existing file. Back up that directory separately. Only the hashes travel to
the backend, so recovery requires the original bytes. See the RemakeLive Studio minimal-cloud
README for native backup, revision checks, confirmation and restore.

### Web target

Only the packaged editor and Stage Engine run in the browser. The web host
provides session settings, receives explicit previews and saves, and handles
document export on a user gesture. Select **Listen during demo playback** per
event to include it in automatic playback. Manual previews work even when that
event is disabled. The host plays the optional cue once at the chosen level.
The landing page receives display fields only. Local images stay in the editor
and the exported JSON.

### Browser document interchange

Use `stageDocument(settings)` from `@tiktools/stage-alerts` to produce the same
`overlay/v1` document used by the native adapter. Keep the cloud revision
outside the document and check it on every save. Use
`restoreStageDocument(document, localId)` to open it under its original ID.
These helpers reject local artwork. Open those projects with the native
adapter and its asset store to preserve the images. The host chooses when
to activate playback and never needs to store a session or URL in the scene.

### Custom host

Import `stageApi` from `@tiktools/stage-alerts` and call
`stageApi.serve(port, handlers)` on a private channel. Bind only supported
commands. Use `host.emit('alert', alert)` for incoming events and dispose
the host when its view closes. The package provides TypeScript declarations
and maps to the shared contract. Build them with `bun run build:stage-api`.
