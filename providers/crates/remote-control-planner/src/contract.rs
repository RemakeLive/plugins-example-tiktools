#![forbid(unsafe_code)]

//! Wire contract for the remote-control planner provider: the exact input
//! to `cargo prebind export`, containing only the exports module. This
//! provider is pure planning — validated input shaping only. No host
//! channel, raw events, tokens or host method destinations ever cross this
//! surface; the typed action answers carry only shaped parameters.

#[prebind::exports(name = "remote_control", version = 1, api = RemoteControl)]
pub mod remote_control_service {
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
