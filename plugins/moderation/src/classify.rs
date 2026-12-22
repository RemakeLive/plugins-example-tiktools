//! Moderation evidence types and the stable annotation shape.
//!
//! The classify pipeline itself (textintel preprocessing, LFM2 tokenizer,
//! d1 ONNX session) moved into the project-owned `moderation-d1` Prebind
//! provider together with every heavy dependency. What remains here is the
//! pure evidence data type the host-facing enrichment and the decision
//! stage consume, plus the annotation wrapper — neither depends on the
//! inference crates that no longer compile into this plugin.

use serde_json::{json, Value};

#[derive(Debug, Clone)]
pub struct ModerationEvidence {
    pub severity: String,
    pub severity_index: usize,
    pub confidence: f64,
    pub probabilities: Vec<(String, f64)>,
    pub transformed_input: bool,
    pub latency_ms: u64,
}

impl ModerationEvidence {
    pub fn to_json(&self) -> Value {
        let probabilities: serde_json::Map<String, Value> = self
            .probabilities
            .iter()
            .map(|(name, p)| (name.clone(), json!(p)))
            .collect();
        json!({
            "schemaVersion": 1,
            "provider": "d1-omni-600m",
            "severity": self.severity,
            "severityIndex": self.severity_index,
            "confidence": self.confidence,
            "probabilities": probabilities,
            "transformedInput": self.transformed_input,
            "latencyMs": self.latency_ms,
        })
    }

    /// Parses the provider's evidence payload (the exact shape `to_json`
    /// emits) back into the typed evidence the plugin logic consumes.
    pub fn from_json(value: &Value) -> Option<Self> {
        let probabilities = value
            .get("probabilities")?
            .as_object()?
            .iter()
            .filter_map(|(name, p)| p.as_f64().map(|p| (name.clone(), p)))
            .collect();
        Some(Self {
            severity: value.get("severity")?.as_str()?.to_owned(),
            severity_index: value.get("severityIndex")?.as_u64()? as usize,
            confidence: value.get("confidence")?.as_f64()?,
            probabilities,
            transformed_input: value
                .get("transformedInput")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            latency_ms: value.get("latencyMs").and_then(Value::as_u64).unwrap_or(0),
        })
    }
}

/// The provider-native evidence payload merged under
/// `event.intel.providers.moderation`.
pub fn moderation_annotation(evidence: &ModerationEvidence) -> Value {
    json!({"comment": {"moderation": evidence.to_json()}})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evidence_serializes_the_stable_shape() {
        let evidence = ModerationEvidence {
            severity: "high".to_owned(),
            severity_index: 2,
            confidence: 0.9,
            probabilities: vec![
                ("low".to_owned(), 0.02),
                ("medium".to_owned(), 0.08),
                ("high".to_owned(), 0.9),
            ],
            transformed_input: true,
            latency_ms: 42,
        };
        let json = evidence.to_json();
        assert_eq!(json["severity"], "high");
        assert_eq!(json["probabilities"]["high"], 0.9);
        assert_eq!(json["transformedInput"], true);
        assert_eq!(json["provider"], "d1-omni-600m");
    }

    #[test]
    fn evidence_round_trips_through_the_wire_shape() {
        let evidence = ModerationEvidence {
            severity: "medium".to_owned(),
            severity_index: 1,
            confidence: 0.5,
            probabilities: vec![("low".to_owned(), 0.4), ("medium".to_owned(), 0.5)],
            transformed_input: false,
            latency_ms: 7,
        };
        let parsed = ModerationEvidence::from_json(&evidence.to_json()).expect("round trip");
        assert_eq!(parsed.severity, "medium");
        assert_eq!(parsed.severity_index, 1);
        assert_eq!(parsed.probabilities.len(), 2);
    }
}
