//! Chat moderation severity classifier plugin.
//!
//! The plugin classifies every chat comment into a `low` / `medium` / `high`
//! moderation severity by delegating to the project-owned `moderation-d1`
//! Prebind provider, which owns the d1-omni-600M decision model, the LFM2
//! tokenizer and the textintel preprocessing engine. The plugin itself
//! carries only downloads, settings, evidence handling and the decision
//! stage, so it builds in seconds and no longer pays the ort-sys rebuild
//! cost on every workspace change.
//!
//! - [`classify`] — the stable evidence types the enrichment publishes.
//! - [`remote`] — the pinned provider session behind one shared client.
//! - [`model`] — trusted-size/sha256 download management.
//! - [`decision`] — the decision-stage suppression proposal.
//! - [`settings`] — lenient per-field settings parsing.
//! - [`warmup`] — single-flight background loading for the classifier.

pub mod classify;
pub mod decision;
pub mod model;
pub mod remote;
pub mod settings;
pub mod warmup;

#[path = "../.prebind/modules.rs"]
pub mod prebind_modules;
#[allow(unused_imports)]
pub use prebind_modules::moderation;

pub use classify::{moderation_annotation, ModerationEvidence};
pub use decision::moderation_decision;
pub use remote::RemoteClassifier;
pub use settings::ModerationSettings;
pub use warmup::{BackgroundLoader, LoaderSnapshot};
