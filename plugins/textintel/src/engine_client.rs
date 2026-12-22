//! Remote textintel engine access through the project-owned Prebind provider.
//!
//! The `textintel` engine dependency no longer compiles into this plugin:
//! it lives in the pinned `textintel-engine` provider binary, consumed over
//! bounded IPC through the generated `crate::textintel` module. One provider
//! session is shared across threads (the engine is provider-process-global,
//! so per-thread sessions would each own a cold engine); the mutex is
//! uncontended in practice because enrichment is serialized on the host
//! loop and warmup only holds it while the build call blocks.

use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;
use tiktools_plugin_sdk::{PluginError, PluginResult};

use crate::textintel::TextIntelClient;

static CLIENT: Mutex<Option<TextIntelClient>> = Mutex::new(None);

fn other(message: impl Into<String>) -> PluginError {
    PluginError::other(message.into())
}

fn with_client<R>(
    call: impl FnOnce(&mut TextIntelClient) -> prebind::Result<R>,
) -> PluginResult<R> {
    let mut guard = CLIENT.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if guard.is_none() {
        // The engine build itself is a separate explicit call; provider
        // startup is a small pinned binary, so the default deadline is
        // generous already. A cold machine still gets headroom here.
        *guard = Some(
            crate::textintel::connect_with_timeout(Duration::from_secs(20))
                .map_err(|error| other(format!("could not start the textintel provider: {error}")))?,
        );
    }
    call(guard.as_mut().expect("session installed above"))
        .map_err(|error| other(format!("textintel provider call failed: {error}")))
}

/// Builds (or replaces) the engine inside the provider for one mode.
/// Blocks for the multi-second build; call it from the warmup thread or
/// accept the synchronous cost, exactly like the previous in-process build.
pub fn build_engine(mode: crate::EngineMode) -> PluginResult<()> {
    with_client(|client| client.build_engine(mode.as_str().to_owned()))
}

/// Drops the shared session. The next call respawns the provider with a
/// cold engine; used only by diagnostics, never on the event path.
#[allow(dead_code)]
pub fn reset() {
    let mut guard = CLIENT.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    *guard = None;
}

fn parse_annotation(json: String, what: &str) -> PluginResult<Value> {
    serde_json::from_str(&json)
        .map_err(|error| other(format!("{what} annotation decoding failed: {error}")))
}

pub fn analyze_comment(input: &str, truncated: bool, settings_json: &str) -> PluginResult<Value> {
    let json = with_client(|client| {
        client.analyze_comment(input.to_owned(), truncated, settings_json.to_owned())
    })?;
    parse_annotation(json, "comment")
}

pub fn analyze_nickname(input: &str, settings_json: &str) -> PluginResult<Value> {
    let json = with_client(|client| {
        client.analyze_nickname(input.to_owned(), settings_json.to_owned())
    })?;
    parse_annotation(json, "nickname")
}

pub fn analyze_handle(input: &str, settings_json: &str) -> PluginResult<Value> {
    let json = with_client(|client| {
        client.analyze_handle(input.to_owned(), settings_json.to_owned())
    })?;
    parse_annotation(json, "handle")
}

pub fn api_version() -> PluginResult<String> {
    with_client(|client| client.api_version())
}
