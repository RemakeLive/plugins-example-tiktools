# Vendored Prebind SDK crates (v0.1.0-rc.3)

Copied verbatim from the verified rc.3 release asset
(`prebind-sdk-x86_64-unknown-linux-gnu.tar.gz`, index pin
`8643971e40f1963d06982ea35a4193a848287b6b57d0c805f1108e88c6478869`,
see `sdk.json` and `release.json` here). rc.3 is the first release whose
crates compose with real consumer workspaces (caret dependency minimums
instead of exact pins, upstream fix after rc.2), so unlike the rc.2 vendor
copy there is NO divergence: every file verifies against `sdk.json`.

Verify with `bun scripts/vendor-sdk.ts verify`. Reproducibility comes from
this repository's `Cargo.lock` pinning the resolved versions; the binary
artifacts (provider pins) are verified against `scripts/providers.ts` pins.
