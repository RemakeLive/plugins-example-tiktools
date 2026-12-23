# Prebind provider experiment v2 — project-owned providers

This report records the initial five-plugin experiment and its measurements.
For the current nine-plugin migration, release workflow, and rollout
requirements, see [Plugin-owned Prebind migration](PREBIND-MIGRATION.md).

**Status: five plugins migrated to repository-owned providers**: textintel,
moderation, audio-process, vad and tts. The first four passed IPC tests on
Linux and Windows in the original matrix. The packaging follow-up installed
textintel, moderation and tts on Linux using the real TikTools installer.
Moderation ran its 405 MB model on WebGPU; the TTS install smoke exercised
long audio previews and real Supertonic synthesis on CPU. Sonicboom
remains in-process; extracting event-gateway does not offer a measured gain.

## Environment

- Machine: 2-core Linux x86_64, heavily loaded by unrelated work during this
  pass (load averages 4.7–13.3 recorded per measurement; all timings are
  upper bounds and comparisons matter more than absolutes). rustc 1.100.1,
  kache-free env (`CARGO_BUILD_RUSTC_WRAPPER=` — verified to disable the
  kache rustc-wrapper configured in `~/.cargo/config.toml`).
- Toolchain: Prebind `v0.1.0-rc.3` (toolchain-only release; draft, never
  published). Assets verified: exactly 8 files (2 SDK archives + 2 SBOMs +
  per-target release jsons + merged `prebind-release.json` + `SHA256SUMS.txt`),
  zero provider/catalog entries, all sha256 sums match, `sdk verify` passes.
  Linux SDK index pin `8643971e40f1963d06982ea35a4193a848287b6b57d0c805f1108e88c6478869`,
  windows `681c519873a4b68612d8c7b1efc0119456aaefb822bff647101960828b0c9b54`.
  SDK crate sizes: linux 3,190,759 B, windows 2,964,736 B.
- rc.3 exists because of finding F1 below: rc.2 as shipped could not compose
  with any real consumer workspace.
- SDK reference strategy: **vendored crates** in `vendor/prebind-sdk/`
  copied verbatim from the verified rc.3 asset — unlike the rc.2 vendor copy
  there is NO divergence (the upstream fix is the release). Verified
  file-by-file by `bun scripts/vendor-sdk.ts verify`.
- Branch: `experiment/prebind-providers-v2` (from plugins main `a5e0e02`).
  The v1 branch is untouched. Prebind core limits confirmed from source:
  `MAX_FRAME` = 1 MiB per IPC frame, `MAX_BATCH` = 8192 items/batch,
  portable contract ≤ 1 MiB, channel payloads ≤ 64 KiB, pull-based polling
  (no push), connect deadline default 5 s with `connect_with_timeout`,
  ≤ 8 dev leases, ≤ 32 installed providers per project.

## Headline measurements

All numbers measured in this pass unless marked v1; load recorded per run.
"Warm" means no-change rebuild — the cost a developer pays per iteration.

| Plugin | Deps before→after | Cold build before→after | Warm no-change before→after | Tests |
|---|---|---|---|---|
| moderation | 260 → **161** | 209 s → **65–69 s** (load 8.5) | **112 s → 1 s** | 12+4 plugin green, 11 provider green, wire parity green with real model |
| audio-process | 93 → **40** | 57 s → **37 s** (load 10+) | 1 s → 1 s | no tests existed; none added |
| vad | 93 → **41** | 44 s → **40 s** (load 10+) | 0–1 s → 1 s | 1 plugin (manifest) green, 8 DSP green in provider |
| textintel | 57 → 41 | 129 s → (see handoff-B notes) | ~1 s | 25+4 green through IPC |
| tts | Heavy engine and decoder deps moved into provider; comparable counts not collected | 255 s in v1; not remeasured under comparable conditions | 144 s in v1; not remeasured under comparable conditions | 97 provider tests, installed preview and real Supertonic CPU synthesis on Linux |

**The headline: the 112 s no-change rebuild of the moderation plugin —
caused by ort-sys fingerprint instability plus the LTO relink — drops to
1 second.** The ort-sys instability does not disappear; it moves into the
provider build (measured provider warm no-change: 65–72 s, see below), where
it is paid only when provider sources change, not on every plugin iteration.
On a machine where the plugin is edited hundreds of times per provider
rebuild, this is the entire economic argument in one number.

## moderation — full measurement set

