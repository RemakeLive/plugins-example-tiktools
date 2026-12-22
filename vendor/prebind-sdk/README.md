# Vendored Prebind SDK crates (v0.1.0-rc.2)

Copied verbatim from the verified rc.2 release asset
(`prebind-sdk-x86_64-unknown-linux-gnu.tar.gz`, index pin
`c2dd0a08191858d35ded83c97a621370cff084a32944f632d3c6284bda7b13e9`,
see `sdk.json` and `release.json` here), with ONE deliberate divergence:

the `=x.y.z` exact dependency pins in `crates/prebind/Cargo.toml` and
`crates/prebind-lite/Cargo.toml` are relaxed to caret minimums. Cargo never
selects two semver-compatible versions of one crate, so the exact pins made
the SDK uncomposable in any workspace whose other dependencies require a
newer point release (serde ^1.0.229 here). The same fix landed upstream on
prebind main after rc.2; re-vendor from the next rc when it ships.
Reproducibility is unaffected: this repository's `Cargo.lock` pins the
resolved versions.

Re-vendor with `scripts/vendor-sdk.ts` (verifies every other file against
`sdk.json` and reports exactly these manifests as the documented diff).
