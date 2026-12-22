#![forbid(unsafe_code)]

/// Wire contract for the moderation decision-model provider. This file is
/// the input to `cargo prebind export` and must contain exactly the exports
/// module. The 405 MB model is loaded by path inside this provider process
/// and never crosses IPC; classify calls are small text-in/evidence-out.
#[prebind::exports(name = "moderation", version = 1, api = Moderation)]
pub mod moderation_service {
    /// Build the classifier for one model directory: textintel preprocessing
    /// engine, LFM2 tokenizer and the ONNX session, followed by the same
    /// warm-up classification the in-process loader performed. Blocks for
    /// the multi-second load; callers run it from a warmup thread.
    #[prebind::export]
    pub fn load(model_dir: String) -> prebind::Result<()> {
        moderation_d1::load(&std::path::PathBuf::from(model_dir))
    }

    /// Whether a classifier is loaded and ready in this provider process.
    #[prebind::export]
    pub fn is_ready() -> bool {
        moderation_d1::is_ready()
    }

    /// Classify one chat message. `settings_json` is the plugin settings
    /// document, parsed leniently with the same code as before. Returns the
    /// stable evidence JSON object (schemaVersion 1).
    #[prebind::export]
    pub fn classify(text: String, settings_json: String) -> prebind::Result<String> {
        moderation_d1::classify(&text, &settings_json)
    }
}
