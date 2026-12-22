//! Wire smoke: exercises playback_state/stop_all against the pinned
//! provider. play itself needs an audio device; the state surface does not.

use std::time::Duration;

#[path = "../.prebind/modules.rs"]
mod prebind_modules;

fn main() {
    let mut client = prebind_modules::audio::connect_with_timeout(Duration::from_secs(20))
        .expect("connect to audio provider");
    let state = client.playback_state().expect("state call");
    println!("playback state: {state}");
    assert!(state.contains("\"active\":0"), "fresh provider has no players");
    let stopped = client.stop_all().expect("stop_all call");
    assert_eq!(stopped, 0);
    println!("audio wire smoke passed");
}