Migrated: ort + tokenizers + ndarray + textintel preprocessing + the LFM2
tokenizer + the d1 ONNX session moved verbatim into
`providers/crates/moderation-d1`. The plugin keeps downloads (reqwest+sha2 —
the download progress UX is unchanged), settings, evidence types, the
decision stage and the warmup state machine. The 405 MB model loads by path
inside the provider and never crosses IPC; classify calls are small
text-in/evidence-JSON-out (a few hundred bytes each way — the 1 MiB frame
cap is irrelevant here by design).

- Plugin cold build: 65–69 s ×2 (v1 baseline 209 s, same machine class).
- Plugin warm no-change: **1 s ×2** (v1 baseline **112 s**).
- Plugin dep count: 161 (was 260).
- Provider cold build: 139–158 s ×2 (load 7.5–12); provider warm no-change
  65–72 s — evidence that the ort-sys fingerprint instability is real and
  now isolated to provider rebuilds.
- Provider dep count: 163.
- Classify latency, same text, 30 samples each, load ≈ 4.7–6.5:
  - in-process (baseline code path inside the provider crate):
    p50 131.7 ms, p95 133.4, mean 132.1
  - through IPC (full consumer path): p50 131.9 ms, p95 134.7, mean 132.5
  - **IPC overhead ≈ 0.2–0.4 ms per call, under 0.3% of classify cost** —
    inference dominates completely. A second IPC run at higher load
    measured p50 132.2 ms (mean 133.2).
  - CPU-forced mode (`TIKTOOLS_MODERATION_EP=cpu`): p50 1150 ms — the
    escape hatch works unchanged through the wire, and IPC overhead remains
    invisible against CPU inference cost.
- RSS: consumer process 2.9 MB steady state vs 149 MB for the in-process
  baseline (model + session + engine in one process). The provider process
  measured only ~4.4 MB VmRSS steady state in both GPU and CPU modes — the
  model weights live in WebGPU/VRAM or file-backed mmap pages that do not
  stay resident-attributed; treat the provider number as "small resident
  footprint", not as the full memory cost. The plugin-side memory win is
  real regardless: the host-facing process no longer carries the model.
- Validation: the wire parity smoke (`MODERATION_TEST_MODEL_DIR`-gated,
  same gating as the pre-migration harness) passes with the real pinned
  model — sha256 of all three model files verified against the pins in
  `model.rs` — the ONNX session loads on WebGPU inside the provider and
  classifies through IPC in 4.9 s including load. The exploratory
  instruction-comparison harness moved verbatim into the provider crate
  (it exercises tokenizer/prompt/session internals that live there now);
  it compiles and its ignored tests remain env-gated exactly as before.
- Test counts: plugin 12 lib + 4 main + 1 gated wire parity; provider 11
  unit (the moved classify/prompt/model/settings tests) + 2 gated parity.
  Pre-migration the plugin carried the same assertions distributed across
  the same files — assertions unchanged, file locations follow the code.

## audio-process and vad — measurement sets

**audio-process**: the rodio engine moved verbatim into
`providers/crates/audio-rodio` (file-path API — no audio data ever crosses
IPC; overlap policy allow/restart/drop, volume clamping, decode-error
mapping all preserved). The plugin is a thin consumer exposing the identical
action surface. Cold 57→37 s, deps 93→40, warm 1 s both ways. No tests
existed before and none were added; behaviour parity rests on the verbatim
engine move plus the unchanged action surface. Not measured: end-to-end
playback smoke (needs an audio device; the machine's sound system is not
part of CI).

