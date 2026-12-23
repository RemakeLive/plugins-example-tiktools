//! Remote moderation classifier access through the project-owned provider.
//!
//! Mirrors the textintel plugin's client: one pinned provider session shared
//! across threads behind a mutex (the classifier is provider-process-global,
//! so per-thread sessions would each pay the multi-second model load and the
//! warmup thread's load would never reach the event thread's process).

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;
use tiktools_plugin_sdk::{PluginError, PluginResult};

use crate::classify::ModerationEvidence;
use crate::prebind_modules::moderation::ModerationClient;
use crate::settings::ModerationSettings;

struct Session {
    client: Option<ModerationClient>,
    model_dir: Option<PathBuf>,
}

static SESSION: Mutex<Session> = Mutex::new(Session {
    client: None,
    model_dir: None,
});

fn other(message: impl Into<String>) -> PluginError {
    PluginError::other(message.into())
}

/// Transport and protocol failures carry any io error kind except `Other`
/// (pinned Micro reports provider method errors as `Other` over a still-open
/// transport); those poison the channel, so the session must be dropped —
/// the next caller connects a fresh one instead of reusing a dead client.
fn drop_failed_transport<T, R>(client: &mut Option<T>, result: &prebind::Result<R>) {
    if result
        .as_ref()
        .is_err_and(|error| error.kind() != std::io::ErrorKind::Other)
    {
        *client = None;
    }
}

impl Session {
    fn connect(&mut self) -> PluginResult<()> {
        if self.client.is_none() {
            self.client = Some(
                crate::prebind_modules::moderation::connect_with_timeout(Duration::from_secs(20))
                    .map_err(|error| {
                    other(format!("could not start the moderation provider: {error}"))
                })?,
            );
        }
        Ok(())
    }

    fn call<R>(
        &mut self,
        call: impl FnOnce(&mut ModerationClient) -> prebind::Result<R>,
    ) -> PluginResult<R> {
        self.connect()?;
        let result = call(self.client.as_mut().expect("session installed above"));
        drop_failed_transport(&mut self.client, &result);
        result.map_err(|error| other(format!("moderation provider call failed: {error}")))
    }

    /// A freshly connected client has never loaded the classifier, so when
    /// the session was dropped after a transport failure the remembered
    /// model directory is loaded again before classifying. Method errors
    /// surface unchanged; no failed action is retried inline.
    fn restore_model(&mut self) -> PluginResult<()> {
        if self.client.is_none() {
            if let Some(model_dir) = self.model_dir.clone() {
                // A failed reload must not leave the unloaded client behind:
                // retaining it would skip restore_model on the next call and
                // classify against a provider that never had the model.
                let result =
                    self.call(|client| client.load(model_dir.to_string_lossy().into_owned()));
                if result.is_err() {
                    self.client = None;
                }
                result?;
            }
        }
        Ok(())
    }
}

/// Loads the classifier inside the provider (engine + tokenizer + ONNX
/// session + warm-up pass). Blocks for the multi-second load, exactly like
/// the previous in-process load on the loader thread.
pub fn load(model_dir: &Path) -> PluginResult<()> {
    let mut session = SESSION
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    session.call(|client| client.load(model_dir.to_string_lossy().into_owned()))?;
    session.model_dir = Some(model_dir.to_owned());
    Ok(())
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
        let mut session = SESSION
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        session
            .restore_model()
            .map_err(|error| anyhow::anyhow!("{error}"))?;
        let settings_json =
            serde_json::to_string(&settings.to_value()).unwrap_or_else(|_| "null".to_owned());
        // Ordinary classify method failures retain the session: the provider
        // still holds the loaded model, and restore_model covers the dropped
        // transport case before this call is ever reached.
        let json = session
            .call(|client| client.classify(text.to_owned(), settings_json))
            .map_err(|error| anyhow::anyhow!("{error}"))?;
        let value: Value = serde_json::from_str(&json)
            .map_err(|error| anyhow::anyhow!("evidence decoding failed: {error}"))?;
        ModerationEvidence::from_json(&value)
            .ok_or_else(|| anyhow::anyhow!("evidence payload was not the stable shape"))
    }
}

#[cfg(test)]
mod tests {
    use super::drop_failed_transport;

    #[test]
    fn method_errors_retain_the_session() {
        let mut client = Some(());
        let result: prebind::Result<()> = Err(std::io::Error::other("no model loaded"));
        drop_failed_transport(&mut client, &result);
        assert!(client.is_some());
    }

    #[test]
    fn transport_errors_drop_the_session() {
        for kind in [std::io::ErrorKind::TimedOut, std::io::ErrorKind::BrokenPipe] {
            let mut client = Some(());
            let result: prebind::Result<()> = Err(std::io::Error::from(kind));
            drop_failed_transport(&mut client, &result);
            assert!(client.is_none(), "{kind:?} must drop the session");
        }
    }

    #[test]
    fn successful_calls_retain_the_session() {
        let mut client = Some(());
        let result: prebind::Result<()> = Ok(());
        drop_failed_transport(&mut client, &result);
        assert!(client.is_some());
    }
}
