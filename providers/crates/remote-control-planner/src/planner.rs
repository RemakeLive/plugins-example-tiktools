//! Remote-control pure planner: input validation and parameter shaping for
//! every remote-control action, moved intact from the original plugin. This
//! provider never receives a host channel, raw events or tokens and never
//! chooses a host method — it validates exactly what the original plugin
//! validated and returns the shaped parameters; the thin adapter owns the
//! authorization channel and issues the host call itself.

use serde_json::{json, Map, Value};
use tiktools_plugin_sdk::prelude::*;

use crate::plan::PlanKind;

/// Operations a controller may request. Moderation stays out: the relay and the host refuse it
/// for read-only roles, and this page only offers reads.
const READ_OPERATIONS: &[&str] = &[
    "automation.list",
    "live.status",
    "workflow.list",
    "competition.list",
    "points.read",
    "command.outcome",
];

#[derive(Default)]
pub(crate) struct Planner;

fn text(config: &Map<String, Value>, key: &str, max: usize) -> PluginResult<String> {
    let value = config
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default();
    if value.is_empty() || value.len() > max {
        return Err(PluginError::invalid_request(format!(
            "{key} is required (1 to {max} characters)"
        )));
    }
    Ok(value.to_owned())
}

fn optional_text(
    config: &Map<String, Value>,
    key: &str,
    max: usize,
) -> PluginResult<Option<String>> {
    match config.get(key).and_then(Value::as_str).map(str::trim) {
        None | Some("") => Ok(None),
        Some(value) if value.len() <= max => Ok(Some(value.to_owned())),
        Some(_) => Err(PluginError::invalid_request(format!("{key} is too long"))),
    }
}

fn host_id(config: &Map<String, Value>) -> PluginResult<String> {
    text(config, "hostId", 128)
}

/// Validates the action inputs exactly as the original plugin did and shapes
/// the host-call parameters. Pure: no host call, no fallback, no retry — any
/// rejection here means the effect is never attempted anywhere.
fn prepare(kind: PlanKind, config: &Map<String, Value>) -> PluginResult<Value> {
    match kind {
        PlanKind::HostStart | PlanKind::HostStop | PlanKind::TeamsList => Ok(json!({})),
        PlanKind::TeamCreate => {
            let name = text(config, "name", 80)?;
            Ok(json!({ "name": name }))
        }
        PlanKind::DeviceEnroll => {
            let kind = text(config, "kind", 16)?;
            if kind != "host" && kind != "controller" {
                return Err(PluginError::invalid_request(
                    "kind must be host or controller".to_owned(),
                ));
            }
            let label = text(config, "label", 80)?;
            let mut params = json!({ "kind": kind, "label": label });
            if kind == "host" {
                params["hostId"] = json!(host_id(config)?);
            }
            Ok(params)
        }
        PlanKind::InvitationCreate => {
            let requested_role = text(config, "requestedRole", 32)?;
            let mut params = json!({ "hostId": host_id(config)?, "requestedRole": requested_role });
            if let Some(ttl) = config.get("ttlSeconds").and_then(Value::as_i64) {
                params["ttlSeconds"] = json!(ttl);
            }
            Ok(params)
        }
        PlanKind::RequestsList => {
            let host = host_id(config)?;
            Ok(json!({ "hostId": host }))
        }
        PlanKind::RequestsDecide => {
            let decision = text(config, "decision", 16)?;
            if decision != "approve" && decision != "deny" {
                return Err(PluginError::invalid_request(
                    "decision must be approve or deny".to_owned(),
                ));
            }
            let mut params = json!({
                "hostId": host_id(config)?,
                "requestId": text(config, "requestId", 128)?,
                "decision": decision,
            });
            if let Some(role) = optional_text(config, "role", 32)? {
                params["role"] = json!(role);
            }
            Ok(params)
        }
        PlanKind::GrantsList | PlanKind::PairingsList => {
            let host = host_id(config)?;
            Ok(json!({ "hostId": host }))
        }
        PlanKind::GrantsRevoke => {
            let host = host_id(config)?;
            let grant_id = text(config, "grantId", 128)?;
            let revision = config
                .get("revision")
                .and_then(Value::as_i64)
                .ok_or_else(|| PluginError::invalid_request("revision is required".to_owned()))?;
            Ok(json!({ "hostId": host, "grantId": grant_id, "revision": revision }))
        }
        PlanKind::CommandRun => {
            let operation = text(config, "operation", 64)?;
            if !READ_OPERATIONS.contains(&operation.as_str()) {
                return Err(PluginError::invalid_request(format!(
                    "operation {operation} is not offered on this page"
                )));
            }
            let args = config.get("args").cloned().unwrap_or_else(|| json!({}));
            if !args.is_object() {
                return Err(PluginError::invalid_request(
                    "args must be an object".to_owned(),
                ));
            }
            Ok(json!({ "hostId": host_id(config)?, "operation": operation, "args": args }))
        }
    }
}

