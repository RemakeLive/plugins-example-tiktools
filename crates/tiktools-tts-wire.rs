//! Shared typed wire types for the TTS provider channel, included with
//! `#[path]` by the provider binary and (later) the thin consumer plugin so
//! both sides serialize the exact same shapes. Not a workspace package.

use serde::{Deserialize, Serialize};
use tiktools_plugin_sdk::{PluginCall, PluginError};

pub const CHUNK_BYTES: usize = 65536;
pub const MAX_EXCHANGE_BYTES: usize = tiktools_plugin_sdk::tiktools_plugin_api::MAX_FRAME_BYTES;

/// One request message crossing into the provider: plugin lifecycle and
/// typed calls, serialized as one JSON document per exchange.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum Request {
    Initialize,
    Call(PluginCall),
    Shutdown,
}

/// Lossless wire mirror of `PluginError`: the consumer reconstructs the
/// exact typed error instead of parsing display text.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum PluginFailure {
    InvalidRequest(String),
    UnsupportedAction(String),
    CapabilityUnavailable(String),
    Other(String),
}

impl From<PluginError> for PluginFailure {
    fn from(error: PluginError) -> Self {
        match error {
            PluginError::InvalidRequest(message) => Self::InvalidRequest(message),
            PluginError::UnsupportedAction(message) => Self::UnsupportedAction(message),
            PluginError::CapabilityUnavailable(message) => Self::CapabilityUnavailable(message),
            PluginError::Other(message) => Self::Other(message),
        }
    }
}

impl From<PluginFailure> for PluginError {
    fn from(failure: PluginFailure) -> Self {
        match failure {
            PluginFailure::InvalidRequest(message) => Self::InvalidRequest(message),
            PluginFailure::UnsupportedAction(message) => Self::UnsupportedAction(message),
            PluginFailure::CapabilityUnavailable(message) => Self::CapabilityUnavailable(message),
            PluginFailure::Other(message) => Self::Other(message),
        }
    }
}

pub type Reply = Result<serde_json::Value, PluginFailure>;
