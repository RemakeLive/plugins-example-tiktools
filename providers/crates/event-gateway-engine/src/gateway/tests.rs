//! Event gateway unit tests.

use super::auth::{
    document_topics, origin_allowed, self_origin, tokens_equal, widget_topics_allowed,
};
use super::config::persist_generated_credentials;
use super::config::{settings_path_for, GatewayConfig, DEFAULT_ORIGIN, DEFAULT_PORT};
use super::http::{cors_headers, parse_http_request};
use super::server::reconcile_connections;
use super::topics::{matches_topics, query_topics};
use super::websocket::{handshake_response, WsEndpoint};
use super::widgets::widget_page_csp;
use serde_json::json;
use std::collections::HashMap;

#[test]
fn defaults_are_loopback_only() {
    let config = GatewayConfig::from_settings(&json!({})).unwrap();
    assert_eq!(config.port, DEFAULT_PORT);
    assert!(config.bind.is_loopback());
    assert_eq!(config.allowed_origins, vec![DEFAULT_ORIGIN]);
    assert!(!config.token.is_empty());
}

#[test]
fn remote_binding_is_rejected() {
    let error = GatewayConfig::from_settings(&json!({"bind": "0.0.0.0"})).unwrap_err();
    assert!(error.contains("loopback"));
}

fn websocket_request_headers() -> HashMap<String, String> {
    HashMap::from([
        ("host".to_owned(), "127.0.0.1:45231".to_owned()),
        ("upgrade".to_owned(), "websocket".to_owned()),
        ("connection".to_owned(), "Upgrade".to_owned()),
        (
            "sec-websocket-key".to_owned(),
            "dGhlIHNhbXBsZSBub25jZQ==".to_owned(),
        ),
        ("sec-websocket-version".to_owned(), "13".to_owned()),
    ])
}

