//! Shared remote-control action plan vocabulary, included with `#[path]` by
//! the planner provider and the thin consumer so both sides agree on the
//! exact action strings. The host method destinations are deliberately NOT
//! here: they are host-authorization surface, implemented as a separate
//! `impl PlanKind` block inside the thin consumer only, so the provider
//! never imports them.

/// Operations the remote-control page can plan, one per declared action.
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub enum PlanKind {
    HostStart,
    HostStop,
    TeamsList,
    TeamCreate,
    DeviceEnroll,
    InvitationCreate,
    RequestsList,
    RequestsDecide,
    GrantsList,
    PairingsList,
    GrantsRevoke,
    CommandRun,
}

impl PlanKind {
    pub fn from_action(action: &str) -> Option<Self> {
        Some(match action {
            "tiktools.remote-control.host.start" => Self::HostStart,
            "tiktools.remote-control.host.stop" => Self::HostStop,
            "tiktools.remote-control.teams.list" => Self::TeamsList,
            "tiktools.remote-control.team.create" => Self::TeamCreate,
            "tiktools.remote-control.device.enroll" => Self::DeviceEnroll,
            "tiktools.remote-control.invitation.create" => Self::InvitationCreate,
            "tiktools.remote-control.requests.list" => Self::RequestsList,
            "tiktools.remote-control.requests.decide" => Self::RequestsDecide,
            "tiktools.remote-control.grants.list" => Self::GrantsList,
            "tiktools.remote-control.pairings.list" => Self::PairingsList,
            "tiktools.remote-control.grants.revoke" => Self::GrantsRevoke,
            "tiktools.remote-control.command.run" => Self::CommandRun,
            _ => return None,
        })
    }
}

/// Host reverse-channel credentials the pure planner must never inherit.
/// The thin adapter strips them from the provider child's environment and
/// the provider refuses to start when they leak through anyway.
pub const HOST_CHANNEL_ENV: &[&str] = &[
    "TIKTOOLS_PLUGIN_HOST_CALL_ADDR",
    "TIKTOOLS_PLUGIN_HOST_CALL_TOKEN",
];
