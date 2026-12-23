#![forbid(unsafe_code)]

/// Wire contract for the rodio playback provider. The audio files never
/// cross IPC: the provider reads them by path on the same machine, exactly
/// like the in-process engine did. Playback of compressed formats decodes
/// inside this process, so the plugin compiles neither rodio nor cpal.
#[prebind::exports(name = "audio", version = 1, api = Audio)]
pub mod audio_service {
    /// Play the file at `path` at `volume` (0.0..=1.0) under the overlap
    /// policy ("allow" | "restart" | "drop"), blocking until playback
    /// finishes — the same semantics the plugin action always had. Returns
    /// the outcome JSON: played, optional reason, activePlayers.
    #[prebind::export]
    pub fn play_file_to_completion(
        path: String,
        volume: f64,
        overlap: String,
    ) -> prebind::Result<String> {
        audio_rodio::play_file_to_completion(&path, volume, &overlap)
    }

    /// Stop every active player; returns how many were stopped.
    #[prebind::export]
    pub fn stop_all() -> prebind::Result<i64> {
        audio_rodio::stop_all()
    }

    /// Playback state snapshot: `{active, paused}` counts.
    #[prebind::export]
    pub fn playback_state() -> prebind::Result<String> {
        audio_rodio::playback_state()
    }
}
