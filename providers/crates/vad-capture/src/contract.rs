#![forbid(unsafe_code)]

/// Wire contract for the VAD capture provider. The microphone stream never
/// crosses IPC: raw audio is windowed and classified inside this provider
/// process exactly where the capture thread always ran, and only speech
/// transitions and status snapshots cross the wire.
#[prebind::exports(name = "vad", version = 1, api = Vad)]
pub mod vad_service {
    /// Open the default input and start the capture worker. Returns the
    /// start outcome JSON (`alreadyRunning` distinguishes the early return
    /// the plugin action always had).
    #[prebind::export]
    pub fn start(sensitivity: f64) -> prebind::Result<String> {
        vad_capture::start(sensitivity)
    }

    /// Request capture stop; a speaking episode yields one final
    /// speech-ended transition, exactly like the in-process stop.
    #[prebind::export]
    pub fn stop() -> prebind::Result<()> {
        vad_capture::stop()
    }

    /// Status snapshot JSON: running, speaking, noiseFloor, lastRms, error.
    #[prebind::export]
    pub fn status() -> prebind::Result<String> {
        vad_capture::status()
    }

    /// Drain every pending speech transition as a JSON array.
    #[prebind::export]
    pub fn drain_events() -> prebind::Result<String> {
        vad_capture::drain_events()
    }
}
