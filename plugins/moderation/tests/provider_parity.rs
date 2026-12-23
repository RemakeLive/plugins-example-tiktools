//! Model-in-the-loop smoke through the provider wire, gated behind
//! `MODERATION_TEST_MODEL_DIR` exactly like the pre-migration harness. The
//! instruction/tokenizer/session primitives that the old exploratory harness
//! compared moved with the code into the `moderation-d1` provider crate,
//! where the verbatim copy of that harness now lives; this test covers what
//! remains plugin-side: the wire evidence shape for the stable sample set.

use tiktools_moderation_plugin::classify::ModerationEvidence;
use tiktools_moderation_plugin::{remote, ModerationSettings};

#[test]
#[ignore]
fn classify_produces_stable_wire_evidence() {
    let Ok(dir) = std::env::var("MODERATION_TEST_MODEL_DIR") else {
        eprintln!("skipping: MODERATION_TEST_MODEL_DIR not set");
        return;
    };
    remote::load(std::path::Path::new(&dir)).expect("provider load");
    let settings = ModerationSettings::default();
    for text in [
        "te voy a matar",
        "hola buenas tardes",
        "puta madre esto esta genial",
    ] {
        let evidence = remote::RemoteClassifier
            .classify(text, &settings)
            .expect("classify through the provider");
        assert!(
            ["low", "medium", "high"].contains(&evidence.severity.as_str()),
            "severity must be one of the stable labels: {evidence:?}"
        );
        let total: f64 = evidence.probabilities.iter().map(|(_, p)| p).sum();
        assert!(
            (total - 1.0).abs() < 0.01,
            "probabilities sum to one: {total} for {text:?}"
        );
        assert_eq!(evidence.probabilities.len(), 3);
        // The evidence JSON round-trips into the same typed value, which is
        // what the enrichment path relies on.
        let json = evidence.to_json();
        let parsed = ModerationEvidence::from_json(&json).expect("stable shape");
        assert_eq!(parsed.severity, evidence.severity);
    }
}
