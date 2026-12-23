//! In-process classify latency baseline: the same code path the plugin ran
//! before migration, measured inside the provider crate so IPC overhead is
//! the difference against the consumer-side wire measurement.

use std::time::Instant;

use moderation_d1::classify::ModerationClassifier;
use moderation_d1::settings::ModerationSettings;
use moderation_d1::tokenizer::Tokenizer;

fn main() {
    let dir = std::env::var("MODERATION_TEST_MODEL_DIR").expect("MODERATION_TEST_MODEL_DIR");
    let dir = std::path::Path::new(&dir);
    let tokenizer = Tokenizer::from_file(&dir.join("tokenizer.json")).expect("tokenizer");
    let mut classifier = ModerationClassifier::load(dir, tokenizer).expect("classifier");
    let settings = ModerationSettings::default();
    // Same warm-up as production, then measured samples.
    let _ = classifier.classify("warm up", &settings);
    let text = "eres un hijo de puta y te voy a matar, compra seguidores baratos";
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
    println!("inprocess classify ms: p50={p50:.3} p95={p95:.3} mean={mean:.3} min={:.3} max={:.3}", samples[0], samples[samples.len()-1]);
    if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
        for line in status.lines() {
            if line.starts_with("VmRSS") {
                println!("inprocess {line}");
            }
        }
    }
}
