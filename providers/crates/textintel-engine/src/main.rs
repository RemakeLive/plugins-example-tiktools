//! Project-owned Prebind provider carrying the textintel engine.
//!
//! The heavy `textintel` dependency compiles into this pinned binary exactly
//! once; plugins consume the analysis pipeline over IPC as thin clients.
//! The engine-instantiation and fingerprint-mapping code is extracted
//! verbatim from the plugin so behaviour is byte-for-byte identical.

use std::sync::Mutex;

mod contract;
mod mapping;
mod settings;
mod text;

use settings::{EngineMode, TextIntelSettings};

static ENGINE: Mutex<Option<textintel::TextIntelligence>> = Mutex::new(None);

fn other(message: impl Into<String>) -> std::io::Error {
    std::io::Error::other(message.into())
}

fn build(mode: EngineMode) -> prebind::Result<()> {
    let engine = match mode {
        EngineMode::Default => textintel::TextIntelligence::default(),
        EngineMode::ProductionLocalLite | EngineMode::ProductionLocal => {
            let config = textintel::EngineConfig {
                beam_width: 8,
                ..Default::default()
            };
            textintel::TextIntelligence::builder()
                .config(config)
                .production_local()
                .build()
                .map_err(|error| other(format!("could not build the textintel engine: {error}")))?
        }
    };
    *ENGINE.lock().map_err(|_| other("engine lock poisoned"))? = Some(engine);
    Ok(())
}

fn parse_settings(json: &str) -> prebind::Result<TextIntelSettings> {
    let value: serde_json::Value =
        serde_json::from_str(json).map_err(|error| other(format!("invalid settings json: {error}")))?;
    Ok(TextIntelSettings::from_value(&value))
}

fn analyze(input: &str) -> prebind::Result<textintel::MessageFingerprint> {
    let guard = ENGINE.lock().map_err(|_| other("engine lock poisoned"))?;
    let engine = guard.as_ref().ok_or_else(|| other("engine is not built"))?;
    engine
        .analyze(input)
        .map_err(|error| other(format!("analysis failed: {error}")))
}

fn emit(value: serde_json::Value) -> prebind::Result<String> {
    serde_json::to_string(&value).map_err(|error| other(format!("annotation encoding failed: {error}")))
}

fn main() -> prebind::Result<()> {
    prebind::serve(contract::textintel_service::TextIntelService(
        contract::textintel_service::TextIntelProvider,
    ))
}
