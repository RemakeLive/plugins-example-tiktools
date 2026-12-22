//! Project-owned Prebind provider carrying rodio/cpal microphone capture
//! plus the VAD state machine. The plugin consumes speech transitions over
//! bounded IPC and no longer compiles the audio capture stack.

mod contract;

fn main() -> prebind::Result<()> {
    prebind::serve(contract::vad_service::VadService(contract::vad_service::VadProvider))
}
