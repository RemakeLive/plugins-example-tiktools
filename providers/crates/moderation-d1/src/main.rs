//! Project-owned Prebind provider carrying the moderation decision model:
//! ort + tokenizers + ndarray + the textintel preprocessing engine compile
//! into this pinned binary exactly once, and the plugin consumes severity
//! classifications over bounded IPC as a thin client.

mod contract;

fn main() -> prebind::Result<()> {
    prebind::serve(contract::moderation_service::ModerationService(
        contract::moderation_service::ModerationProvider,
    ))
}