**vad**: microphone capture AND the adaptive noise-floor state machine moved
verbatim into `providers/crates/vad-capture` — raw audio never crosses IPC,
only speech transitions and status snapshots, drained by the same poll loop
the plugin always had. Cold 44→40 s, deps 93→41. The 8 DSP state-machine
tests moved with the code and pass in the provider; the manifest-validation
test stayed plugin-side (it reads the plugin's own plugin.json). Not
measured: live capture (hardware-gated); frame throughput is a non-issue by
design because frames never cross the wire — that was the point of moving
the DSP rather than streaming audio.

## Provider build/cache lifecycle as implemented

`scripts/providers.ts` provides `build`, `pins`, `verify`, `hash-inputs`,
`install`. Key mechanics discovered this pass:

- **Companion shared libraries**: ort's `libwebgpu_dawn.so` is a hard
  NEEDED dependency of any ort+webgpu binary. The provider crates carry the
  same `$ORIGIN` rpath build.rs the tts plugin already had, and the
  lifecycle script copies companion libraries (`libwebgpu*`, `onnxruntime*`)
  next to the provider in `dist/` **and pre-stages them into the artifact
  pin directory before `cargo prebind install` runs** — install executes
  the provider for its staging handshake, so the companions must exist
  before install, not after. The managed tree's owner-only permission
  invariant (0700) must be re-applied to pre-created directories. This is
  the pattern any ort-based provider needs, and it is documented here as
  required reading for tts.
- **Reproducibility**: textintel-engine was bit-reproducible across clean
  builds in the previous pass. Not re-measured for moderation-d1 (ort
  binaries embed the downloaded runtime; cross-machine reproducibility
  unlikely). Pin policy stands: producing CI records, consumers verify.
- **Provider warm no-change cost with ort in the graph: 65–72 s** — the
  ort-sys instability does not care which workspace it lives in. Mitigation
  is structural, not curative: providers rebuild rarely. A prebind- or
  ort-side fix for the fingerprint instability would benefit provider CI
  directly; it is now the dominant recurring cost in the provider workflow.
  Provider builds without ort (textintel, audio, vad) do not show this cost.

## TikTools packaging validation (read-only, evidenced)

**Follow-up: real Linux installs pass with the experimental toolchains.**
The findings below describe the original pinned TikTools stack. The runtime
patch (`1a3bb11`) and corresponding packer add explicit
`--runtime-executable` entries and create owner-private extraction
directories. Both are required by Prebind on Linux. The new Prebind bundle
implementation (`5eaa332`) stages and verifies the native companions along
with the provider. It does not require a registry or a Prebind installation
on the machine running a packaged plugin.

- `textintel`: packed with the real packer, installed with the real
  `Installer`, and returned engine annotations over the host protocol with
  no tools on `PATH`. Modifying the installed executable blocked startup.
- `moderation`: same install path, real 405 MB model and WebGPU. The model
  remained separate plugin data; the archive carried the provider and
  `libwebgpu_dawn.so`. Classification took about 130 ms. Modifying the
  installed shared library blocked startup with a companion digest mismatch.
- `tts`: same install path, pinned `tts-engine` bundle, and a single
  provider session behind the host adapter. The installed plugin returned a
  30-second audio preview (1,440,044-byte WAV, base64-encoded over 64 KiB
  chunks) without increasing Prebind's frame limit. `doctor`, polling, the
  original unsupported-action error, and a subsequent status request also
  passed. A separate fresh Linux install ran `tts.prepare` and downloaded
  and verified the pinned Supertonic models (383 MB). `tts.speak` generated
  a non-silent 44.1 kHz mono PCM WAV (1.98 s) on CPU. No poll was issued
  after speech was queued, so physical-device playback was not tested.
  Repeating with the final output limits produced the same host reply
  shapes and the same PCM format and frame count (87,527), with a nonzero
  signal. The sample bytes differed: the action's `seed` applies to Reverb,
  not Supertonic, so this is functional parity, not a bit-for-bit result.
  On the final package, `tts.asr-prepare` verified and loaded the pinned
  Fluid Speech model on CPU; `tts.asr-transcribe` returned the original
  phrase, `Prebind integration test.`, from the generated 1.985 s WAV.
- [Native Linux and Windows packaging matrix](https://github.com/RemakeLive/plugins-example-tiktools/actions/runs/51235933927):
  both runners passed the install-and-run step for `textintel` and `tts`,
  including textintel's tampered-executable rejection. The Windows TTS test
  used the installed native companion bundle and model-free preview; it did
  not run a speech model or test playback.
- The [final packaging matrix](https://github.com/RemakeLive/plugins-example-tiktools/actions/runs/51242119411)
  passed the strengthened install tests on both platforms: the TTS preview
  decoded as a 24 kHz WAV of 1,440,044 bytes, and editing its installed
  `.so` or DLL prevented startup with `companion digest mismatch`. The
  `.plugin` files are available as short-lived workflow artifacts.
- `scripts/package-prebind-plugin.ts` now packages the verified executable,
  lock, and declared bundle files; it does not ship build-time bindings.
  This path requires a bundle-aware SDK and the experimental TikTools
  packer or an equivalent newer release; the upstream production toolchain
  has not yet adopted the change.

Sources: TikTools-app `scripts/build/build-plugin.ts` +
`crates/tiktools-core/src/plugin_packages.rs`, and the pinned
`tiktools-plugin-runtime` crates (`tiktools-plugin-package`,
`tiktools-plugin-installer`) read at the rev pinned in TikTools-app's
Cargo.toml.

Facts established:

1. The `.plugin` zip packs the entry binary plus arbitrary **runtime files**
   at any relative path passing `is_safe_relative_path` — dot-directories
   like `.prebind/` are allowed (only empty/`..`/absolute components are
   rejected). Files extract under `<plugin-id>/` with the directory layout
   preserved, checksums verified per file at install.
2. prebind-lite resolves `.prebind` **beside the executable**
   (`installed_provider`), so the archive must carry
   `.prebind/prebind.lock` + `.prebind/artifacts/<triple>/<pin>/<name>-provider`
   + companion libraries next to the entry binary. Layout is compatible.
3. **Relocation proof (measured, passing)**: the compiled consumer example
   plus only its `.prebind/` tree, copied to a bare directory, classified
   through the provider with no other context (p50 150 ms under heavy load,
   same overhead shape). The layout a `.plugin` extraction produces is
   exactly what the runtime needs.
4. **The one real packager gap**: `write_archive` hard-codes unix mode
   0o644 for every file except the entry (0o755), and extraction re-applies
   the stored mode — so a provider binary shipped as a runtime file is
   **not executable** after install. `ensure_entry_executable` fixes only
   the entry. TikTools-app/tiktools-plugin-runtime therefore needs a small
   change: executable runtime files — either a pack-time flag, automatic
   ELF/PE detection, or mode preservation from the source file. This is the
   only blocker found; everything else (paths, checksums, layout,
   trust store) already fits.
5. The existing `--runtime-file` mechanism was built for exactly this shape
   (it already ships `libwebgpu_dawn` next to binaries that reference it —
   the same companion problem, already solved for one library).
6. CI design implication: the packaging step in the plugins repo collects
   each plugin binary + its `.prebind` tree (regenerated by
   `bun scripts/providers.ts install`) and passes them as runtime files.
   Per-target `.plugin` archives align with per-target artifact triples.

## CI as implemented

`.github/workflows/providers.yml` (matrix ubuntu-24.04 + windows-latest):
verifies the tracked rc.3 SDK, then builds the bundle-aware Prebind CLI
from an exact revision and overlays its verified SDK for that checkout.
It validates cached provider pins before reusing an exact cache hit,
installs providers into the consumer plugins, and runs consumer and provider
tests. It builds the packer and installer from exact TikTools revisions,
then packs, installs, and drives `textintel` and `tts` outside the checkout
with an empty tools `PATH`. Providers and `.plugin` packages from this
workflow are temporary CI artifacts, not release assets.

Original Windows IPC evidence (run 51186225167, matrix green: ubuntu 8m35s,
windows 16m6s): the vendored SDK verifies verbatim against the rc.3 pin on
both platforms; all four providers build, install and pin-verify; the
consumer plugin suites pass through IPC on Windows exactly as on Linux
(textintel 25+4, moderation 12+4 with the model-gated test ignored, vad and
audio wire smokes green). CI fixes that were required, all diagnostic of
real consumer-facing frictions: git dependencies must be fetched before
offline builds (runners start with empty cargo caches), the ALSA headers
are a system dependency of the rodio providers on Linux (same as the
plugins' own CI), `cargo-prebind` must be installed into a directory
already on the native PATH (a unix /tmp path in GITHUB_PATH is
unresolvable on Windows), and the checkout must force LF endings or the
vendored-SDK pin verification fails on Windows (CRLF conversion) — the
last two are the kind of sharp edge a setup-prebind-style action absorbs
in production.

**Reproducibility result, measured in CI**: textintel-engine is
bit-reproducible across fully clean rebuilds on Linux (`reproducible=yes`)
but NOT on Windows (`reproducible=no` — MSVC-linker artifacts embed
non-deterministic content). The pin policy "producing CI records,
consumers verify" is therefore not optional but mandatory for mixed
fleets: a pin is per-target-triple by construction, and even same-triple
rebuilds do not self-verify on Windows.

## Incidental prebind-core fixes this pass required

1. **F1 (rc.3 exists because of this)**: exact dependency pins made the SDK
   uncomposable with any real workspace. Fixed upstream before rc.3.
2. **action-smoke offline priming**: with caret minimums the composite
   action primes only the newest crates into the registry, while the fixture
   lockfile pins older exact versions, so the offline fixture build could
   not resolve them. Fixed on prebind main by fetch-locked priming in the
   smoke (the honest consumer flow). This is a consumer-facing documentation
   lesson: offline-after-prime only works for the versions you primed.

## Prebind core gaps ordered by impact (updated)

1. ~~Exact dependency pins~~ — fixed in rc.3.
2. **Companion shared libraries** — verified bundles now address this
   for local Lite/Micro installs and packages. Standard registry, catalog
   and persistent development sessions still do not support bundles.
3. **1 MiB per frame** — unchanged. TTS chunks large preview replies in
   64 KiB slices, bounded by the host protocol's 16 MiB message limit.
   Synthesized files stay on disk; VAD and playback use small control
   messages.
4. **Pull-only channels** — vad polls; acceptable for its 100 ms-scale
   event loop, adds idle wakeups.
5. **Per-thread generated sessions** — the shared-client pattern is
   mandatory for stateful providers; still undocumented in the generated
   code surface.
6. **`PREBIND-E111` export footgun** — contract must be alone in its file.

## Security/trust analysis (updated)

- Pins are load-bearing end-to-end: committed in plugin manifests,
   verified at every provider spawn, and the packaged resolution requires
   `.prebind` beside the executable with the lock digest matching the
   compiled-in generation. The relocation proof shows this survives
   packaging layout.
- The provider holds device access (microphone for vad, audio output for
   audio-process) and the model files (moderation) — the plugin process
   itself no longer needs those capabilities, a genuine isolation
   improvement. A pin is not a sandbox: providers run with full user
   permissions; the win is capability concentration, not confinement.
- For bundled providers the bundle pin covers the manifest, which pins both
  the executable and every declared companion. Undeclared or altered files
  are rejected before spawn. This does not pin OS-supplied system libraries
  or separately downloaded model assets.
- No loopback networking anywhere in the migrated design.

## TTS, SonicBoom and Event Gateway

**TTS**: the provider owns the original synthesis, ASR, and audio code and
keeps a single session for the plugin instance. The TikTools adapter forwards
the existing host actions and preserves typed errors. Synthesis keeps its
file-based output; audio-preview replies use bounded chunks because the
existing host action returns base64. The real packaged preview passed on
Linux, as did real Supertonic synthesis and Fluid Speech transcription on
CPU. Reverb and physical audio playback need separate checks.

**sonicboom**: playback control is coarse-grained and the heavy deps
(reqwest/tokio) also serve non-playback logic, so extraction yield is
partial. No migration is claimed.

**event-gateway**: verdict unchanged — architecturally inverted, not worth
it. The plugin IS the inbound server.

## Go / no-go (revised)

**Go, with higher confidence than the previous revision.** The economic
argument is now measured, not projected: the moderation iteration cost
drops 112 s → 1 s per no-change rebuild and 209 s → ~67 s cold, at an IPC
overhead under half a percent of the operation cost, with the real model
on the real GPU backend validating the wire end-to-end. Migration order
confirmed: moderation, textintel, audio-process, VAD and TTS now use
repository-owned providers. SonicBoom, event-gateway, and the light plugins
stay in-process. The experimental workflow is separate from the normal
plugin release workflow. Shipping these migrations through that workflow
requires switching it to the bundle-aware SDK and packer and adopting the
compatible installer in a TikTools host release. The earlier Windows run
`51186225167` tested IPC, not installation of these `.plugin` archives.

The [rc.4 draft build](https://github.com/RemakeLive/prebind/actions/runs/51235996000)
provides the bundle-aware toolchain. Both SDK archives passed checksum and
GitHub provenance verification. The downloaded Linux CLI independently
passed `sdk verify`, `add --bundle-sha256`, `install`, and `doctor` with the
real TTS provider in a clean Micro project. The draft contains no providers,
catalogs, or downloaded models.
The downloaded Linux CLI also ran `package` and `package verify` on the
actual TTS plugin. The resulting standalone directory contained the same
provider bundle pin as the TikTools `.plugin` archive and answered
`tts.doctor` with an empty tools `PATH`, without running the TikTools
installer. These are two distinct packaging formats and test paths.

## Open items (not done in this pass)

- Additional TTS coverage: Reverb and physical-device playback.
- Cross-machine reproducibility of provider pins (same-machine measured:
  reproducible on Linux, not on Windows).
- RSS of provider under sustained load; the mmap/VRAM accounting question.
- In-process control for the audio/vad paths (playback/capture are
  hardware-gated on this machine).
- The vendored tiktools-plugin-api `text.rs` duplication in
  textintel-engine (accepted per decision; re-sync note in the file).
