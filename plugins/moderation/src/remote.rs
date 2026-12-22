//! Remote moderation classifier access through the project-owned provider.
//!
//! Mirrors the textintel plugin's client: one pinned provider session shared
//! across threads behind a mutex (the classifier is provider-process-global,
//! so per-thread sessions would each pay the multi-second model load and the
//! warmup thread's load would never reach the event thread's process).

use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;
use tiktools_plugin_sdk::{PluginError, PluginResult};

use crate::classify::ModerationEvidence;
use crate::prebind_modules::moderation::ModerationClient;
use crate::settings::ModerationSettings;

static CLIENT: Mutex<Option<ModerationClient>> = Mutex::new(None);

fn other(message: impl Into<String>) -> PluginError {
    PluginError::other(message.into())
}

fn with_client<R>(
    call: impl FnOnce(&mut ModerationClient) -> prebind::Result<R>,
) -> PluginResult<R> {
    let mut guard = CLIENT.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if guard.is_none() {
        *guard = Some(
            crate::prebind_modules::moderation::connect_with_timeout(Duration::from_secs(20))
                .map_err(|error| other(format!("could not start the moderation provider: {error}")))?,
        );
    }
    call(guard.as_mut().expect("session installed above"))
        .map_err(|error| other(format!("moderation provider call failed: {error}")))
}

/// Loads the classifier inside the provider (engine + tokenizer + ONNX
/// session + warm-up pass). Blocks for the multi-second load, exactly like
/// the previous in-process load on the loader thread.
pub fn load(model_dir: &std::path::Path) -> PluginResult<()> {
    with_client(|client| client.load(model_dir.to_string_lossy().into_owned()))
}

/// Zero-size stand-in for the previously in-process classifier: the plugin's
/// loader/progress state machine is unchanged, only the inference lives in
/// the provider. Method signatures match the old ones so call sites diff
/// minimally.
pub struct RemoteClassifier;

impl RemoteClassifier {
    pub fn classify(
        &self,
        text: &str,
        settings: &ModerationSettings,
    ) -> anyhow::Result<ModerationEvidence> {
        let settings_json = serde_json::to_string(&settings.to_value())
            .unwrap_or_else(|_| "null".to_owned());
        let json = with_client(|client| client.classify(text.to_owned(), settings_json))
            .map_err(|error| anyhow::anyhow!("{error}"))?;
        let value: Value = serde_json::from_str(&json)
            .map_err(|error| anyhow::anyhow!("evidence decoding failed: {error}"))?;
        ModerationEvidence::from_json(&value)
            .ok_or_else(|| anyhow::anyhow!("evidence payload was not the stable shape"))
    }
}
