//! Library half of the audio playback provider: the verbatim rodio engine
//! plus the shared engine instance behind the wire methods.

pub mod engine;

use std::sync::OnceLock;

use engine::{AudioEngine, Overlap};

fn other(message: impl Into<String>) -> std::io::Error {
    std::io::Error::other(message.into())
}

fn engine() -> &'static AudioEngine {
    static ENGINE: OnceLock<AudioEngine> = OnceLock::new();
    ENGINE.get_or_init(AudioEngine::new)
}

fn overlap(value: &str) -> Overlap {
    match value {
        "restart" => Overlap::Restart,
        "drop" => Overlap::Drop,
        _ => Overlap::Allow,
    }
}

pub fn play_file_to_completion(
    path: &str,
    volume: f64,
    overlap_policy: &str,
) -> prebind::Result<String> {
    let outcome = engine()
        .play_file_to_completion(
            std::path::Path::new(path),
            volume as f32,
            overlap(overlap_policy),
        )
        .map_err(|error| other(error.to_string()))?;
    serde_json::to_string(&serde_json::json!({
        "played": outcome.played,
        "reason": outcome.reason,
        "activePlayers": outcome.active_players,
    }))
    .map_err(|error| other(error.to_string()))
}

pub fn stop_all() -> prebind::Result<i64> {
    engine()
        .stop_all()
        .map(|stopped| stopped as i64)
        .map_err(|error| other(error.to_string()))
}

pub fn playback_state() -> prebind::Result<String> {
    let (active, paused) = engine()
        .playback_state()
        .map_err(|error| other(error.to_string()))?;
    serde_json::to_string(&serde_json::json!({"active": active, "paused": paused}))
        .map_err(|error| other(error.to_string()))
}
