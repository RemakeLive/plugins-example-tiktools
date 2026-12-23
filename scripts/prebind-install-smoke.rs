//! End-to-end install smoke for packed Prebind consumer plugins, compiled
//! inside the pinned runtime checkout as
//! `crates/tiktools-plugin-installer/examples/prebind_install_smoke.rs`
//! (no manifest of its own; it uses exactly the installer crate's existing
//! dependencies). The framed process protocol is written by hand here —
//! four-byte little-endian length + JSON body — because the installer crate
//! exposes no frame helpers; the shapes mirror the host exactly.
//!
//! Usage: prebind_install_smoke <archive-path> <textintel|tts|sonicboom|event-gateway>
//!
//! Positive leg: real Installer prepare/commit with no hooks, spawn the
//! installed entry with an empty PATH and no development checkout access,
//! prove real engine output. Negative leg: mutate one provider byte
//! discovered from the installed `.prebind/prebind.lock`, respawn, and
//! assert the explicit pin/digest failure surfaces instead of execution.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use base64::Engine as _;
use tiktools_plugin_api::HostCompat;
use tiktools_plugin_installer::{
    CommitOptions, Consent, Installer, InstallerConfig, NoopHooks, NoopReporter, PackageOrigin,
    SignaturePolicy,
};
use tiktools_plugin_package::TrustStore;

fn frame(value: &serde_json::Value) -> Vec<u8> {
    let body = serde_json::to_vec(value).unwrap();
    let mut out = (body.len() as u32).to_le_bytes().to_vec();
    out.extend_from_slice(&body);
    out
}

/// Kill+wait on drop so an assertion failure never leaves a plugin or
/// provider process tree running behind the harness.
struct ChildGuard(Child);

impl Drop for ChildGuard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct Driver {
    child: ChildGuard,
    responses: mpsc::Receiver<serde_json::Value>,
}

fn spawn_plugin(
    entry: &Path,
    install_dir: &Path,
    data_dir: &Path,
    cwd: &Path,
    empty_bin: &Path,
    id: &str,
    version: &str,
    stderr_file: Option<&Path>,
) -> Driver {
    std::fs::create_dir_all(cwd).unwrap();
    std::fs::create_dir_all(data_dir).unwrap();
    std::fs::create_dir_all(empty_bin).unwrap();
    let stderr = match stderr_file {
        Some(path) => Stdio::from(std::fs::File::create(path).expect("stderr capture file")),
        None => Stdio::null(),
    };
    let mut command = Command::new(entry);
    command
        .current_dir(cwd)
        .env_clear()
        .env("PATH", empty_bin)
        .env("TIKTOOLS_PLUGIN_ID", id)
        .env("TIKTOOLS_PLUGIN_VERSION", version)
        .env("TIKTOOLS_PLUGIN_DATA_DIR", data_dir)
        .env("TIKTOOLS_PLUGIN_DIRECTORY", install_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(stderr);
    // Windows process creation needs the system directory variables; nothing
    // else is inherited, so no shell, checkout or toolchain path can leak in.
    for var in ["SystemRoot", "WINDIR", "TMP", "TEMP"] {
        if let Ok(value) = std::env::var(var) {
            command.env(var, value);
        }
    }
    let mut child = command.spawn().expect("spawn installed plugin");
    let mut stdout = child.stdout.take().unwrap();
    let (tx, responses) = mpsc::channel();
    std::thread::spawn(move || loop {
        let mut len = [0_u8; 4];
        if stdout.read_exact(&mut len).is_err() {
            return;
        }
        let len = u32::from_le_bytes(len) as usize;
        if len > 16 * 1024 * 1024 {
            return;
        }
        let mut body = vec![0_u8; len];
        if stdout.read_exact(&mut body).is_err() {
            return;
        }
        if tx.send(serde_json::from_slice(&body).unwrap()).is_err() {
            return;
        }
    });
    Driver {
        child: ChildGuard(child),
        responses,
    }
}

fn call(driver: &mut Driver, id: &str, payload: serde_json::Value) -> serde_json::Value {
    let request = serde_json::json!({
        "protocolVersion": 1,
        "id": id,
        "method": "call",
        "payload": payload,
    });
    let bytes = frame(&request);
    driver
        .child
        .0
        .stdin
        .as_mut()
        .unwrap()
        .write_all(&bytes)
        .unwrap();
    driver.child.0.stdin.as_mut().unwrap().flush().unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        assert!(
            remaining > Duration::ZERO,
            "timed out waiting for response to {id}"
        );
        if let Ok(response) = driver
            .responses
            .recv_timeout(remaining.min(Duration::from_secs(1)))
        {
            if response.get("id").and_then(|v| v.as_str()) == Some(id) {
                return response;
            }
        }
    }
}

