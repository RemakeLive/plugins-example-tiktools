//! Overlay automation actions.
//!
//! The host invokes these through the plugin action path. An overlay alert is
//! published as a domain event on the `overlay.alert` topic — optionally
//! namespaced per document — so every widget document subscribed to it renders
//! the alert through the exact same broadcast path as live traffic. No
//! separate channel exists to bypass origin, topic or token validation.

use super::state::GatewayState;
use tiktools_plugin_sdk::tiktools_plugin_api::manifest::is_valid_event_subscription;
use tiktools_plugin_sdk::{ActionCall, ActionResult, PluginError, PluginResult};
use tiktools_plugin_sdk::DomainEventEnvelope;

pub(crate) const OVERLAY_ALERT_ACTION: &str = "event-gateway.overlay-alert";
pub(crate) const OVERLAY_ALERT_TOPIC: &str = "overlay.alert";

/// Longest accepted alert text; widget documents render inside a bounded
/// layout, and the automation editor already keeps interpolated output small.
const MAX_ALERT_TEXT_LEN: usize = 512;
const DEFAULT_DURATION_MS: u64 = 5_000;
const MAX_DURATION_MS: u64 = 60_000;

fn invalid(reason: &str) -> PluginError {
    PluginError::other(format!("invalid overlay alert: {reason}"))
}

fn read_document(config: &serde_json::Map<String, serde_json::Value>) -> PluginResult<Option<String>> {
    let Some(value) = config.get("document") else {
        return Ok(None);
    };
    let document = value
        .as_str()
        .ok_or_else(|| invalid("document must be a string"))?
        .trim();
    if document.is_empty() {
        return Ok(None);
    }
    // The document id becomes one topic segment, so it must itself be a valid
    // subscription-shaped token rather than arbitrary text.
    if !is_valid_event_subscription(document) || document.contains('*') {
        return Err(invalid("document must be a plain topic token"));
    }
    Ok(Some(document.to_owned()))
}

fn read_duration_ms(config: &serde_json::Map<String, serde_json::Value>) -> PluginResult<u64> {
    let Some(value) = config.get("durationMs") else {
        return Ok(DEFAULT_DURATION_MS);
    };
    let duration = value
        .as_u64()
        .or_else(|| value.as_str().and_then(|text| text.trim().parse().ok()))
        .ok_or_else(|| invalid("durationMs must be a number"))?;
    if duration == 0 || duration > MAX_DURATION_MS {
        return Err(invalid("durationMs out of range"));
    }
    Ok(duration)
}

/// Validates the alert configuration and publishes it for overlay widgets.
pub(crate) fn overlay_alert(state: &GatewayState, call: &ActionCall) -> PluginResult<ActionResult> {
    let config = call.config();
    let text = config
        .get("text")
        .and_then(serde_json::Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .ok_or_else(|| invalid("text is required"))?;
    if text.len() > MAX_ALERT_TEXT_LEN {
        return Err(invalid("text is too long"));
    }
    let duration_ms = read_duration_ms(config)?;
    let document = read_document(config)?;
    let topic = match &document {
        Some(document) => format!("{OVERLAY_ALERT_TOPIC}.{document}"),
        None => OVERLAY_ALERT_TOPIC.to_owned(),
    };
    state.publish(DomainEventEnvelope::new(
        topic,
        serde_json::json!({
            "text": text,
            "durationMs": duration_ms,
        }),
    ));
    Ok(ActionResult {
        summary: Some("overlay alert published".to_owned()),
        ..ActionResult::default()
    })
}

pub(crate) fn dispatch_overlay_action(state: &GatewayState, call: &ActionCall) -> PluginResult<ActionResult> {
    match call.action_type() {
        Some(OVERLAY_ALERT_ACTION) => overlay_alert(state, call),
        other => Err(PluginError::unsupported(format!(
            "action {}",
            other.unwrap_or("<missing>")
        ))),
    }
}
