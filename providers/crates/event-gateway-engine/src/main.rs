#![forbid(unsafe_code)]
// Release plugin executables must not allocate a console on Windows; the
// host launches them with CREATE_NO_WINDOW and talks over piped stdio.
#![cfg_attr(
    all(target_os = "windows", not(debug_assertions)),
    windows_subsystem = "windows"
)]

//! Event Gateway provider: the entire loopback HTTP/WebSocket gateway —
//! bind restriction, token credentials, subscriptions, OBS bridging and
//! protocol contracts — moved intact into this pinned provider binary.
//! Plugin lifecycle calls and typed actions cross as bounded chunked JSON
//! messages assembled by the session exchange; no tokens, socket state or
//! event payloads cross this surface beyond the typed wire messages, and
//! the server still starts only when the host Initialize call arrives.

mod contract;
#[path = "../../../../crates/tiktools-provider-exchange.rs"]
mod exchange;
mod gateway;
#[path = "../../../../crates/tiktools-provider-wire.rs"]
mod wire;

use serde_json::Value;
use tiktools_plugin_sdk::prelude::*;

use gateway::EventGatewayPlugin;

thread_local! {
    /// One pinned session per provider process: the bounded exchange and the
    /// moved plugin instance travel together, so a second concurrent caller
    /// is rejected with WouldBlock instead of interleaving messages.
    static SESSION: std::cell::RefCell<(exchange::Exchange, EventGatewayPlugin)> =
        std::cell::RefCell::new(Default::default());
}

fn would_block() -> std::io::Error {
    std::io::Error::new(
        std::io::ErrorKind::WouldBlock,
        "event-gateway session is busy with another in-flight call",
    )
}

fn invalid_data(message: impl Into<String>) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, message.into())
}

/// Deserializes one wire request, applies it to the plugin with the process
/// context (the provider inherits the plugin environment) and encodes the
/// typed reply, preserving exact error variants.
fn dispatch(plugin: &mut EventGatewayPlugin, bytes: &[u8]) -> std::io::Result<Vec<u8>> {
    let request: wire::Request = serde_json::from_slice(bytes)
        .map_err(|error| invalid_data(format!("wire request is malformed: {error}")))?;
    let context = PluginContext::from_process_environment();
    let reply: wire::Reply = match request {
        wire::Request::Initialize => plugin
            .initialize(&context)
            .map(|()| Value::Null)
            .map_err(wire::PluginFailure::from),
        wire::Request::Call(call) => {
            tiktools_plugin_sdk::dispatch_plugin_call(plugin, &context, call)
                .map_err(wire::PluginFailure::from)
        }
        wire::Request::Shutdown => plugin
            .shutdown(&context)
            .map(|()| Value::Null)
            .map_err(wire::PluginFailure::from),
    };
    serde_json::to_vec(&reply)
        .map_err(|error| invalid_data(format!("wire reply could not be encoded: {error}")))
}

fn begin(len: u64) -> prebind::Result<()> {
    SESSION.with(|session| {
        let mut guard = session.try_borrow_mut().map_err(|_| would_block())?;
        guard.0.begin(len)
    })
}

fn push(chunk: prebind::Bytes) -> prebind::Result<()> {
    SESSION.with(|session| {
        let mut guard = session.try_borrow_mut().map_err(|_| would_block())?;
        guard.0.push(Vec::from(chunk))
    })
}

fn execute() -> prebind::Result<u64> {
    SESSION.with(|session| {
        let mut guard = session.try_borrow_mut().map_err(|_| would_block())?;
        let (exchange, plugin) = &mut *guard;
        exchange.execute(|bytes| dispatch(plugin, bytes))
    })
}

fn pull() -> prebind::Result<prebind::Bytes> {
    SESSION.with(|session| {
        let mut guard = session.try_borrow_mut().map_err(|_| would_block())?;
        guard.0.pull().map(prebind::Bytes::from)
    })
}

fn reset() -> prebind::Result<()> {
    SESSION.with(|session| {
        let mut guard = session.try_borrow_mut().map_err(|_| would_block())?;
        guard.0.reset();
        Ok(())
    })
}

fn main() -> prebind::Result<()> {
    prebind::serve(contract::event_gateway_service::EventGatewayService(
        contract::event_gateway_service::EventGatewayProvider,
    ))
}