fn action_call(type_id: &str, config: serde_json::Value) -> serde_json::Value {
    serde_json::json!({"type": "action", "action": {"typeId": type_id, "config": config}, "event": null})
}

/// Writes a valid 30 s mono 24 kHz PCM16 sine WAV: 1,440,044 bytes, exactly
/// what the audio-preview assertion expects back.
fn write_sine_wav(path: &Path) {
    let rate = 24_000_u32;
    let samples = rate as usize * 30;
    let mut bytes = Vec::with_capacity(44 + samples * 2);
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + samples as u32 * 2).to_le_bytes());
    bytes.extend_from_slice(b"WAVE");
    bytes.extend_from_slice(b"fmt ");
    bytes.extend_from_slice(&16_u32.to_le_bytes());
    bytes.extend_from_slice(&1_u16.to_le_bytes());
    bytes.extend_from_slice(&1_u16.to_le_bytes());
    bytes.extend_from_slice(&rate.to_le_bytes());
    bytes.extend_from_slice(&(rate * 2).to_le_bytes());
    bytes.extend_from_slice(&2_u16.to_le_bytes());
    bytes.extend_from_slice(&16_u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&(samples as u32 * 2).to_le_bytes());
    for i in 0..samples {
        let t = i as f64 / f64::from(rate);
        let v = (f64::sin(2.0 * std::f64::consts::PI * 220.0 * t) * 0.3 * 32767.0) as i16;
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    std::fs::write(path, bytes).unwrap();
}