#[test]
fn websocket_handshake_matches_rfc_example() {
    let response = handshake_response(&websocket_request_headers(), http::Version::HTTP_11)
        .expect("valid handshake");
    assert_eq!(response.status(), http::StatusCode::SWITCHING_PROTOCOLS);
    assert_eq!(
        response
            .headers()
            .get(http::header::SEC_WEBSOCKET_ACCEPT)
            .and_then(|value| value.to_str().ok()),
        Some("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
    );
}

#[test]
fn websocket_handshake_rejects_wrong_sec_version() {
    let mut headers = websocket_request_headers();
    headers.insert("sec-websocket-version".to_owned(), "12".to_owned());
    assert!(handshake_response(&headers, http::Version::HTTP_11).is_err());
}

#[test]
fn websocket_handshake_rejects_invalid_key() {
    let mut headers = websocket_request_headers();
    headers.insert(
        "sec-websocket-key".to_owned(),
        "not-valid-base64!!!".to_owned(),
    );
    assert!(handshake_response(&headers, http::Version::HTTP_11).is_err());
}

#[test]
fn request_parser_keeps_auth_and_origin_headers() {
    let request = parse_http_request(
        b"GET /events?topics=live.%2A HTTP/1.1\r\nOrigin: https://widgets.tiktools.app\r\nAuthorization: Bearer abc\r\n\r\n",
    )
    .unwrap();
    assert_eq!(request.0, "GET");
    assert_eq!(request.1, "/events?topics=live.%2A");
    assert_eq!(request.2["origin"], "https://widgets.tiktools.app");
    assert_eq!(request.2["authorization"], "Bearer abc");
}

#[test]
fn topic_queries_are_wildcard_matched() {
    let topics = query_topics("topics=live.%2A%2Cplugin.%2A").expect("valid topics");
    assert!(matches_topics(&topics, "live.event"));
    assert!(matches_topics(&topics, "plugin.started"));
    assert!(!matches_topics(&topics, "points.changed"));
}

#[test]
fn missing_topics_query_defaults_to_wildcard() {
    assert_eq!(query_topics("").expect("default topics"), vec!["*"]);
    assert_eq!(query_topics("other=1").expect("default topics"), vec!["*"]);
}

#[test]
fn malformed_topics_query_is_rejected_not_widened() {
    assert!(query_topics("topics=live.***").is_err());
    assert!(query_topics("topics=").is_err());
    assert!(query_topics("topics=%20%20").is_err());
    assert!(query_topics("topics=live.event%2C%20").expect("valid topics") == vec!["live.event"]);
}

#[test]
fn namespace_wildcards_cover_bare_prefix_and_children() {
    let topics = vec!["live.*".to_owned()];
    assert!(matches_topics(&topics, "live"));
    assert!(matches_topics(&topics, "live.event"));
    assert!(matches_topics(&topics, "live.event.deeper"));
    assert!(!matches_topics(&topics, "lively"));
    assert!(!matches_topics(&topics, "points.changed"));
}

#[test]
fn match_all_and_exact_topics() {
    assert!(matches_topics(&["*".to_owned()], "anything.at.all"));
    assert!(matches_topics(
        &["points.changed".to_owned()],
        "points.changed"
    ));
    assert!(!matches_topics(&["points.changed".to_owned()], "points"));
    assert!(!matches_topics(&[], "points.changed"));
}

#[test]
fn widget_routes_cover_index_and_assets() {
    use super::widgets::{is_widget_index, is_widget_route};
    assert!(is_widget_route("/widgets"));
    assert!(is_widget_route("/widgets/"));
    assert!(is_widget_route("/widgets/follow/"));
    assert!(is_widget_route("/widgets/gift/index.html"));
    assert!(is_widget_route("/widgets/chat/"));
    assert!(is_widget_route("/widgets/share/"));
    assert!(is_widget_route("/widgets/subscribe/"));
    assert!(!is_widget_route("/widgets-follow/"));
    assert!(!is_widget_route("/health"));
    assert!(is_widget_index("/widgets"));
    assert!(is_widget_index("/widgets/"));
    assert!(!is_widget_index("/widgets/follow/"));
}

#[test]
fn widget_asset_segments_accept_the_cloud_overlay_and_overlay_hosts() {
    use super::widgets::widget_asset_segments;
    assert_eq!(
        widget_asset_segments("/widgets/cloud-overlay/"),
        Some(vec!["cloud-overlay".to_owned(), "index.html".to_owned()])
    );
    assert_eq!(
        widget_asset_segments("/widgets/cloud-overlay/documents/draft.json"),
        Some(vec![
            "cloud-overlay".to_owned(),
            "documents".to_owned(),
            "draft.json".to_owned()
        ])
    );
    assert_eq!(
        widget_asset_segments("/widgets/overlay/"),
        Some(vec!["overlay".to_owned(), "index.html".to_owned()])
    );
    assert_eq!(
        widget_asset_segments("/widgets/cloud-overlay/../secret"),
        None
    );
}

#[test]
fn widget_segments_map_names_to_index_and_reject_traversal() {
    use super::widgets::widget_asset_segments;
    assert_eq!(
        widget_asset_segments("/widgets/follow/"),
        Some(vec!["follow".to_owned(), "index.html".to_owned()])
    );
    assert_eq!(
        widget_asset_segments("/widgets/gift"),
        Some(vec!["gift".to_owned(), "index.html".to_owned()])
    );
    for kind in ["chat", "share", "subscribe", "likes", "ranking"] {
        assert_eq!(
            widget_asset_segments(&format!("/widgets/{kind}/")),
            Some(vec![kind.to_owned(), "index.html".to_owned()]),
            "{kind} must resolve"
        );
    }
    assert_eq!(
        widget_asset_segments("/widgets/follow/assets/app.js"),
        Some(vec![
            "follow".to_owned(),
            "assets".to_owned(),
            "app.js".to_owned()
        ])
    );
    assert_eq!(widget_asset_segments("/widgets/"), None);
    assert_eq!(widget_asset_segments("/widgets"), None);
    assert_eq!(widget_asset_segments("/widgets/other/"), None);
    assert_eq!(widget_asset_segments("/widgets/../secret"), None);
    assert_eq!(widget_asset_segments("/widgets/follow/../../secret"), None);
    assert_eq!(widget_asset_segments("/widgets/%2e%2e/secret"), None);
    assert_eq!(widget_asset_segments("/widgets/follow%2f..%2fsecret"), None);
    assert_eq!(widget_asset_segments("/widgets/follow\\..\\secret"), None);
    assert_eq!(widget_asset_segments("/widgets/%"), None);
    assert_eq!(widget_asset_segments("/widgets/%zz"), None);
}

#[test]
fn widget_content_types_cover_built_assets() {
    use super::widgets::widget_content_type;
    assert_eq!(
        widget_content_type("index.html"),
        "text/html; charset=utf-8"
    );
    assert_eq!(
        widget_content_type("app.js"),
        "text/javascript; charset=utf-8"
    );
    assert_eq!(
        widget_content_type("app.mjs"),
        "text/javascript; charset=utf-8"
    );
    assert_eq!(widget_content_type("app.css"), "text/css; charset=utf-8");
    assert_eq!(widget_content_type("icon.svg"), "image/svg+xml");
    assert_eq!(widget_content_type("font.woff2"), "font/woff2");
    assert_eq!(widget_content_type("APP.CSS"), "text/css; charset=utf-8");
    assert_eq!(
        widget_content_type("no-extension"),
        "application/octet-stream"
    );
}

#[test]
fn widgets_root_prefers_explicit_existing_dir() {
    use super::widgets::widgets_root;
    let dir = std::env::temp_dir().join(format!("tiktools-widgets-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let config = GatewayConfig {
        widgets_dir: Some(dir.clone()),
        ..GatewayConfig::default()
    };
    assert_eq!(widgets_root(&config), Some(dir.clone()));
    let config = GatewayConfig {
        widgets_dir: Some(dir.join("missing")),
        ..GatewayConfig::default()
    };
    assert_eq!(widgets_root(&config), None);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn widgets_dir_setting_parses_and_validates() {
    let config = GatewayConfig::from_settings(&json!({"widgetsDir": "/tmp/widgets"})).unwrap();
    assert_eq!(
        config.widgets_dir,
        Some(std::path::PathBuf::from("/tmp/widgets"))
    );
    let config = GatewayConfig::from_settings(&json!({})).unwrap();
    assert_eq!(config.widgets_dir, None);
    let config = GatewayConfig::from_settings(&json!({"widgetsDir": ""})).unwrap();
    assert_eq!(config.widgets_dir, None);
    assert!(GatewayConfig::from_settings(&json!({"widgetsDir": 42})).is_err());
}

#[test]
fn token_comparison_covers_equal_and_unequal() {
    assert!(tokens_equal("ttk_secret", "ttk_secret"));
    assert!(!tokens_equal("ttk_secret", "ttk_secreu"));
    assert!(!tokens_equal("short", "much-longer-token"));
    assert!(!tokens_equal("", "ttk_secret"));
    // An empty stored credential never matches, not even against an
    // empty guess: missing secrets fail closed.
    assert!(!tokens_equal("", ""));
}

#[test]
fn settings_generate_distinct_full_and_widget_credentials() {
    let config = GatewayConfig::from_settings(&json!({})).unwrap();
    assert!(config.token.starts_with("ttk_"));
    assert_eq!(config.token.len(), 4 + 64);
    assert!(config.widget_token.starts_with("ttw_"));
    assert_eq!(config.widget_token.len(), 4 + 64);
    assert_ne!(config.token, config.widget_token);
    // Explicit values are preserved verbatim.
    let config =
        GatewayConfig::from_settings(&json!({"token": "ttk_full", "widgetToken": "ttw_widget"}))
            .unwrap();
    assert_eq!(config.token, "ttk_full");
    assert_eq!(config.widget_token, "ttw_widget");
    assert!(GatewayConfig::from_settings(&json!({"widgetToken": "x".repeat(4097)})).is_err());
}

#[test]
fn settings_paths_are_namespaced_per_plugin() {
    let root = std::path::PathBuf::from("/data");
    assert_eq!(
        settings_path_for(&root, "tiktools.event-gateway"),
        std::path::PathBuf::from("/data/tiktools.event-gateway/settings.json")
    );
    // Missing or path-unsafe ids fall back to the legacy shared-root
    // file instead of escaping the data directory.
    for id in ["", "..", "../escape", "a/b", "a\\b", "a\0b"] {
        assert_eq!(
            settings_path_for(&root, id),
            std::path::PathBuf::from("/data/settings.json"),
            "id {id:?} must fall back to the shared-root file"
        );
    }
}

#[test]
fn generated_credentials_persist_and_survive_reload() {
    let dir = std::env::temp_dir().join(format!(
        "tiktools-gateway-credentials-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let path = dir.join("tiktools.event-gateway").join("settings.json");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    // First start (fresh install): both credentials are generated and
    // persisted; a restart/reinstall reloads the same values, so saved
    // OBS URLs keep working.
    let first = GatewayConfig::from_settings(&json!({})).unwrap();
    persist_generated_credentials(&first, Some(&path)).unwrap();
    let stored: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(stored["token"], first.token);
    assert_eq!(stored["widgetToken"], first.widget_token);
    let second = GatewayConfig::from_settings(&stored).unwrap();
    assert_eq!(second.token, first.token);
    assert_eq!(second.widget_token, first.widget_token);
    // Persisting again never rotates stored credentials.
    persist_generated_credentials(&second, Some(&path)).unwrap();
    let stored_again: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(stored_again, stored);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn self_loopback_origins_are_allowed_without_config() {
    let config = GatewayConfig::from_settings(&json!({})).unwrap();
    let port = config.port;
    assert!(origin_allowed(
        Some(&format!("http://127.0.0.1:{port}")),
        &config
    ));
    let bound = GatewayConfig::from_settings(&json!({"bind": "::1"})).unwrap();
    assert!(origin_allowed(
        Some(&format!("http://[::1]:{}", bound.port)),
        &bound
    ));
    // Configured origins keep working, unrelated origins stay rejected,
    // and non-browser clients without an origin still pass.
    assert!(origin_allowed(Some(DEFAULT_ORIGIN), &config));
    assert!(!origin_allowed(Some("https://evil.example"), &config));
    assert!(!origin_allowed(Some("http://127.0.0.1:9"), &config));
    assert!(origin_allowed(None, &config));
}

#[test]
fn self_origin_requires_the_gateway_own_origin() {
    let config = GatewayConfig::from_settings(&json!({})).unwrap();
    let own = format!("http://127.0.0.1:{}", config.port);
    assert!(self_origin(Some(&own), &config));
    let own_localhost = format!("http://localhost:{}", config.port);
    assert!(self_origin(Some(&own_localhost), &config));
    assert!(!self_origin(Some(super::config::DEFAULT_ORIGIN), &config));
    assert!(!self_origin(Some("https://evil.example"), &config));
    assert!(!self_origin(None, &config));
}

#[test]
fn document_topics_follow_behavior_families() {
    let live: Vec<String> = ["live.event", "event.gap"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    assert_eq!(document_topics("alert"), Some(live.clone()));
    assert_eq!(document_topics("gift-combo"), Some(live.clone()));
    assert_eq!(document_topics("chat-list"), Some(live));
    assert_eq!(
        document_topics("leaderboard"),
        Some(vec![
            "live.likes-ranking-full".to_string(),
            "live.disconnected".to_string(),
            "event.gap".to_string(),
        ])
    );
    assert_eq!(document_topics("ranking"), document_topics("reveal"));
    assert_eq!(document_topics("explode"), None);
}

#[test]
fn widget_csp_hashes_the_inline_importmap_instead_of_unsafe_inline() {
    let html = br#"<script type="importmap">{"imports":{"vue":"./vue.js"}}</script>"#;
    let csp = widget_page_csp(html);
    // SHA-256 of the exact importmap text, base64 — the one inline script
    // the bundle needs, allowlisted by hash instead of 'unsafe-inline'.
    assert!(
        csp.contains("script-src 'self' 'sha256-glA1rVUMbBM144r6ZCSdmly2jQH+Rehkl1EB1A8YSgg=';"),
        "{csp}"
    );
    assert!(!csp.contains("script-src 'self' 'unsafe-inline'"), "{csp}");
    // Loopback embedders (editor preview) may frame the page; remote
    // ancestors and a bare 'none' may not.
    assert!(
        csp.contains("frame-ancestors 'self' http://127.0.0.1:* http://localhost:*"),
        "{csp}"
    );
    assert!(csp.contains("tiktools:"), "{csp}");
    assert!(!csp.contains("frame-ancestors 'none'"), "{csp}");
    // Pages without an importmap keep the plain strict policy.
    assert_eq!(
        widget_page_csp(b"<html></html>"),
        super::widgets::WIDGET_PAGE_CSP
    );
}

#[test]
fn cors_echo_matches_the_request_allowlist_without_wildcards() {
    let config = GatewayConfig::from_settings(&json!({})).unwrap();
    let own = format!("http://127.0.0.1:{}", config.port);
    let headers = cors_headers(Some(&own), &config);
    assert!(headers.contains(&format!("Access-Control-Allow-Origin: {own}")));
    assert!(cors_headers(Some("https://evil.example"), &config).is_empty());
    assert!(cors_headers(None, &config).is_empty());
    assert!(!headers.contains('*'));
}

#[test]
fn widget_endpoints_restrict_credentials_and_topics() {
    let config =
        GatewayConfig::from_settings(&json!({"token": "ttk_full", "widgetToken": "ttw_widget"}))
            .unwrap();
    assert_eq!(WsEndpoint::Full.expected_credential(&config), "ttk_full");
    assert_eq!(
        WsEndpoint::Widgets.expected_credential(&config),
        "ttw_widget"
    );
    assert_eq!(WsEndpoint::Full.initial_topics(), vec!["*".to_owned()]);
    assert_eq!(
        WsEndpoint::Widgets.initial_topics(),
        vec![
            "live.event".to_owned(),
            "event.gap".to_owned(),
            "ranking.updated".to_owned(),
            "competition.result".to_owned(),
            "live.likes-ranking".to_owned(),
            "live.likes-ranking-full".to_owned(),
            "live.disconnected".to_owned(),
            "overlay.alert".to_owned(),
            "overlay.alert.*".to_owned()
        ]
    );
    assert!(widget_topics_allowed(&["live.event".to_owned()]));
    assert!(widget_topics_allowed(&["ranking.updated".to_owned()]));
    assert!(widget_topics_allowed(&["competition.result".to_owned()]));
    assert!(widget_topics_allowed(&["live.likes-ranking".to_owned()]));
    assert!(widget_topics_allowed(&[
        "live.likes-ranking-full".to_owned()
    ]));
    assert!(widget_topics_allowed(&["live.disconnected".to_owned()]));
    assert!(widget_topics_allowed(&[
        "live.event".to_owned(),
        "event.gap".to_owned()
    ]));
    for topics in [
        vec!["*".to_owned()],
        vec!["live.*".to_owned()],
        vec!["live.event".to_owned(), "*".to_owned()],
        vec!["plugin.event".to_owned()],
    ] {
        assert!(
            !widget_topics_allowed(&topics),
            "widget topics {topics:?} must be rejected"
        );
    }
}

#[tokio::test]
async fn reconcile_drops_only_finished_tasks() {
    let finished = tokio::spawn(async {});
    let (_sender, receiver) = tokio::sync::oneshot::channel::<()>();
    let pending = tokio::spawn(async move {
        let _ = receiver.await;
    });
    // Let the runtime poll both tasks: the empty task completes while
    // the channel waiter stays pending.
    for _ in 0..10 {
        if finished.is_finished() {
            break;
        }
        tokio::task::yield_now().await;
    }
    assert!(finished.is_finished());
    assert!(!pending.is_finished());
    let mut connections = vec![finished, pending];
    reconcile_connections(&mut connections);
    assert_eq!(connections.len(), 1);
    for handle in &connections {
        handle.abort();
    }
    for handle in connections {
        let _ = handle.await;
    }
}

#[tokio::test]
async fn saved_documents_switch_together_without_changing_static_widget_paths() {
    use super::widgets::{document_scope, widget_asset_path, widget_asset_segments};
    use std::fs;

    let fixture = std::env::temp_dir().join(format!("gateway-docs-{}", std::process::id()));
    let assets = fixture.join("dist/widgets");
    let legacy = assets.join("cloud-overlay/documents");
    let data = fixture.join("plugin-data");
    let private = data.join("tiktools.event-gateway/documents");
    fs::create_dir_all(&legacy).unwrap();
    fs::create_dir_all(&data).unwrap();
    let config = GatewayConfig {
        widgets_dir: Some(assets.clone()),
        plugin_data: Some(data),
        ..GatewayConfig::default()
    };
    let manifest = "default-gift.json";
    let segments =
        widget_asset_segments("/widgets/cloud-overlay/documents/default-gift.json").unwrap();
    let entry = widget_asset_segments("/widgets/cloud-overlay/").unwrap();
    let index = assets.join("cloud-overlay/index.html");
    fs::write(&index, "static bundle").unwrap();
    fs::write(
        legacy.join(manifest),
        r#"{"id":"default-gift","behavior":{"type":"gift-combo"}}"#,
    )
    .unwrap();
    assert_eq!(
        widget_asset_path(&config, &segments).await,
        Some(legacy.join(manifest).canonicalize().unwrap())
    );
    let legacy_scope = document_scope(&config, "default-gift").await.unwrap();
    assert_eq!(legacy_scope.topics, document_topics("gift-combo").unwrap());

    use super::widgets::{artifact_revisions, matches_asset_revision};
    let long_name = format!("{}.js", "x".repeat(96));
    let doc = json!({"js": long_name, "css": "default-gift.css", "behavior":{"type":"gift-combo"}});
    let body = serde_json::to_vec(&doc).unwrap();
    fs::write(legacy.join(manifest), &body).unwrap();
    fs::write(legacy.join(&long_name), "original").unwrap();
    fs::write(legacy.join("default-gift.css"), ".original {}").unwrap();
    let canonical_manifest = legacy.join(manifest).canonicalize().unwrap();
    let (js, css) = artifact_revisions(&config, &canonical_manifest, &body)
        .await
        .unwrap();
    let pinned = widget_asset_segments(&format!(
        "/widgets/cloud-overlay/documents/{js}/{long_name}"
    ))
    .unwrap();
    let style = widget_asset_segments(&format!(
        "/widgets/cloud-overlay/documents/{css}/default-gift.css"
    ))
    .unwrap();
    assert!(matches_asset_revision(&pinned, b"original"));
    assert!(matches_asset_revision(&style, b".original {}"));
    assert!(document_scope(&config, &"x".repeat(96)).await.is_none());

    // The host can migrate an existing id while the process is running.
    fs::create_dir_all(&private).unwrap();
    fs::write(
        private.join(manifest),
        r#"{"id":"default-gift","behavior":{"type":"ranking"}}"#,
    )
    .unwrap();
    fs::write(private.join("default-gift.js"), "export default {}").unwrap();
    fs::write(private.join("default-gift.css"), ".board {}").unwrap();
    for name in [manifest, "default-gift.js", "default-gift.css"] {
        let path =
            widget_asset_segments(&format!("/widgets/cloud-overlay/documents/{name}")).unwrap();
        assert_eq!(
            widget_asset_path(&config, &path).await,
            Some(private.join(name).canonicalize().unwrap())
        );
    }
    fs::write(private.join(&long_name), "successor").unwrap();
    for asset in [&pinned, &style] {
        let path = widget_asset_path(&config, asset).await.unwrap();
        assert!(!matches_asset_revision(asset, &fs::read(path).unwrap()));
    }
    let private_scope = document_scope(&config, "default-gift").await.unwrap();
    assert_eq!(private_scope.topics, document_topics("ranking").unwrap());
    assert_eq!(
        widget_asset_path(&config, &entry).await,
        Some(index.canonicalize().unwrap())
    );

    assert_ne!(legacy_scope.revision, private_scope.revision);
    fs::remove_file(private.join(manifest)).unwrap();
    assert_eq!(widget_asset_path(&config, &segments).await, None);
    assert_eq!(document_scope(&config, "default-gift").await, None);
    fs::remove_dir_all(fixture).unwrap();
}

#[test]
fn gateway_stays_process_only_without_document_grants() {
    let manifest: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../plugins/event-gateway/plugin.json"
    ))
    .unwrap();
    assert_eq!(manifest["runtime"], "process");
    assert_eq!(manifest["capabilities"], json!(["events.subscribe"]));
    for key in ["ui", "pages", "permissions"] {
        assert!(manifest.get(key).is_none());
    }
}

fn alert_call(config: serde_json::Value) -> tiktools_plugin_sdk::ActionCall {
    tiktools_plugin_sdk::ActionCall {
        action: json!({
            "typeId": super::actions::OVERLAY_ALERT_ACTION,
            "config": config,
        }),
        event: json!({}),
    }
}

fn alert_state() -> std::sync::Arc<super::state::GatewayState> {
    super::state::GatewayState::new(GatewayConfig::default())
}

#[test]
fn overlay_alert_publishes_on_the_base_topic_without_a_document() {
    let state = alert_state();
    let mut receiver = state.events.subscribe();
    super::actions::dispatch_overlay_action(&state, &alert_call(json!({"text": "thanks for the gift"})))
        .expect("valid alert");
    let envelope = receiver.try_recv().expect("alert published");
    assert_eq!(envelope.topic, "overlay.alert");
    assert_eq!(envelope.data["text"], "thanks for the gift");
    assert_eq!(envelope.data["durationMs"], 5000);
}

#[test]
fn overlay_alert_namespaces_the_topic_per_document() {
    let state = alert_state();
    let mut receiver = state.events.subscribe();
    super::actions::dispatch_overlay_action(
        &state,
        &alert_call(json!({"text": "hi", "document": "alerts", "durationMs": 9000})),
    )
    .expect("valid alert");
    let envelope = receiver.try_recv().expect("alert published");
    assert_eq!(envelope.topic, "overlay.alert.alerts");
    assert_eq!(envelope.data["durationMs"], 9000);
}

#[test]
fn overlay_alert_rejects_empty_text_and_wildcard_documents() {
    let state = alert_state();
    for config in [
        json!({"text": "  "}),
        json!({}),
        json!({"text": "hi", "document": "*"}),
        json!({"text": "hi", "document": "alerts.*"}),
        json!({"text": "hi", "durationMs": 0}),
        json!({"text": "hi", "durationMs": 999999}),
    ] {
        assert!(
            super::actions::dispatch_overlay_action(&state, &alert_call(config)).is_err(),
            "config must be rejected"
        );
    }
}

#[test]
fn overlay_action_dispatch_rejects_unknown_action_types() {
    let state = alert_state();
    let call = tiktools_plugin_sdk::ActionCall {
        action: json!({"typeId": "event-gateway.no-such-action", "config": {}}),
        event: json!({}),
    };
    assert!(super::actions::dispatch_overlay_action(&state, &call).is_err());
}

#[test]
fn overlay_alert_topic_is_widget_subscribable() {
    assert!(super::auth::widget_topics_allowed(&["overlay.alert".to_owned()]));
    assert!(super::auth::widget_topics_allowed(&["overlay.alert.*".to_owned()]));
    assert!(matches_topics(&["overlay.alert.*".to_owned()], "overlay.alert.alerts"));
    assert!(matches_topics(&["overlay.alert".to_owned()], "overlay.alert"));
    assert!(!matches_topics(&["overlay.alert".to_owned()], "overlay.alert.other"));
}