impl Plugin for Planner {
    fn action(&mut self, _context: &PluginContext, call: ActionCall) -> PluginResult<ActionResult> {
        let action_type = call.action_type().unwrap_or_default();
        let Some(kind) = PlanKind::from_action(action_type) else {
            return Err(PluginError::unsupported(action_type));
        };
        let params = prepare(kind, call.config())?;
        Ok(ActionResult::default().result(params))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(entries: &[(&str, Value)]) -> Map<String, Value> {
        entries
            .iter()
            .map(|(key, value)| ((*key).to_owned(), value.clone()))
            .collect()
    }

    #[test]
    fn host_identifiers_are_trimmed_and_bounded() {
        let mut cfg = Map::new();
        assert!(host_id(&cfg).is_err());
        cfg.insert("hostId".into(), json!("   "));
        assert!(host_id(&cfg).is_err());
        cfg.insert("hostId".into(), json!("a".repeat(129)));
        assert!(host_id(&cfg).is_err());
        cfg.insert("hostId".into(), json!(" host-1 "));
        assert_eq!(host_id(&cfg).unwrap(), "host-1");
    }

    #[test]
    fn only_read_operations_are_offered() {
        assert!(READ_OPERATIONS.contains(&"automation.list"));
        assert!(!READ_OPERATIONS.contains(&"automation.delete"));
        assert!(!READ_OPERATIONS.contains(&"points.adjust"));
    }

    #[test]
    fn parameterless_operations_prepare_empty_objects() {
        for kind in [PlanKind::HostStart, PlanKind::HostStop, PlanKind::TeamsList] {
            assert_eq!(prepare(kind, &Map::new()).unwrap(), json!({}));
        }
    }

    #[test]
    fn team_create_shapes_the_exact_params() {
        let cfg = config(&[("name", json!("  team one  "))]);
        assert_eq!(
            prepare(PlanKind::TeamCreate, &cfg).unwrap(),
            json!({ "name": "team one" })
        );
    }

    #[test]
    fn invalid_operation_is_rejected_before_any_effect() {
        let cfg = config(&[
            ("hostId", json!("host-1")),
            ("operation", json!("automation.delete")),
        ]);
        assert!(prepare(PlanKind::CommandRun, &cfg).is_err());
        let cfg = config(&[
            ("hostId", json!("host-1")),
            ("operation", json!("points.adjust")),
        ]);
        assert!(prepare(PlanKind::CommandRun, &cfg).is_err());
    }

    #[test]
    fn command_run_rejects_non_object_args_and_accepts_missing_args() {
        let cfg = config(&[
            ("hostId", json!("host-1")),
            ("operation", json!("live.status")),
            ("args", json!("not-an-object")),
        ]);
        assert!(prepare(PlanKind::CommandRun, &cfg).is_err());
        let cfg = config(&[
            ("hostId", json!("host-1")),
            ("operation", json!("live.status")),
        ]);
        assert_eq!(
            prepare(PlanKind::CommandRun, &cfg).unwrap(),
            json!({ "hostId": "host-1", "operation": "live.status", "args": {} })
        );
    }

    #[test]
    fn optional_role_is_nullable_but_bounded() {
        let cfg = config(&[
            ("hostId", json!("host-1")),
            ("requestId", json!("req-1")),
            ("decision", json!("approve")),
        ]);
        let params = prepare(PlanKind::RequestsDecide, &cfg).unwrap();
        assert!(params.get("role").is_none());
        let cfg = config(&[
            ("hostId", json!("host-1")),
            ("requestId", json!("req-1")),
            ("decision", json!("approve")),
            ("role", json!("  ")),
        ]);
        assert!(prepare(PlanKind::RequestsDecide, &cfg)
            .unwrap()
            .get("role")
            .is_none());
        let cfg = config(&[
            ("hostId", json!("host-1")),
            ("requestId", json!("req-1")),
            ("decision", json!("approve")),
            ("role", json!("x".repeat(33))),
        ]);
        assert!(prepare(PlanKind::RequestsDecide, &cfg).is_err());
    }

    #[test]
    fn invalid_decision_and_kind_and_missing_revision_are_rejected() {
        let cfg = config(&[
            ("hostId", json!("host-1")),
            ("requestId", json!("req-1")),
            ("decision", json!("maybe")),
        ]);
        assert!(prepare(PlanKind::RequestsDecide, &cfg).is_err());
        let cfg = config(&[("kind", json!("device")), ("label", json!("x"))]);
        assert!(prepare(PlanKind::DeviceEnroll, &cfg).is_err());
        let cfg = config(&[("hostId", json!("host-1")), ("grantId", json!("g-1"))]);
        assert!(prepare(PlanKind::GrantsRevoke, &cfg).is_err());
    }

    #[test]
    fn unknown_actions_are_not_plan_kinds() {
        assert_eq!(
            PlanKind::from_action("tiktools.remote-control.status"),
            None
        );
        assert_eq!(
            PlanKind::from_action("tiktools.remote-control.host.start").unwrap(),
            PlanKind::HostStart
        );
    }
}
