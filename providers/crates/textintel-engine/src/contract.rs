#![forbid(unsafe_code)]

/// Wire contract for the textintel engine provider. This file is the input
/// to `cargo prebind export` and must contain exactly the exports module.
#[prebind::exports(name = "textintel", version = 1, api = TextIntel)]
pub mod textintel_service {
    /// Build or replace the engine for one mode (`default`,
    /// `production-local-lite`, `production-local`).
    #[prebind::export]
    pub fn build_engine(mode: String) -> prebind::Result<()> {
        crate::build(crate::EngineMode::parse(&mode))
    }

    /// Analyze one collapsed comment input and render the stable annotation.
    #[prebind::export]
    pub fn analyze_comment(input: String, truncated: bool, settings_json: String) -> prebind::Result<String> {
        let settings = crate::parse_settings(&settings_json)?;
        let fingerprint = crate::analyze(&input)?;
        crate::emit(crate::mapping::comment_annotation(&fingerprint, &input, truncated, &settings))
    }

    /// Analyze one collapsed nickname input and render the stable annotation.
    #[prebind::export]
    pub fn analyze_nickname(input: String, settings_json: String) -> prebind::Result<String> {
        let settings = crate::parse_settings(&settings_json)?;
        let fingerprint = crate::analyze(&input)?;
        crate::emit(crate::mapping::nickname_annotation(&fingerprint, &input, &settings))
    }

    /// Analyze one collapsed handle input and render the stable annotation.
    #[prebind::export]
    pub fn analyze_handle(input: String, settings_json: String) -> prebind::Result<String> {
        let settings = crate::parse_settings(&settings_json)?;
        let fingerprint = crate::analyze(&input)?;
        crate::emit(crate::mapping::handle_annotation(&fingerprint, &settings))
    }

    /// Engine API version used by the provider-native payload.
    #[prebind::export]
    pub fn api_version() -> prebind::Result<String> {
        let guard = crate::ENGINE.lock().map_err(|_| crate::other("engine lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| crate::other("engine is not built"))?;
        Ok(engine.diagnostics().api_version)
    }
}
