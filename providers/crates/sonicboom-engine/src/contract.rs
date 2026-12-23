#![forbid(unsafe_code)]

//! Wire contract for the SonicBoom speech provider: the exact input to
//! `cargo prebind export`, containing only the exports module. Plugin
//! lifecycle calls and typed actions cross as bounded chunked JSON messages
//! assembled by the session exchange; no audio bytes or server credentials cross
//! this surface.

#[prebind::exports(name = "sonicboom", version = 1, api = SonicBoom)]
pub mod sonicboom_service {
    /// Starts receiving one wire message of exactly `len` bytes.
    #[prebind::export]
    pub fn begin(len: u64) -> prebind::Result<()> {
        crate::begin(len)
    }

    /// Appends one bounded chunk to the in-flight message.
    #[prebind::export]
    pub fn push(chunk: prebind::Bytes) -> prebind::Result<()> {
        crate::push(chunk)
    }

    /// Dispatches the complete assembled message to the plugin exactly once
    /// and stages the bounded reply. Returns the reply length in bytes.
    #[prebind::export]
    pub fn execute() -> prebind::Result<u64> {
        crate::execute()
    }

    /// Returns the next bounded chunk of the staged reply.
    #[prebind::export]
    pub fn pull() -> prebind::Result<prebind::Bytes> {
        crate::pull()
    }

    /// Drops any in-flight message or unread reply without dispatching.
    #[prebind::export]
    pub fn reset() -> prebind::Result<()> {
        crate::reset()
    }
}
