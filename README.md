# RemakeLive Studio plugins

Example and first-party plugins for [RemakeLive Studio](https://github.com/RemakeLive/remakelive-studio),
extracted from the RemakeLive Studio repository with their history. Each directory under
`plugins/` is an independent plugin package; RemakeLive Studio itself builds, runs and
ships without any of them, and installs them like any other plugin (registry,
`.plugin` file, or development staging).

| Directory | Plugin id | Runtime | Notes |
| --- | --- | --- | --- |
| `plugins/sonicboom` | `sonicboom.server` | process + WebView UI | SonicBoom TTS: Rust backend (`backend/`), no-build Vue UI (`ui/`), UI-confined shared TS policy (`ui/src/shared/`) |
| `plugins/tts` | `tts` | process | CLI-first local TTS embedded directly in the plugin; no server, HTTP, WebSocket, or auth |
| `plugins/audio-process` | `audio.play.process` | process | Minimal Rust process plugin |
| `plugins/moderation` | `moderation` | process | Neural chat moderation for LIVE providers |
| `plugins/textintel` | `textintel` | process | Pre-filter event processor (local text intelligence) |
| `plugins/hotkeys` | `hotkeys` | napi-vm | Global hotkeys through the `rdev-node` native addon |
| `plugins/sonora` | `sonora` | process | Sonora music player: search and play, play, pause, next, previous |
| `plugins/minecraft-server` | `minecraft.server` | declarative | Minecraft server actions |
| `plugins/peak-game` | `peak.game` | declarative | PEAK game integration |
| `plugins/repo-game` | `repo.game` | declarative | R.E.P.O. game integration |

The [browser inference package](browser-inference/) reuses the desktop TTS and moderation model files with ONNX Runtime Web.

`examples/` holds sample rule profiles and templates for these plugins, plus
`sonicboom-server-declarative`, the earlier manifest-only SonicBoom package kept
for reference (same id as `plugins/sonicboom`, so it is not staged).

Plugin ids, action ids, versions and settings are unchanged from the
RemakeLive Studio tree they came from, so existing installations and saved settings keep
working. Manifest repository URLs now point to this repository.

## Manifest localization and automation templates

Visible action and template text follows RemakeLive Studio's
`{ "default": "...", "i18key": "plugin.scoped.key" }` contract, with translated
values in the manifest `translations` map. The first-party manifests currently carry
English, Spanish, French and Portuguese; Japanese and Chinese entries should
not be added or claimed without a native/CJK review. Keep action ids, field
keys, option values and automation placeholders untranslated.

Manifest `templates` are the preferred distribution path for ready-made rules:
RemakeLive Studio validates and namespaces them as `<pluginId>/<templateId>` and merges
them into the automation template gallery while the plugin is installed,
enabled and available. They do not become user-owned template copies, and
they disappear from the next snapshot when the plugin is disabled or
uninstalled.

## Build and test

```bash
bun install --frozen-lockfile
bun run typecheck            # plugin UI TypeScript + hotkeys guest
bun run test                 # TypeScript unit tests
cargo test --workspace --locked
bun run check               # manifest ids / versions / CSP metas
bun run e2e:sonicboom        # install-time compiled UI; install Playwright Chromium first
bun run test:local           # everything above in one run; no Docker, no external services
```

Rust plugins depend only on the public `tiktools-plugin-sdk` / `tiktools-plugin-api`
crates, pinned to a standalone SDK revision in the root `Cargo.toml`. The plugin UI
uses the host-provided `@tiktools/plugin-ui` broker client. The runtime is never
vendored or bundled here: the installer rewrites those imports to RemakeLive Studio's
trusted host modules. The catalog uses the same immutable SDK archives as RemakeLive Studio
for development. Pin SDK, UI and host archives to matching GitHub Releases, verify
their SHA-256 checksums and regenerate `bun.lock`. Restore the manifest and lockfile
together to roll back. Submit changes to each dependency's own repository.
Only when upstream access or contribution is impossible may a reviewed exception
allow an original compressed archive with a documented source, reason and digest.
Local patches and unpacked dependency copies are prohibited.

## Developing with RemakeLive Studio

The sibling paths below are optional local-development examples, not CI
requirements. This repository's workflow checks out only this repository and
uses the Git-pinned Rust SDK and type-only UI declarations. RemakeLive Studio's normal CI checks
its host/runtime fixtures without cloning these integration sources. Custom
locations work through `TIKTOOLS_PLUGINS_REPO` (host to plugins) and
`TIKTOOLS_APP_DIR` (plugin tooling to host); absolute paths avoid any dependence
on a particular folder layout. Real cross-repository browser interop is an
optional extra check, not a standalone-build prerequisite.

For automatic local discovery, place the checkouts side by side:

```text
workspace/
├── remakelive-studio/
└── remakelive-studio-plugins/
```

Install this repository's dependencies first with `bun install --frozen-lockfile`.
`TIKTOOLS_PLUGINS_REPO=../remakelive-studio-plugins bun run start` in RemakeLive Studio builds supported backend packages here and
stages them under RemakeLive Studio's generated `.dev-plugins`. The three Vue plugin
UIs are no-build packages: RemakeLive Studio compiles their `.vue` and TypeScript UI
modules while staging or installing them, so this repository has no Vite UI
build step.
(loaded through `TIKTOOLS_DEV_PLUGINS_DIR`). A failed package is reported and
skipped without blocking the app. Each preparation clears the generated root,
so deleted or failed packages cannot remain active from an earlier run. Point at
another checkout with `TIKTOOLS_PLUGINS_REPO=/path/to/remakelive-studio-plugins`,
or disable with `TIKTOOLS_PLUGINS_REPO=off`. `TIKTOOLS_SKIP_DEV_PLUGINS=1`
skips preparation entirely. RemakeLive Studio's `bun run dev` also skips it.
To prepare packages without starting the desktop, or create distributable archives:

```bash
# from the RemakeLive Studio checkout
bun scripts/task.ts prepare-plugins
bun scripts/task.ts plugins --all            # or --plugin sonora
bun scripts/task.ts plugins --plugin sonicboom --debug
```

Archives go to RemakeLive Studio's `dist/plugins/` by default; use `--out /path/to/output`
to choose another directory. `--plugin` accepts a directory name or manifest id.
The packager supports SonicBoom's `backend/Cargo.toml` layout. Webview UI
sources are packaged directly and compiled by the installer or development
staging pipeline. Native/process archives are target-specific;
declarative archives are target-independent. `examples/sonicboom-server-declarative`
is reference material with a duplicate id and is deliberately excluded.

The [Overlay SDK](https://github.com/RemakeLive/remakelive-studio-plugin-sdk/tree/overlay-sdk-v0.1.2/overlay-sdk)
consumes read-only events from the desktop CLI. Run `bun x --no-install tiktools-overlay --demo`
or `tiktools api events --topics live.event | bun x --no-install tiktools-overlay --stdin`
and open the private URL on the same machine. Never share it.

`bun run widgets` builds standalone renderers in `dist/widgets`. In a trusted WebView,
dispatch canonical events as `tiktools:overlay`. For a separate loopback renderer,
allow its exact origin as the final proxy argument, then supply the encoded private
URL in the renderer fragment as `#doc=ID&source=ENCODED_URL`. The proxy capability
rotates on restart. The renderer removes the capability from the address bar.
Reopen the original full private URL when reconnecting a renderer.

### Recover a standalone widget

Select the existing owner directory, with its `documents/` subdirectory, or
create both directories for new widgets. Keep this directory outside
`dist/widgets` so a rebuild preserves its contents. The optional loopback server
mounts the published documents and keeps the revision and source directories
private. Only mount widget code you trust. Keep the same port when restarting.

```bash
bun run widgets
bun scripts/serve-widgets.ts --owner-dir "$owner" --port 18789
```

In a second terminal, setup reuses an exact subject binding or creates one after
confirmation. Copy the printed URL from stdout into a browser or WebView. Add
`&demo=1` for fictional preview data. Live ranking and competition reveal can receive scoped snapshots from a
trusted WebView host or the opt-in native CLI stream below.

```bash
bun scripts/widget-revisions.ts "$owner" setup 18789 ranking "$ranking_id" --confirm
bun scripts/widget-revisions.ts "$owner" setup 18789 reveal "$ranking_id" "$competition_id" --confirm
```

Use the ID after `#doc=` as `$document_id` below. Back up a complete publication
while it is healthy and save the printed revision ID. Use `check` with that
revision to diagnose missing or changed output. `read` exports a private copy
of the archived manifest and assets to a new file in the owner directory. `restore` publishes the
selected revision under the same document ID. Refresh the original browser
URL after restore. Delete a selected revision only after checking that it is
no longer needed.

```bash
bun scripts/widget-revisions.ts "$owner" backup "$document_id"
bun scripts/widget-revisions.ts "$owner" list "$document_id"
bun scripts/widget-revisions.ts "$owner" read "$document_id" "$revision" "$owner/review.json"
bun scripts/widget-revisions.ts "$owner" check "$document_id" "$revision"
bun scripts/widget-revisions.ts "$owner" restore "$document_id" "$revision" --confirm
bun scripts/widget-revisions.ts "$owner" delete "$document_id" "$revision" --confirm
```

If the generated snapshot is unavailable and a private source revision exists,
use `widget-source.ts "$owner" repair "$document_id" "$source_revision" --confirm`
with the trusted compiler selected via `TIKTOOLS_TOOLCHAIN_BIN`.

These revisions are local to the selected owner directory. The [minimal Cloud
API](https://github.com/RemakeLive/RemakeBackend/tree/a1f9daa8903e1c482399cb72e758e5cb8731ce63/minimal)
currently stores preferences, plugin selections, variables, notes and tasks.
A Cloud overlay document contract and native editor integration are tracked in
[RemakeLive Studio #541](https://github.com/RemakeLive/remakelive-studio/issues/541).

### Use native ranking and competition snapshots

Create a ranking widget or a reveal bound to one specific competition. With
the native RemakeLive Studio desktop or IPC host running in the owner's profile, start
the standalone server explicitly and pipe its native events:

```bash
tiktools api events --topics ranking.updated,competition.result |
  bun scripts/serve-widgets.ts --owner-dir "$owner" --port 18789 --snapshot-doc "$document_id"
```

Open or copy the printed private URL. In an X11 session, append
`| { IFS= read -r url && printf '%s' "$url" | xclip -selection clipboard; }`
to copy it directly to the native clipboard. Paste the full private URL into
the browser source. The renderer removes the capability from its visible
address before loading the widget template. Reopen the configured full URL
after navigation. Each server restart creates a new capability. The selected
document ID and canonical URL path survive widget restoration.

The server exposes one read-only loopback snapshot endpoint for the explicit
document. Ranking payloads contain up to 100 display rows. Reveal payloads
contain only the committed winner. A gap clears the last snapshot, and the
capability stops serving snapshots when the input closes or the document
binding changes. The renderer has no native IPC or mutation capability.
Keep the private URL local to the owner. This standalone workflow does not
use the desktop package broker. Optional native editor installation and
packaging are tracked in [RemakeLive Studio #541](https://github.com/RemakeLive/remakelive-studio/issues/541).

To reproduce native acceptance, build the app CLI at
`2474311ed8faf4d07d1a9ca3d7204b8d47d8c5bd`, build the production widgets,
and run `node src/widgets/tests/native-snapshots.mjs /absolute/path/to/tiktools`
from this checkout. It starts a disposable IPC profile with no account and
uses the native ranking and competition commands. Set `WIDGET_TEST_XCLIP`
to an absolute `xclip` path within an isolated X11 session to verify native
clipboard copy and open the copied URL in headed Chromium.

### Developing against a local RemakeLive Studio checkout

Make SDK changes in the SDK repository first. After they land, update both
workspace pins and their lockfiles together. Use the same revision for
provider builds and consumer tests.

The SonicBoom host/plugin interop suite (`plugins/sonicboom/ui/tests/interop.spec.ts`)
bundles the real RemakeLive Studio WebView host shim; it runs when `TIKTOOLS_APP_DIR`
(or a sibling `remakelive-studio` checkout) is present and is
skipped otherwise. For a custom checkout path:

```bash
TIKTOOLS_APP_DIR=/path/to/remakelive-studio bun run e2e:sonicboom
```

Run host commands such as `bun scripts/task.ts prepare-plugins` in RemakeLive Studio;
this repository has its own `package.json` commands and no `scripts/task.ts`.
Plugin-specific instructions live in each package's README.

## Prebind providers (experimental)

The `providers/` tree builds the project-owned Prebind providers the
process plugins pin (`bun scripts/providers.ts <build|pins|verify|install>
[provider...]`). Providers with companion shared libraries (currently
`moderation-d1` and `tts-engine`, which ship the WebGPU runtime) are
staged as verified bundles: `build` writes the canonical `provider.bundle`
manifest plus `bundle-sha256.txt` into `providers/dist/<name>/`, and
`install` passes `--bundle-sha256` to `cargo prebind add` so
`cargo prebind install` stages and pin-verifies the executable, the
manifest and every declared companion itself.

`bun scripts/package-prebind-plugin.ts --plugin-dir DIR --entry EXE
--target PLUGIN_TARGET --rust-target RUST_TARGET --output FILE --packer
PATH` packs one installed plugin into a `.plugin` archive, digest-checking
every shipped provider byte against `.prebind/prebind.lock` and the
canonical companion manifest before invoking the packer.

Both flows require the bundle-aware Prebind CLI/SDK and a RemakeLive Studio packer
that supports `--runtime-executable`. Both Cargo workspaces resolve Prebind
from the same upstream Git revision as the CLI. Run `bun scripts/check-prebind.ts`
to verify the lockfiles. Build the CLI from a separate Prebind checkout at
that revision with `cargo build --release --locked -p prebind-builder` and put
the executable on PATH as `cargo-prebind` (with `.exe` on Windows).

The packer comes from the exact pinned toolchain commit
`19944ef50aac0947af3326504ad97b6b9fcc3ced` (`cargo build --release --locked
-p tiktools-plugin-devkit` in a `https://github.com/RemakeLive/remakelive-studio-toolchain`
checkout), and `scripts/prebind-install-smoke.rs` compiles inside the exact
pinned runtime commit `9b5eb30d95b4c503a0114a2f578b92932d694875` as
`crates/tiktools-plugin-installer/examples/prebind_install_smoke.rs` — it
carries no manifest of its own and uses only the installer crate's existing
dependencies.

Provider builds are online by default because the first ORT build must
download its prebuilt runtime binaries; set `PREBIND_PROVIDER_OFFLINE=1`
only for deliberate fully-cached rebuild verification.

## Verify a LIVE processor release

After publishing the matching desktop alpha, run **Verify LIVE processor
release** from `main` with the lowercase SHA-256 digests of the reviewed
Linux DEB and Windows NSIS installers. Use the values verified during the
desktop release. Both jobs check the installer and the two native packages
before installing anything. They run the existing Prebind probes, then start
the installed desktop in an empty profile and check both workers and all
four `live.chat` registrations over local IPC. No account or moderation model
is needed. The workflow cannot publish a release.

For a new candidate, update the desktop version, package names, asset IDs,
SHA-256 pins and original packaging run in
[`verify-live-processors.yml`](.github/workflows/verify-live-processors.yml).
If the read-only token cannot access a draft, the original release artifacts
must still be available and match the same digests. Run the check before
they expire.

## Releases

The **Release plugins** workflow (`.github/workflows/release.yml`) is manual:
Actions → *Release plugins* → *Run workflow*. It packages every plugin as a
`.plugin` archive on native Linux and Windows x64 runners with
RemakeLive Studio's packager, then publishes them, plus `SHA256SUMS.txt`, to a new GitHub
release. Inputs: `tag` (required, must not exist), optional `name`, `plugins`
(for example `sonicboom,sonora`; empty builds all), `tiktools_ref` (defaults to
the independent `workspace.metadata.packaging.tiktools-app-rev` pin), `prerelease` and `draft`.

The workflow publishes to the repository running it. The canonical repository is
`RemakeLive/remakelive-studio-plugins`. To mirror an existing fork release manually, use the following commands.

```bash
bun scripts/release/mirror.ts --from your-user/remakelive-studio-plugins --tag v1.0.0           # fork -> canonical
bun scripts/release/mirror.ts --from your-user/remakelive-studio-plugins --tag v1.0.0 --dry-run # preview the plan
bun scripts/release/mirror.ts --from your-user/remakelive-studio-plugins --tag v1.0.0 --force   # recreate if diverged
```

The mirror downloads the source release's assets, verifies them against
its `SHA256SUMS.txt`, and recreates the release here with the same tag,
title, notes, and target commit (or uploads only missing assets when the
target already matches in part, and refuses to overwrite differing
assets without `--force`). So anyone with a fork can build a release;
only the mirror step needs write access to the canonical repository.

### Versioning model

The git tag (`v0.0.3`) is only a container: the real version of each plugin is
the one in its `plugin.json`, embedded in the artifact name
(`<plugin-id>-<version>-<target>.plugin`). When a plugin changes, bump its
`plugin.json` version and run the workflow again; unchanged plugins keep their
versioned artifacts alongside the new ones. RemakeLive Studio merges every release of
the repository, orders them per plugin by semver and installs the newest by
default — earlier versions stay installable from the plugin's version list, and
deleting an old tag does not break anything. Marking the GitHub release as a
pre-release puts its plugins in the `beta` channel instead of `stable`.

### Bumping plugin versions

Never rewrite versions by hand across manifests and tests. One script owns
the constants: discovery (`plugins/*/plugin.json`), the version of record,
and the hardcoded `manifest.version` test assertions each bump rewrites.

```bash
bun run bump -- --list                          # current versions
bun run bump -- patch moderation textintel      # patch bumps
bun run bump -- minor sonora             # minor bump
bun run bump -- --set moderation=0.3.0           # explicit version
bun run bump -- patch vad --dry-run              # preview only
```

A bump rewrites only the plugin's `plugin.json` version and its Rust test
assertions (formatting-preserving). Run the checks above, commit the
changes, and dispatch the Release plugins workflow with a fresh tag.

### Testing packaged plugins in RemakeLive Studio

Keep manifests and implementation tests in this repository. When a host
test needs an existing package, use the release archive and verify its
checksum before installation. Keep the downloaded files outside Git.

### Installing from GitHub

Users never need to visit the Releases page. In RemakeLive Studio: **Plugins → Explore**,
type the repository (`owner/repo`, a `github.com` URL or `github:owner/repo`)
in the same search box used for the catalog, and the plugins published here
appear as normal installable rows. Only plugins with an artifact for the user's
platform are listed; declarative plugins install everywhere. Downloads are
verified against `SHA256SUMS.txt` automatically.

### Publishing your own plugins

This repository is also the reference layout for third-party distribution:

1. Fork it or copy `.github/workflows/release.yml` and the `plugins/` layout
   into your own repository; each plugin needs a valid `plugin.json`
   (schema version 3) with a unique id.
2. Bump the plugin version, then run the workflow with a new tag.
3. Share the repository name — users install straight from the Explore search
   with `you/your-repo`. No registry account, server or manual file sharing
   needed; keep the repository public so unauthenticated installs work.

## SonicBoom health strategy

`plugins/sonicboom/plugin.json` keeps `"strategy": "sonicboom"` so it still
works on already released RemakeLive Studio versions. RemakeLive Studio now implements this as
the generic `service-info` strategy (the old name is an alias) and reads the
protected probe from `authProbePath`, which the manifest declares explicitly.

## License

MIT
