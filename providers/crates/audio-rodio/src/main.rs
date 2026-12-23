//! Project-owned Prebind provider carrying rodio + cpal audio playback.
//! The plugin consumes playback outcomes over bounded IPC as a thin client
//! and no longer compiles the audio backend.

mod contract;

fn main() -> prebind::Result<()> {
    prebind::serve(contract::audio_service::AudioService(
        contract::audio_service::AudioProvider,
    ))
}
