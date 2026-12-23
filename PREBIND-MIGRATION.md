# Plugin-owned Prebind migration

The [production rollout issue](https://github.com/RemakeLive/plugins-example-tiktools/issues/24)
tracks the standard package workflow. An installed plugin owns provider
startup, shutdown, state, and pin verification. The host installs and
launches an ordinary `.plugin`; it does not read the Prebind manifest,
provider pins, or SDK.

The [initial experiment](PREBIND-EXPERIMENT-V2.md) migrated textintel,
moderation, audio-process, VAD, and TTS. This follow-up covers the four
remaining Cargo plugin packages. The numbers below count distinct
`name version` nodes in `cargo tree --locked --offline -e normal -p
<package>` on Linux x86-64, including the root package. They are dependency
counts, not build-time measurements.

| Plugin | Baseline dependencies | Boundary to validate |
| --- | ---: | --- |
| SonicBoom | 104 | Keep HTTP, the admission queue, tracking, and cancellation within one plugin-owned session; preserve error classes and the existing network trust boundary. |
| Event Gateway | 101 | Keep the existing loopback server and its settings, credentials, and connection lifecycle together; forward typed host events, not raw HTTP or WebSocket traffic. |
| Sonora | 32 | Validate a thin adapter around the existing local socket/named-pipe control client. Do not assume a build-time improvement. |
| Remote Control | 32 | Host-mediated operations remain in the plugin adapter using the original SDK channel. Evaluate only a pure request-planning boundary; never give the provider the host's authorization channel or tokens. |

SonicBoom's adapter now resolves 34 dependencies. On Linux, its 70 provider
tests and three existing observer integration tests passed. Its installed
archive handled events and diagnostics and shut down cleanly with `.prebind/`
beside the executable under `backend/dist/`.

Event Gateway's adapter also resolves 34 dependencies. On Linux, 48
provider tests passed after incorporating the latest Gateway changes. The
installed archive answered a loopback health request, served its packaged
widget byte for byte, accepted a host event, and stopped listening when the
plugin shut down. This smoke does not verify every WebSocket or OBS workflow.

Sonora's adapter resolves 34 dependencies, up from 32. On Linux, 29
provider tests passed. A real installed package sent the exact protocol v2
pause request to a local Unix-socket stub and returned the expected host
reply. This verifies the boundary, not a build speedup or physical playback.

Remote Control uses a pure parameter planner; the plugin adapter alone
selects host methods and makes reverse calls. The planner refuses to start
if it inherits either host-channel credential, and the adapter uses
[Prebind's environment exclusions](https://github.com/RemakeLive/prebind/pull/2).
On Linux, 20 planner tests passed. The installed package preserved reverse
calls and results against a mock host, and rejected malformed input and
disallowed operations without issuing host calls.

The plugin release workflow builds and caches the selected providers, checks
the cached pins before reuse, and packages each Rust plugin with only its own
runtime files. Declarative and TypeScript plugins still use the generic
packager. The workflow's `dry_run` option uploads temporary `.plugin`
archives without creating a release. Prebind releases remain toolchain-only.

`bun scripts/providers.ts install` generates bindings and writes
machine-local pins into the consumer's `Cargo.toml`. Those edits are build
inputs for that checkout, not source changes to commit. Provider CI runs
`bun scripts/providers.ts check-source` before installation and rejects
checked-in provider pins.

Existing Linux host releases that use the older extractor cannot install these
plugins as-is: Prebind requires private directories to verify and launch the
provider. The shared [runtime change](https://github.com/RemakeLive/tiktools-plugin-runtime/pull/5)
creates private extraction directories without looking at plugin internals,
and the shared [packer change](https://github.com/RemakeLive/tiktools-toolchain/pull/7)
marks only declared auxiliary executables. A host distribution must pick up
the compatible generic runtime before the migrated packages ship to users;
there is no Prebind-specific code or configuration in the host.

For every migrated plugin, record build and test results and verify a
relocated package on Linux and Windows. Compare the same feature set before
and after; report provider builds separately from consumer builds. A
working migration is not evidence of a performance improvement.
