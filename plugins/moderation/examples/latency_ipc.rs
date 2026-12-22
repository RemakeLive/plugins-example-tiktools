//! Consumer-side classify latency through the provider wire: the full
//! post-migration path including IPC round trips.

use std::time::Instant;

use tiktools_moderation_plugin::{remote, ModerationSettings, RemoteClassifier};

fn main() {
    let dir = std::env::var("MODERATION_TEST_MODEL_DIR").expect("MODERATION_TEST_MODEL_DIR");
    remote::load(std::path::Path::new(&dir)).expect("provider load");
    let settings = ModerationSettings::default();
    let text = "eres un hijo de puta y te voy a matar, compra seguidores baratos";
    let classifier = RemoteClassifier;
    let _ = classifier.classify("warm up", &settings);
    let mut samples = Vec::new();
    for _ in 0..30 {
        let started = Instant::now();
        let evidence = classifier.classify(text, &settings).expect("classify");
        let _ = evidence.severity;
        samples.push(started.elapsed().as_secs_f64() * 1000.0);
    }
    samples.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let p50 = samples[samples.len() / 2];
    let p95 = samples[(samples.len() * 95) / 100];
    let mean: f64 = samples.iter().sum::<f64>() / samples.len() as f64;
    println!("ipc classify ms: p50={p50:.3} p95={p95:.3} mean={mean:.3} min={:.3} max={:.3}", samples[0], samples[samples.len()-1]);
    std::thread::sleep(std::time::Duration::from_secs(8));
    if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
        for line in status.lines() {
            if line.starts_with("VmRSS") {
                println!("consumer {line}");
            }
        }
    }
}
