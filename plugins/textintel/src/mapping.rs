//! Text-view rendering for the TextIntel annotations.
//!
//! The fingerprint-to-annotation mapping moved into the project-owned
//! `textintel-engine` Prebind provider together with the engine (see
//! `providers/crates/textintel-engine`): it depends on textintel types that
//! no longer compile into this plugin. What remains here is the pure
//! annotation-to-view rendering, which consumes stable annotation JSON only.

use serde_json::Value;
use tiktools_plugin_sdk::{TextPronunciation, TextView};

/// Version of this stable mapping. Bumped deliberately when the emitted
/// `intel` shape changes incompatibly.
pub const INTEL_SCHEMA_VERSION: u32 = 3;

pub fn truncate_chars(text: &str, max_chars: usize) -> (String, bool) {
    if text.chars().count() <= max_chars {
        return (text.to_owned(), false);
    }
    (text.chars().take(max_chars).collect::<String>(), true)
}

/// Builds the canonical `comment` text view from a comment annotation.
/// Skip-policy annotations (empty text with `speak: false`) still produce a
/// view: views are canonical for spoken text, so dropping the view would drop
/// the policy and let TTS fall back to the raw message.
pub fn comment_view(annotation: &Value) -> Option<TextView> {
    let tts = annotation.get("tts")?;
    let text = tts.get("text").and_then(Value::as_str)?;
    let speak = tts.get("speak").and_then(Value::as_bool).unwrap_or(true);
    if text.trim().is_empty() && speak {
        return None;
    }
    let mut view = TextView::new(
        text,
        tts.get("source")
            .and_then(Value::as_str)
            .unwrap_or("comment"),
    );
    view.speak = speak;
    if let Some(reason) = tts.get("reason").and_then(Value::as_str) {
        view.reason = Some(reason.to_owned());
    }
    if let Some(language) = tts.get("language").and_then(Value::as_str) {
        view.language = Some(language.to_owned());
        view.confidence = tts.get("confidence").and_then(Value::as_f64);
    }
    Some(view)
}

/// Builds the canonical `nickname` text view, carrying pronunciation evidence
/// separately from the spoken text selection.
pub fn nickname_view(annotation: &Value) -> Option<TextView> {
    let tts = annotation.get("tts")?;
    let text = tts.get("text").and_then(Value::as_str)?;
    if text.trim().is_empty() {
        return None;
    }
    let mut view = TextView::new(
        text,
        tts.get("source")
            .and_then(Value::as_str)
            .unwrap_or("nickname"),
    );
    if let Some(language) = tts.get("language").and_then(Value::as_str) {
        view.language = Some(language.to_owned());
        view.confidence = tts.get("confidence").and_then(Value::as_f64);
    }
    if let Some(phonetic) = tts.get("phonetic") {
        let pronunciation = TextPronunciation {
            ipa: phonetic
                .get("ipa")
                .and_then(Value::as_str)
                .map(str::to_owned),
            language: phonetic
                .get("language")
                .and_then(Value::as_str)
                .map(str::to_owned),
            dialect: phonetic
                .get("dialect")
                .and_then(Value::as_str)
                .map(str::to_owned),
            confidence: phonetic.get("confidence").and_then(Value::as_f64),
        };
        if pronunciation.ipa.is_some()
            || pronunciation.language.is_some()
            || pronunciation.dialect.is_some()
            || pronunciation.confidence.is_some()
        {
            view.pronunciation = Some(pronunciation);
        }
    }
    Some(view)
}
