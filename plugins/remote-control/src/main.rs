#![forbid(unsafe_code)]
// Release plugin executables must not allocate a console on Windows; the
// host launches them with CREATE_NO_WINDOW and talks over piped stdio.
#![cfg_attr(
    all(target_os = "windows", not(debug_assertions)),
    windows_subsystem = "windows"
)]

//! Remote-control plugin: the Remote control page and its host-mediated actions.
//!
//! The plugin owns the page and the operator workflow; the host owns every
//! token, the relay link and the authorization. Each action below is a
//! `host_remote_execute` call that the host checks against its first-party
//! allowlist. The plugin never receives a bearer token, a ControlApi or raw
//! settings, and every identifier it forwards is bounded first.
//!
//! Input validation and parameter shaping live in the pinned
//! `remote-control-planner` provider binary, consumed over bounded chunked
//! IPC through the generated Prebind client. The provider is pure planning:
//! it never receives a host channel, raw events or tokens and never chooses
//! a host method. Every `host_remote_execute` call, the host method
//! destinations, the status formatting and the final answers stay here in
//! the thin adapter.

use std::io;
use std::time::Duration;

use serde_json::{json, Value};
use tiktools_plugin_sdk::prelude::*;
use tiktools_plugin_sdk::{host_remote_execute, run_process_plugin};

#[path = "../../../crates/tiktools-remote-plan.rs"]
mod plan;
#[path = "../.prebind/modules.rs"]
// Generated bindings expose the full typed client surface; this
// consumer uses only a subset, and generated code is not edited.
#[allow(dead_code)]
mod prebind_modules;
#[path = "../../../crates/tiktools-provider-wire.rs"]
mod wire;

use plan::PlanKind;
use prebind_modules::remote_control::RemoteControlClient;

// The host method destinations are host-authorization surface: they live
// only here in the thin adapter, never in the planner provider.
impl PlanKind {
    fn method(self) -> &'static str {
        match self {
            Self::HostStart => "remote.host.start",
            Self::HostStop => "remote.host.stop",
            Self::TeamsList => "remote.teams.list",
            Self::TeamCreate => "remote.team.create",
            Self::DeviceEnroll => "remote.device.enroll",
            Self::InvitationCreate => "remote.invitation.create",
            Self::RequestsList => "remote.request.list",
            Self::RequestsDecide => "remote.request.decide",
            Self::GrantsList => "remote.grant.list",
            Self::PairingsList => "remote.pair.list",
            Self::GrantsRevoke => "remote.grant.revoke",
            Self::CommandRun => "remote.command.run",
        }
    }
}

/// Thin forwarding facade: input validation and parameter shaping live in
/// the provider process; this struct owns the pinned client session plus
/// every host-mediated effect.
#[derive(Default)]
struct RemoteControl {
    client: Option<RemoteControlClient>,
}

/// Pure transport half of one exchange: serialize, chunk out, execute,
/// reassemble, deserialize. Any `Err` here means the session state is
/// uncertain — transport desynchronized, partial request consumed or reply
/// truncated — so callers must reset and never silently retry.
fn exchange_io(
    client: &mut RemoteControlClient,
    request: &wire::Request,
) -> io::Result<wire::Reply> {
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
fn exchange(client: &mut RemoteControlClient, request: &wire::Request) -> PluginResult<Value> {
    match exchange_io(client, request) {
        Err(error) => {
            let _ = client.reset();
            Err(PluginError::other(format!(
                "remote-control planner transport failed: {error}"
            )))
        }
        Ok(Err(failure)) => Err(PluginError::from(failure)),
        Ok(Ok(value)) => Ok(value),
    }
}

fn client_ready(plugin: &mut RemoteControl) -> PluginResult<&mut RemoteControlClient> {
    plugin
        .client
        .as_mut()
        .ok_or_else(|| PluginError::other("remote-control planner is not initialized".to_owned()))
}

/// Serialize a structured answer into the summary the page parses.
fn answer(value: Value) -> PluginResult<ActionResult> {
    let text =
        serde_json::to_string(&value).map_err(|error| PluginError::other(error.to_string()))?;
    Ok(ActionResult::summary(text))
}

fn call(method: &str, params: Value) -> PluginResult<Value> {
    host_remote_execute(method, params)
}

fn status() -> PluginResult<ActionResult> {
    // Each part is reported on its own, so one missing piece never hides the others.
    let cloud = match host_remote_execute("cloud.status", json!({})) {
        Ok(value) => json!({
            "state": value.get("state").and_then(Value::as_str).unwrap_or("unknown"),
            "accountId": value.get("accountId").cloned().unwrap_or(Value::Null),
        }),
        Err(error) => json!({ "state": "unavailable", "reason": error.to_string() }),
    };
    let link = call("remote.host.status", json!({}))
        .unwrap_or_else(|error| json!({ "state": "unavailable", "lastError": error.to_string() }));
    answer(json!({ "cloud": cloud, "link": link }))
}

impl Plugin for RemoteControl {
    fn initialize(&mut self, _context: &PluginContext) -> PluginResult<()> {
        if self.client.is_none() {
            let connected = prebind_modules::remote_control::connect_with_timeout_excluding_env(
                Duration::from_secs(30),
                plan::HOST_CHANNEL_ENV,
            );
            let mut client = connected.map_err(|error| {
                PluginError::other(format!(
                    "could not start the remote-control planner: {error}"
                ))
            })?;
            exchange(&mut client, &wire::Request::Initialize)?;
            self.client = Some(client);
            return Ok(());
        }
        exchange(client_ready(self)?, &wire::Request::Initialize).map(|_| ())
    }

    fn action(
        &mut self,
        _context: &PluginContext,
        call_info: ActionCall,
    ) -> PluginResult<ActionResult> {
        let action_type = call_info.action_type();
        // Status formatting and the unknown-action surface stay entirely in
        // the adapter: the planner is never consulted for them.
        if action_type == Some("tiktools.remote-control.status") {
            return status();
        }
        let Some(kind) = action_type.and_then(PlanKind::from_action) else {
            return Err(PluginError::other(format!(
                "unknown action {action_type:?}"
            )));
        };
        // Pure planning round-trip: the raw host event never crosses — the
        // provider only sees the action payload with a null event.
        let value = exchange(
            client_ready(self)?,
            &wire::Request::Call(PluginCall::action(call_info.action, Value::Null)),
        )?;
        let mut result: Value = value;
        let params = result.get_mut("result").map(Value::take).ok_or_else(|| {
            PluginError::other(
                "remote-control planner returned a malformed action result: missing result"
                    .to_owned(),
            )
        })?;
        if !params.is_object() {
            return Err(PluginError::other(
                "remote-control planner returned a malformed action result: result is not an object"
                    .to_owned(),
            ));
        }
        let answer_value = call(kind.method(), params)?;
        answer(if kind == PlanKind::CommandRun {
            json!({ "outcome": answer_value })
        } else {
            answer_value
        })
    }

    fn event(&mut self, _context: &PluginContext, _event: DomainEventEnvelope) -> PluginResult<()> {
        Ok(())
    }

    fn shutdown(&mut self, _context: &PluginContext) -> PluginResult<()> {
        match self.client.take() {
            Some(mut client) => exchange(&mut client, &wire::Request::Shutdown).map(|_| ()),
            None => Ok(()),
        }
    }
}

fn main() -> PluginResult<()> {
    run_process_plugin::<RemoteControl>()
}
