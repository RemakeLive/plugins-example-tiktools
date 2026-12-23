//! Library half of the moderation provider: the moved engine/tokenizer/model
//! code plus the shared state behind the wire methods. Exposed as a library
//! so the model-in-the-loop parity tests that moved with the code keep
//! compiling against it verbatim.

pub mod classify;
pub mod model;
pub mod prompt;
pub mod settings;
pub mod tokenizer;

use std::sync::Mutex;

use classify::ModerationClassifier;
use settings::ModerationSettings;
use tokenizer::Tokenizer;

static CLASSIFIER: Mutex<Option<ModerationClassifier>> = Mutex::new(None);

fn other(message: impl Into<String>) -> std::io::Error {
    std::io::Error::other(message.into())
}

pub fn load(model_dir: &std::path::Path) -> prebind::Result<()> {
    let tokenizer = Tokenizer::from_file(&model_dir.join("tokenizer.json"))
        .map_err(|error| other(error.to_string()))?;
    let mut classifier = ModerationClassifier::load(model_dir, tokenizer)
        .map_err(|error| other(format!("could not load the model: {error}")))?;
    // Same warm-up classification as the previous in-process loader: lazy
    // first-use inference costs are paid here, not on the first real event.
    let _ = classifier.classify("warm up", &ModerationSettings::default());
    *CLASSIFIER.lock().map_err(|_| other("classifier lock poisoned"))? = Some(classifier);
    Ok(())
}

pub fn is_ready() -> bool {
    CLASSIFIER
        .lock()
        .map(|guard| guard.is_some())
        .unwrap_or(false)
}

pub fn classify(text: &str, settings_json: &str) -> prebind::Result<String> {
    let value: serde_json::Value = serde_json::from_str(settings_json)
        .map_err(|error| other(format!("invalid settings json: {error}")))?;
    let settings = ModerationSettings::from_value(&value);
    let mut guard = CLASSIFIER.lock().map_err(|_| other("classifier lock poisoned"))?;
    let classifier = guard
        .as_mut()
        .ok_or_else(|| other("classifier is not loaded"))?;
    let evidence = classifier
        .classify(text, &settings)
        .map_err(|error| other(format!("classification failed: {error}")))?;
    serde_json::to_string(&evidence.to_json())
        .map_err(|error| other(format!("evidence encoding failed: {error}")))
}
