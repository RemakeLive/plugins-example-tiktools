//! Wire smoke: exercises status/drain/stop against the pinned provider
//! without needing audio hardware (capture start requires a microphone).

use std::time::Duration;

#[path = "../.prebind/modules.rs"]
// Generated bindings expose the full typed client surface; this
// consumer uses only a subset, and generated code is not edited.
#[allow(dead_code)]
mod prebind_modules;

#[test]
fn wire_smoke() {
    let mut client = prebind_modules::vad::connect_with_timeout(Duration::from_secs(20))
        .expect("connect to vad provider");
    let status = client.status().expect("status call");
    println!("status: {status}");
    assert!(status.contains("\"running\":false"), "fresh provider is not running");
    let events = client.drain_events().expect("drain call");
    println!("events: {events}");
    assert_eq!(events, "[]");
    client.stop().expect("stop call");
    
}
