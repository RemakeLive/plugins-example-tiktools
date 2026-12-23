#![forbid(unsafe_code)]
#![cfg_attr(
    all(target_os = "windows", not(debug_assertions)),
    windows_subsystem = "windows"
)]

//! SonicBoom TTS plugin backend: thin host adapter.
//!
//! The entire observer worker — speech policy, server transport, playback
//! tracking, cancellation and diagnostics — lives in the pinned
//! `sonicboom-engine` provider binary, consumed over bounded chunked IPC
//! through the generated Prebind client. This binary only forwards the host
//! lifecycle: actions, polls, domain events and shutdown cross verbatim as
//! typed wire messages; no credentials, job state or HTTP traffic ever
//! appear here.
//!
//! Transport contract: one JSON request in, one JSON reply out, framed by
//! the chunked exchange in 64 KiB slices with a 16 MiB ceiling per message.

use std::io;
use std::time::Duration;

use serde_json::Value;
use tiktools_plugin_sdk::prelude::*;

#[path = "../.prebind/modules.rs"]
// Generated bindings expose the full typed client surface; this
// consumer uses only a subset, and generated code is not edited.
#[allow(dead_code)]
mod prebind_modules;
#[path = "../../../../crates/tiktools-provider-wire.rs"]
mod wire;

use prebind_modules::sonicboom::SonicBoomClient;

/// Thin forwarding facade: the entire plugin implementation lives in the
/// provider process; this struct only owns the pinned client session.
#[derive(Default)]
struct SonicBoomPlugin {
    client: Option<SonicBoomClient>,
}

/// Pure transport half of one exchange: serialize, chunk out, execute,
/// reassemble, deserialize. Any `Err` here means the session state is
/// uncertain — transport desynchronized, partial request consumed or reply
/// truncated — so callers must reset and never silently retry.
fn exchange_io(client: &mut SonicBoomClient, request: &wire::Request) -> io::Result<wire::Reply> {
    let invalid = |message: String| io::Error::new(io::ErrorKind::InvalidData, message);
    let bytes = serde_json::to_vec(request)
        .map_err(|error| invalid(format!("could not serialize the request: {error}")))?;
    if bytes.is_empty() || bytes.len() > wire::MAX_EXCHANGE_BYTES {
        return Err(invalid(format!(
            "request length {} is outside the bounded exchange channel",
            bytes.len()
        )));
    }
    client.begin(bytes.len() as u64)?;
    for chunk in bytes.chunks(wire::CHUNK_BYTES) {
        client.push_ref(chunk)?;
    }
    let expected = client.execute()?;
    if expected == 0 || expected > wire::MAX_EXCHANGE_BYTES as u64 {
        return Err(invalid(format!(
            "provider announced an out-of-contract reply length {expected}"
        )));
    }
    let mut assembled = Vec::new();
    while (assembled.len() as u64) < expected {
        let chunk = client.pull()?;
        let chunk: &[u8] = chunk.as_ref();
        if chunk.is_empty() || chunk.len() > wire::CHUNK_BYTES {
            return Err(invalid(format!(
                "provider sent an out-of-contract chunk of {} bytes",
                chunk.len()
            )));
        }
        if assembled.len() as u64 + chunk.len() as u64 > expected {
            return Err(invalid(
                "provider reply overshoots its announced length".to_owned(),
            ));
        }
        assembled.extend_from_slice(chunk);
    }
    serde_json::from_slice(&assembled)
        .map_err(|error| invalid(format!("could not deserialize the reply: {error}")))
}

/// One full exchange with failure semantics: transport or protocol failures
/// reset the provider-side exchange state best-effort and surface as
/// untyped errors (the action outcome is uncertain; nothing is retried or
/// reconnected implicitly), while application-level failures round-trip the
/// exact typed `PluginError` and leave the session untouched.
fn exchange(client: &mut SonicBoomClient, request: &wire::Request) -> PluginResult<Value> {
    match exchange_io(client, request) {
        Err(error) => {
            let _ = client.reset();
            Err(PluginError::other(format!(
                "sonicboom provider transport failed: {error}"
            )))
        }
        Ok(Err(failure)) => Err(PluginError::from(failure)),
        Ok(Ok(value)) => Ok(value),
    }
}

fn client_ready(plugin: &mut SonicBoomPlugin) -> PluginResult<&mut SonicBoomClient> {
    plugin
        .client
        .as_mut()
        .ok_or_else(|| PluginError::other("sonicboom provider is not initialized".to_owned()))
}

fn malformed(what: &str, error: serde_json::Error) -> PluginError {
    PluginError::other(format!(
        "sonicboom provider returned a malformed {what}: {error}"
    ))
}

impl Plugin for SonicBoomPlugin {
    fn initialize(&mut self, _context: &PluginContext) -> PluginResult<()> {
        if self.client.is_none() {
            let connected =
                prebind_modules::sonicboom::connect_with_timeout(Duration::from_secs(30));
            let mut client = connected.map_err(|error| {
                PluginError::other(format!("could not start the sonicboom provider: {error}"))
            })?;
            exchange(&mut client, &wire::Request::Initialize)?;
            self.client = Some(client);
            return Ok(());
        }
        exchange(client_ready(self)?, &wire::Request::Initialize).map(|_| ())
    }

    fn action(&mut self, _context: &PluginContext, call: ActionCall) -> PluginResult<ActionResult> {
        let value = exchange(
            client_ready(self)?,
            &wire::Request::Call(PluginCall::action(call.action, call.event)),
        )?;
        serde_json::from_value(value).map_err(|error| malformed("action result", error))
    }

    fn poll(&mut self, _context: &PluginContext) -> PluginResult<PollResult> {
        let value = exchange(client_ready(self)?, &wire::Request::Call(PluginCall::Poll))?;
        serde_json::from_value(value).map_err(|error| malformed("poll result", error))
    }

    fn event(&mut self, _context: &PluginContext, event: DomainEventEnvelope) -> PluginResult<()> {
        exchange(
            client_ready(self)?,
            &wire::Request::Call(PluginCall::Event { event }),
        )
        .map(|_| ())
    }

    fn shutdown(&mut self, _context: &PluginContext) -> PluginResult<()> {
        match self.client.take() {
            Some(mut client) => exchange(&mut client, &wire::Request::Shutdown).map(|_| ()),
            None => Ok(()),
        }
    }
}

tiktools_process_plugin!(SonicBoomPlugin);
