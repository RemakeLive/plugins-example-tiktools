#![forbid(unsafe_code)]
// Release plugin executables must not allocate a console on Windows; the
// host launches them with CREATE_NO_WINDOW and talks over piped stdio.
#![cfg_attr(
    all(target_os = "windows", not(debug_assertions)),
    windows_subsystem = "windows"
)]

//! Cross-platform voice activity detector, now a thin consumer of the
//! project-owned `vad-capture` Prebind provider. The microphone capture,
//! windowed RMS tracking and the adaptive noise-floor state machine moved
//! into the provider verbatim (rodio/cpal no longer compile into this
//! plugin); what remains is the process-plugin protocol surface: action
//! dispatch, the poll loop emitting `vad.speech-started` /
//! `vad.speech-ended`, and shutdown propagation. Event names, payloads and
//! the action result shapes are unchanged.

use serde_json::{json, Map, Value};
use tiktools_plugin_sdk::prelude::*;

#[path = "../.prebind/modules.rs"]
// Generated bindings expose the full typed client surface; this
// consumer uses only a subset, and generated code is not edited.
#[allow(dead_code)]
mod prebind_modules;

use std::sync::Mutex;
use std::time::Duration;

use prebind_modules::vad::VadClient;

/// One pinned provider session shared between actions and the poll loop:
/// the capture state is provider-process-global, exactly like the previous
/// in-process shared state.
static CLIENT: Mutex<Option<VadClient>> = Mutex::new(None);

fn with_client<R>(call: impl FnOnce(&mut VadClient) -> prebind::Result<R>) -> PluginResult<R> {
    let mut guard = CLIENT
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if guard.is_none() {
        *guard = Some(
            prebind_modules::vad::connect_with_timeout(Duration::from_secs(20)).map_err(
                |error| PluginError::other(format!("could not start the vad provider: {error}")),
            )?,
        );
    }
    // Pinned Micro reports provider method errors as `ErrorKind::Other` over
    // a still-open transport; transport/protocol errors carry any other kind
    // and poison the channel, so the dead session is dropped. The microphone
    // is never restarted automatically after a crash: a new status/poll
    // session simply reads idle provider state, and only the next explicit
    // start action reacquires the capture.
    let result = call(guard.as_mut().expect("session installed above"));
    if result
        .as_ref()
        .is_err_and(|error| error.kind() != std::io::ErrorKind::Other)
    {
        *guard = None;
    }
    result.map_err(|error| PluginError::other(error.to_string()))
}

#[derive(Default)]
struct VadPlugin {}

impl VadPlugin {
    fn start(&mut self, config: &Map<String, Value>) -> PluginResult<ActionResult> {
        let sensitivity = config
            .get("sensitivity")
            .and_then(|value| {
                value
                    .as_f64()
                    .or_else(|| value.as_str()?.parse::<f64>().ok())
            })
            .unwrap_or(0.5);
        // Capture device errors surface through the wire unchanged, but the
        // already-running early return is a successful outcome in both
        // worlds, so it is distinguished by the payload rather than the
        // error channel.
        let outcome_json = with_client(|client| client.start(sensitivity))?;
        let outcome: Value = serde_json::from_str(&outcome_json)
            .map_err(|error| PluginError::other(format!("invalid start outcome: {error}")))?;
        if outcome.get("alreadyRunning").and_then(Value::as_bool) == Some(true) {
            return Ok(
                ActionResult::summary("VAD is already running").result(json!({
                    "running": true,
                    "speaking": outcome.get("speaking").cloned().unwrap_or(Value::Null),
                })),
            );
        }
        Ok(
            ActionResult::summary("voice activity detection started").result(json!({
                "running": true,
                "sensitivity": sensitivity,
            })),
        )
    }

    fn stop(&mut self) -> PluginResult<ActionResult> {
        with_client(|client| client.stop())?;
        Ok(
            ActionResult::summary("voice activity detection stopping").result(json!({
                "running": false,
            })),
        )
    }

    fn status(&mut self) -> PluginResult<ActionResult> {
        let status_json = with_client(|client| client.status())?;
        let status: Value = serde_json::from_str(&status_json)
            .map_err(|error| PluginError::other(format!("invalid status payload: {error}")))?;
        let running = status
            .get("running")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        Ok(ActionResult::summary(if running {
            "VAD is running"
        } else {
            "VAD is stopped"
        })
        .result(status))
    }
}

impl Plugin for VadPlugin {
    fn action(&mut self, _context: &PluginContext, call: ActionCall) -> PluginResult<ActionResult> {
        match call.action_type() {
            Some("vad.start") => self.start(call.config()),
            Some("vad.stop") => self.stop(),
            Some("vad.status") => self.status(),
            Some(action) => Err(PluginError::unsupported(action)),
            None => Err(PluginError::invalid_request("action has no typeId")),
        }
    }

    fn poll(&mut self, _context: &PluginContext) -> PluginResult<PollResult> {
        let mut result = PollResult::default();
        let events_json = with_client(|client| client.drain_events())?;
        let events: Vec<Value> = serde_json::from_str(&events_json)
            .map_err(|error| PluginError::other(format!("invalid events payload: {error}")))?;
        for event in events {
            let event_type = event
                .get("event")
                .and_then(Value::as_str)
                .unwrap_or_default();
            result = result.event(PluginEvent::new(
                event_type,
                json!({
                    "speaking": event.get("speaking").cloned().unwrap_or(Value::Null),
                    "noiseFloor": event.get("noiseFloor").cloned().unwrap_or(Value::Null),
                }),
            )?);
        }
        Ok(result)
    }

    fn shutdown(&mut self, _context: &PluginContext) -> PluginResult<()> {
        // Best-effort stop propagation, mirroring the previous stop-request
        // flag; provider teardown also happens when this process exits.
        let _ = with_client(|client| client.stop());
        Ok(())
    }
}

tiktools_process_plugin!(VadPlugin);

#[cfg(test)]
mod tests {
    #[test]
    fn manifest_is_valid_and_cli_first() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("plugin.json");
        let source = std::fs::read_to_string(path).unwrap();
        let manifest = tiktools_plugin_api::manifest::PluginManifest::from_json_str(&source)
            .unwrap_or_else(|error| panic!("manifest should parse: {error}"));
        assert_eq!(manifest.id, "vad");
        assert_eq!(manifest.cli_commands.len(), 3);
        assert!(source.contains("vad.speech-started"));
    }
}