fn wait_ready_or_failed(driver: &mut Driver) -> (String, String) {
    let deadline = Instant::now() + Duration::from_secs(120);
    let mut status = String::new();
    let mut message = String::new();
    let mut round = 0_u32;
    while Instant::now() < deadline {
        round += 1;
        let response = call(
            driver,
            &format!("poll-{round}"),
            serde_json::json!({"type": "poll"}),
        );
        assert_eq!(
            response.get("ok").and_then(|v| v.as_bool()),
            Some(true),
            "poll failed: {response}"
        );
        let events = response
            .pointer("/result/events")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        for event in events {
            if event.get("eventType").and_then(|v| v.as_str()) == Some("plugin.progress")
                || event.get("type").and_then(|v| v.as_str()) == Some("plugin.progress")
            {
                let data = event.get("data").cloned().unwrap_or_default();
                status = data
                    .get("status")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_owned();
                message = data
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_owned();
                println!("progress: status={status} message={message}");
            }
        }
        if status == "ready" || status == "failed" {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    (status, message)
}

fn installed_provider_path(install_dir: &Path) -> PathBuf {
    let lock: serde_json::Value = serde_json::from_slice(
        &std::fs::read(install_dir.join(".prebind/prebind.lock")).expect("installed prebind.lock"),
    )
    .expect("lock parses");
    let rel = lock
        .pointer("/index/entries/0/path")
        .and_then(|v| v.as_str())
        .expect("lock carries entries[0].path");
    let provider = install_dir.join(".prebind").join(rel);
    assert!(
        provider.is_file(),
        "provider from lock missing: {provider:?}"
    );
    provider
}

fn mutate_one_byte(file: &Path) {
    let mut bytes = std::fs::read(file).unwrap();
    assert!(bytes.len() > 2048, "file unexpectedly small: {file:?}");
    bytes[1024] ^= 0x01;
    // The positive leg's provider process exits when its consumer dies, but
    // not instantaneously; while it lives the executable is text-busy on
    // Linux and sharing-locked on Windows. Retry the write on a bounded
    // window instead of assuming the teardown timing.
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        match std::fs::write(file, &bytes) {
            Ok(()) => break,
            Err(error) => {
                assert!(
                    Instant::now() < deadline,
                    "could not mutate {file:?}: {error}"
                );
                std::thread::sleep(Duration::from_millis(200));
            }
        }
    }
    println!("mutated one byte in {file:?}");
}

fn main() {
    let archive = PathBuf::from(std::env::args().nth(1).expect("archive path"));
    let mode = std::env::args()
        .nth(2)
        .unwrap_or_else(|| "textintel".to_owned());
    assert!(archive.is_file(), "archive missing: {archive:?}");
    let root = tempfile::tempdir().expect("tempdir");
    let root = root.path();
    let empty_bin = root.join("empty-bin");

    let installer = Installer::new(
        InstallerConfig {
            plugins_dir: root.join("plugins"),
            store_dir: root.join("store"),
            host: HostCompat::new(semver::Version::new(0, 4, 0)),
            retain_versions: 2,
            provider_endpoints: None,
        },
        std::sync::Arc::new(std::sync::RwLock::new(TrustStore::new())),
    );
    let prepared = installer
        .prepare(
            &archive,
            PackageOrigin::File,
            SignaturePolicy::AllowWithConsent,
        )
        .expect("prepare");
    let entry_rel = prepared.manifest.entry.clone();
    let outcome = installer
        .commit(
            &prepared,
            &CommitOptions {
                consent: Consent::Implicit {
                    replace_existing: false,
                },
                policy: None,
            },
            &NoopHooks,
            &NoopReporter,
        )
        .expect("commit");
    let install_dir = PathBuf::from(&outcome.directory);
    let entry = install_dir.join(&entry_rel);
    assert!(
        entry.is_file(),
        "installed entry missing: {entry:?} (from manifest entry {entry_rel})"
    );
    println!("installed {} at {install_dir:?}", prepared.manifest.id);

    let id = prepared.manifest.id.as_str();
    let version = prepared.manifest.version.as_str();
    let data_dir = root.join("data");
    let cwd = root.join("empty-cwd");

    match mode.as_str() {
        "textintel" => {
            let mut driver = spawn_plugin(
                &entry,
                &install_dir,
                &data_dir,
                &cwd,
                &empty_bin,
                id,
                version,
                None,
            );
            let (status, message) = wait_ready_or_failed(&mut driver);
            assert_eq!(
                status, "ready",
                "textintel warmup must reach ready, got `{status}`: {message}"
            );
            let enrich = serde_json::json!({
                "type": "enrich",
                "request": {
                    "processorId": "textintel.analyze",
                    "event": {
                        "type": "tiktok.chat",
                        "data": {"comment": "Hola como estas amigo"},
                        "user": {"uniqueId": "viewer1", "nickname": "Viewer One"},
                    },
                },
            });
            let response = call(&mut driver, "enrich-1", enrich);
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(true),
                "enrich failed: {response}"
            );
            let annotations = response
                .pointer("/result/annotations")
                .cloned()
                .unwrap_or_default();
            assert!(
                !annotations
                    .as_object()
                    .map(|o| o.is_empty())
                    .unwrap_or(true),
                "annotations must be nonempty engine output: {annotations}"
            );
            println!("textintel enrich annotations present (attention evidence verified)");
            drop(driver);

            // Negative leg: one mutated provider byte must be refused with an
            // explicit pin failure before any engine output is served.
            mutate_one_byte(&installed_provider_path(&install_dir));
            let neg_data = root.join("data-negative");
            let neg_cwd = root.join("empty-cwd-negative");
            let mut driver = spawn_plugin(
                &entry,
                &install_dir,
                &neg_data,
                &neg_cwd,
                &empty_bin,
                id,
                version,
                None,
            );
            let (status, message) = wait_ready_or_failed(&mut driver);
            assert_eq!(
                status, "failed",
                "tampered provider must surface an explicit warmup failure, got `{status}`"
            );
            let lower = message.to_ascii_lowercase();
            assert!(
                lower.contains("pin")
                    || lower.contains("sha256")
                    || lower.contains("digest")
                    || lower.contains("mismatch")
                    || lower.contains("verify"),
                "failure must name the pin/digest cause: {message}"
            );
            println!("NEGATIVE: explicit pin mismatch failure: {message}");
            println!("TEXTINTEL INSTALL SMOKE PASSED");
        }
        "tts" => {
            let mut driver = spawn_plugin(
                &entry,
                &install_dir,
                &data_dir,
                &cwd,
                &empty_bin,
                id,
                version,
                None,
            );
            std::thread::sleep(Duration::from_millis(500));
            assert!(
                driver.child.0.try_wait().unwrap().is_none(),
                "tts consumer exited during startup — initialize/provider spawn failed"
            );
            let response = call(
                &mut driver,
                "t-doctor",
                action_call("tts.doctor", serde_json::json!({})),
            );
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(true),
                "doctor failed: {response}"
            );
            println!("tts doctor ok");
            let response = call(&mut driver, "t-poll", serde_json::json!({"type": "poll"}));
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(true),
                "poll failed: {response}"
            );
            println!("tts poll ok");
            let response = call(
                &mut driver,
                "t-bad",
                action_call("tts.no-such-action", serde_json::json!({})),
            );
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(false),
                "invalid action must fail"
            );
            let error = response.get("error").and_then(|v| v.as_str()).unwrap_or("");
            assert!(
                error.contains("tts.no-such-action"),
                "typed error must round-trip: {error}"
            );
            println!("tts typed error ok: {error}");

            // Real chunked-transport proof: the base64 preview reply exceeds
            // 1 MiB and must reassemble byte-exactly. No synthesis or model
            // downloads happen in this fixture — audio decode/encode only.
            let wav = root.join("input-30s.wav");
            write_sine_wav(&wav);
            let response = call(
                &mut driver,
                "t-preview",
                action_call(
                    "tts.audio-preview",
                    serde_json::json!({
                        "path": wav.to_string_lossy(),
                        "durationSeconds": 30,
                    }),
                ),
            );
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(true),
                "audio-preview failed: {response}"
            );
            let declared = response
                .pointer("/result/result/bytes")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            assert_eq!(
                declared, 1_440_044,
                "preview must produce the exact 30 s mono 24 kHz WAV size, got {declared}"
            );
            let b64 = response
                .pointer("/result/result/wavBase64")
                .and_then(|v| v.as_str())
                .expect("base64 WAV");
            assert!(b64.len() > 1024 * 1024);
            let wav_bytes = base64::engine::general_purpose::STANDARD
                .decode(b64)
                .expect("decode preview WAV");
            assert_eq!(wav_bytes.len(), declared as usize);
            assert_eq!(&wav_bytes[..4], b"RIFF");
            assert_eq!(&wav_bytes[8..12], b"WAVE");
            assert_eq!(
                u32::from_le_bytes(wav_bytes[24..28].try_into().unwrap()),
                24_000
            );
            println!("tts audio-preview ok: decoded exact 1,440,044-byte RIFF/WAVE 24 kHz WAV, {} base64 chars across the chunked transport", b64.len());
            let response = call(
                &mut driver,
                "t-status",
                action_call("tts.status", serde_json::json!({})),
            );
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(true),
                "follow-up status failed: {response}"
            );
            println!("tts follow-up status ok — chunk sequencing intact");
            drop(driver);

            // Companion tamper leg: one mutated byte in the pinned ORT
            // companion library must refuse the spawn with the exact
            // companion digest cause on stderr and a non-success exit —
            // never silently execute against altered native code.
            #[cfg(windows)]
            const COMPANION_NAME: &str = "webgpu_dawn.dll";
            #[cfg(not(windows))]
            const COMPANION_NAME: &str = "libwebgpu_dawn.so";
            let companion = installed_provider_path(&install_dir).with_file_name(COMPANION_NAME);
            assert!(
                companion.is_file(),
                "installed companion missing: {companion:?}"
            );
            mutate_one_byte(&companion);
            let tamper_data = root.join("data-companion-tamper");
            let tamper_cwd = root.join("empty-cwd-companion-tamper");
            let stderr_path = root.join("companion-tamper-stderr.txt");
            let mut driver = spawn_plugin(
                &entry,
                &install_dir,
                &tamper_data,
                &tamper_cwd,
                &empty_bin,
                id,
                version,
                Some(&stderr_path),
            );
            let deadline = Instant::now() + Duration::from_secs(30);
            let status = loop {
                if let Some(status) = driver.child.0.try_wait().expect("try_wait") {
                    break status;
                }
                assert!(
                    Instant::now() < deadline,
                    "companion-tampered plugin must exit within 30 s"
                );
                std::thread::sleep(Duration::from_millis(200));
            };
            assert!(
                !status.success(),
                "companion tamper must surface a non-success exit, got {status}"
            );
            let stderr = std::fs::read_to_string(&stderr_path).expect("stderr capture");
            assert!(
                stderr.contains("companion digest mismatch"),
                "stderr must surface the exact companion digest cause: {stderr}"
            );
            println!(
                "COMPANION TAMPER: non-success exit ({status}) with exact companion digest cause surfaced"
            );
            println!("TTS INSTALL SMOKE PASSED");
        }
        "sonicboom" => {
            // The nested layout is the whole point of this fixture: the
            // entry is backend/dist/sonicboom-backend, so the pinned
            // `.prebind` tree resolves beside the executable leaf — prove
            // the lock-driven provider path exists exactly there.
            let nested_base = entry.parent().expect("entry parent");
            assert!(
                installed_provider_path(nested_base).is_file(),
                "nested installed provider missing beside {nested_base:?}"
            );
            println!("sonicboom nested provider layout verified");
            let mut driver = spawn_plugin(
                &entry,
                &install_dir,
                &data_dir,
                &cwd,
                &empty_bin,
                id,
                version,
                None,
            );
            std::thread::sleep(Duration::from_millis(500));
            assert!(
                driver.child.0.try_wait().unwrap().is_none(),
                "sonicboom consumer exited during startup — initialize/provider spawn failed"
            );
            let response = call(
                &mut driver,
                "sb-event",
                serde_json::json!({
                    "type": "event",
                    "event": {"topic": "live.disconnected", "data": {}},
                }),
            );
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(true),
                "live.disconnected event failed: {response}"
            );
            println!("sonicboom live.disconnected event ok");
            let response = call(&mut driver, "sb-poll", serde_json::json!({"type": "poll"}));
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(true),
                "poll failed: {response}"
            );
            assert_eq!(
                response
                    .pointer("/result/events/0/type")
                    .and_then(|v| v.as_str()),
                Some("sonicboom.speech-status"),
                "poll must surface the provider speech-status diagnostic: {response}"
            );
            println!("sonicboom poll speech-status diagnostic ok");
            let response = call(
                &mut driver,
                "sb-bad",
                action_call("sonicboom.no-such-action", serde_json::json!({})),
            );
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(false),
                "invalid action must fail"
            );
            let error = response.get("error").and_then(|v| v.as_str()).unwrap_or("");
            assert_eq!(
                error, "unsupported action: sonicboom.no-such-action",
                "typed error must round-trip exactly"
            );
            println!("sonicboom typed error ok: {error}");

            // Clean shutdown: the host protocol ends on stdin EOF, the thin
            // adapter forwards Shutdown into the provider session and the
            // worker joins — the process must exit successfully, bounded.
            drop(driver.child.0.stdin.take());
            let deadline = Instant::now() + Duration::from_secs(30);
            let status = loop {
                if let Some(status) = driver.child.0.try_wait().expect("try_wait") {
                    break status;
                }
                assert!(
                    Instant::now() < deadline,
                    "sonicboom plugin must exit within 30 s of stdin EOF"
                );
                std::thread::sleep(Duration::from_millis(200));
            };
            assert!(
                status.success(),
                "clean shutdown must exit successfully, got {status}"
            );
            println!("sonicboom clean shutdown ok ({status})");
            println!("SONICBOOM INSTALL SMOKE PASSED");
        }
        "event-gateway" => {
            // The packaged widget regression proof: the archive must carry
            // the staged dist/widgets tree beside the entry, and the pinned
            // provider — whose own executable lives in the managed artifact
            // cache — must resolve those assets through the exported plugin
            // package directory, not beside its own binary.
            let widget_html = install_dir.join("dist/widgets/overlay/index.html");
            assert!(
                widget_html.is_file(),
                "packaged widget asset missing: {widget_html:?}"
            );
            let expected_html = std::fs::read(&widget_html).unwrap();
            println!("event-gateway packaged widget asset present");

            // Reserve then release an ephemeral loopback port; port 0 is
            // rejected by the schema, so the release-then-bind race is
            // accepted as in every loopback test harness.
            let probe = std::net::TcpListener::bind("127.0.0.1:0").expect("probe bind");
            let port = probe.local_addr().unwrap().port();
            drop(probe);
            let settings_dir = data_dir.join(id);
            std::fs::create_dir_all(&settings_dir).unwrap();
            std::fs::write(
                settings_dir.join("settings.json"),
                serde_json::json!({"port": port}).to_string(),
            )
            .unwrap();

            let mut driver = spawn_plugin(
                &entry,
                &install_dir,
                &data_dir,
                &cwd,
                &empty_bin,
                id,
                version,
                None,
            );
            std::thread::sleep(Duration::from_millis(500));
            assert!(
                driver.child.0.try_wait().unwrap().is_none(),
                "event-gateway consumer exited during startup — initialize/provider spawn failed"
            );
            let response = call(
                &mut driver,
                "gw-event",
                serde_json::json!({
                    "type": "event",
                    "event": {"topic": "live.disconnected", "data": {}},
                }),
            );
            assert_eq!(
                response.get("ok").and_then(|v| v.as_bool()),
                Some(true),
                "live.disconnected event failed: {response}"
            );
            println!("event-gateway live.disconnected event ok");

            // Bounded loopback HTTP probe: one request per connection,
            // response read to EOF with a hard byte cap.
            fn http_get(port: u16, path: &str) -> (String, Vec<u8>) {
                use std::io::{Read as _, Write as _};
                let mut stream = std::net::TcpStream::connect(("127.0.0.1", port))
                    .unwrap_or_else(|error| panic!("connect {path}: {error}"));
                stream
                    .set_read_timeout(Some(Duration::from_secs(10)))
                    .unwrap();
                stream
                    .write_all(
                        format!(
                            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"
                        )
                        .as_bytes(),
                    )
                    .unwrap();
                let mut bytes = Vec::new();
                let mut chunk = [0_u8; 8192];
                loop {
                    let read = stream
                        .read(&mut chunk)
                        .unwrap_or_else(|error| panic!("read {path}: {error}"));
                    if read == 0 {
                        break;
                    }
                    bytes.extend_from_slice(&chunk[..read]);
                    assert!(bytes.len() <= 1024 * 1024, "unbounded response for {path}");
                }
                let text = String::from_utf8_lossy(&bytes);
                let status = text.lines().next().unwrap_or("").to_owned();
                let body = bytes
                    .windows(4)
                    .position(|window| window == b"\r\n\r\n")
                    .map(|pos| bytes[pos + 4..].to_vec())
                    .unwrap_or_default();
                (status, body)
            }

            let (status, body) = http_get(port, "/health");
            assert!(
                status.contains("200"),
                "/health must answer 200, got: {status}"
            );
            assert!(
                String::from_utf8_lossy(&body).contains("\"ok\":true"),
                "/health body must report ok: {}",
                String::from_utf8_lossy(&body)
            );
            println!("event-gateway /health served on loopback");

            let (status, body) = http_get(port, "/widgets/overlay/");
            assert!(
                status.contains("200"),
                "/widgets/overlay/ must answer 200, got: {status}"
            );
            assert_eq!(
                body, expected_html,
                "served widget HTML must equal the installed packaged asset byte-exactly"
            );
            println!("event-gateway /widgets/overlay/ served the packaged asset byte-exactly");

            // Clean shutdown: stdin EOF, bounded successful exit, then the
            // loopback listener must be gone.
            drop(driver.child.0.stdin.take());
            let deadline = Instant::now() + Duration::from_secs(30);
            let status = loop {
                if let Some(status) = driver.child.0.try_wait().expect("try_wait") {
                    break status;
                }
                assert!(
                    Instant::now() < deadline,
                    "event-gateway plugin must exit within 30 s of stdin EOF"
                );
                std::thread::sleep(Duration::from_millis(200));
            };
            assert!(
                status.success(),
                "clean shutdown must exit successfully, got {status}"
            );
            assert!(
                std::net::TcpStream::connect(("127.0.0.1", port)).is_err(),
                "gateway listener must be closed after clean shutdown"
            );
            println!("event-gateway clean shutdown ok, listener closed ({status})");
            println!("EVENT-GATEWAY INSTALL SMOKE PASSED");
        }
        other => panic!("unknown mode {other}"),
    }
}
