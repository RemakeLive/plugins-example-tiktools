# Gateway editor prototype

Development only. This directory is outside the plugin catalog and its packages.
Run `bun run typecheck` and `bun test experiments/gateway-editor/tests` from the repository root.
The current app retired the native document methods. The historical adapter here
is a test interface. Keep the editor unregistered until a plugin-owned persistence
and compilation path works through supported generic capabilities. The following
contract describes the earlier experiment and its integration checks.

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
