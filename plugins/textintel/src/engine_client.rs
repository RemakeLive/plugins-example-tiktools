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

struct Session {
    client: Option<TextIntelClient>,
    mode: Option<crate::EngineMode>,
}

static SESSION: Mutex<Session> = Mutex::new(Session {
    client: None,
    mode: None,
});

fn other(message: impl Into<String>) -> PluginError {
    PluginError::other(message.into())
}

impl Session {
    /// Connects when no client is held and rebuilds the remembered engine
    /// mode on the fresh provider before storing it: if the restore build
    /// fails the client is never stored, so the next call reconnects and
    /// retries instead of analyzing against an engine-less provider.
    fn ensure_client(&mut self) -> PluginResult<()> {
        if self.client.is_none() {
            // Provider startup is a small pinned binary, so the default
            // deadline is generous already. A cold machine still gets
            // headroom here.
            let mut client = crate::textintel::connect_with_timeout(Duration::from_secs(20))
                .map_err(|error| {
                    other(format!("could not start the textintel provider: {error}"))
                })?;
            if let Some(mode) = self.mode {
                client
                    .build_engine(mode.as_str().to_owned())
                    .map_err(|error| other(format!("textintel provider call failed: {error}")))?;
            }
            self.client = Some(client);
        }
        Ok(())
    }

    /// Pinned Micro reports provider method errors as `ErrorKind::Other`
    /// over a still-open transport; transport/protocol errors carry any
    /// other kind and poison the channel, so the session is dropped — never
    /// retried inline — and the next caller reconnects (restoring the
    /// remembered engine mode through ensure_client).
    fn call<R>(
        &mut self,
        call: impl FnOnce(&mut TextIntelClient) -> prebind::Result<R>,
    ) -> PluginResult<R> {
        self.ensure_client()?;
        let result = call(self.client.as_mut().expect("session installed above"));
        if result
            .as_ref()
            .is_err_and(|error| error.kind() != std::io::ErrorKind::Other)
        {
            self.client = None;
        }
        result.map_err(|error| other(format!("textintel provider call failed: {error}")))
    }
}

fn with_client<R>(
    call: impl FnOnce(&mut TextIntelClient) -> prebind::Result<R>,
) -> PluginResult<R> {
    let mut session = SESSION
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    session.call(call)
}

/// Builds (or replaces) the engine inside the provider for one mode.
/// Blocks for the multi-second build; call it from the warmup thread or
/// accept the synchronous cost, exactly like the previous in-process build.
pub fn build_engine(mode: crate::EngineMode) -> PluginResult<()> {
    let mut session = SESSION
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // On a fresh client the remembered mode must not be restored first:
    // the explicit build below is about to replace it anyway.
    let fresh = session.client.is_none();
    let remembered = session.mode;
    if fresh {
        session.mode = None;
    }
    let result = session.call(|client| client.build_engine(mode.as_str().to_owned()));
    match result {
        Ok(()) => {
            session.mode = Some(mode);
            Ok(())
        }
        Err(error) => {
            if fresh && remembered.is_some() {
                // The fresh provider never got any engine and the retained
                // client would suppress every future restore. Drop it and
                // reinstate the remembered mode so the next analysis
                // reconnects and rebuilds instead of failing uninitialized.
                session.client = None;
                session.mode = remembered;
            }
            // On an already loaded retained client the mode is left
            // unchanged: the previous engine is the provider's best state.
            Err(error)
        }
    }
}

/// Drops the shared session and the remembered mode. The next call respawns
/// the provider with a cold engine; used only by diagnostics, never on the
/// event path.
#[allow(dead_code)]
pub fn reset() {
    let mut session = SESSION
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    session.client = None;
    session.mode = None;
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
    let json =
        with_client(|client| client.analyze_nickname(input.to_owned(), settings_json.to_owned()))?;
    parse_annotation(json, "nickname")
}

pub fn analyze_handle(input: &str, settings_json: &str) -> PluginResult<Value> {
    let json =
        with_client(|client| client.analyze_handle(input.to_owned(), settings_json.to_owned()))?;
    parse_annotation(json, "handle")
}

pub fn api_version() -> PluginResult<String> {
    with_client(|client| client.api_version())
}
