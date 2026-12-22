//! Model file management and the ONNX inference session.
//!
//! Downloads are pinned by trusted size and sha256, exactly like the tts
//! plugin: the model is data, but it is still executable inference input, so
//! every byte is verified before the file is finalized.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use sha2::{Digest, Sha256};

pub const HF_REPO: &str = "onnx-community/d1-omni-600M-ONNX";
pub const HF_REVISION: &str = "main";

pub struct ModelFile {
    pub name: &'static str,
    pub url_path: &'static str,
    pub size: u64,
    pub sha256: &'static str,
}

/// The text-only composed graph (embedding + trunk + decision head), its
/// external weight data and the shared LFM2 tokenizer. Vision/audio encoders
/// are never needed for chat moderation.
pub const MODEL_FILES: &[ModelFile] = &[
    ModelFile {
        name: "model_quantized.onnx",
        url_path: "onnx/model_quantized.onnx",
        size: 445_782,
        sha256: "e7b2d045b2efcdc38b9595aa5f00ec2c08098f997f136837c97ecad129834d74",
    },
    ModelFile {
        name: "model_quantized.onnx_data",
        url_path: "onnx/model_quantized.onnx_data",
        size: 405_883_392,
        sha256: "9b84acb248daac2299df481240f5e6d2cd2f763aa1b8ccf73e7200848fab60da",
    },
    ModelFile {
        name: "tokenizer.json",
        url_path: "tokenizer.json",
        size: 4_733_371,
        sha256: "1efc3a6609abf6b63b1f47188d139f3b59973a6a434dffe970a7261a51ed2711",
    },
];

pub fn model_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("models").join("d1-omni-600m")
}

pub fn model_present(dir: &Path) -> bool {
    MODEL_FILES.iter().all(|file| {
        dir.join(file.name)
            .metadata()
            .is_ok_and(|meta| meta.len() == file.size)
    })
}

fn hex_digest(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Downloads one pinned file with byte progress callbacks, verifying size
/// and sha256 before renaming into place. Existing verified files skip.
pub fn download_model_file(
    client: &reqwest::blocking::Client,
    dir: &Path,
    file: &ModelFile,
    mut on_bytes: impl FnMut(u64),
) -> Result<bool> {
    let destination = dir.join(file.name);
    if destination
        .metadata()
        .is_ok_and(|meta| meta.len() == file.size)
    {
        return Ok(false);
    }
    fs::create_dir_all(dir)?;
    let temporary = dir.join(format!("{}.download", file.name));
    let url = format!(
        "https://huggingface.co/{HF_REPO}/resolve/{HF_REVISION}/{}",
        file.url_path
    );
    let response = client
        .get(&url)
        .send()
        .and_then(|response| response.error_for_status())
        .with_context(|| format!("could not download {}", file.name))?;
    let mut writer = fs::File::create(&temporary)
        .with_context(|| format!("could not create {}", temporary.display()))?;
    let mut limited = response.take(file.size.saturating_add(1));
    let mut hasher = Sha256::new();
    let mut written = 0_u64;
    let mut buffer = [0_u8; 128 * 1024];
    let result = loop {
        match limited.read(&mut buffer) {
            Ok(0) => break Ok(()),
            Ok(read) => {
                use std::io::Write;
                if let Err(error) = writer.write_all(&buffer[..read]) {
                    break Err(anyhow!(error));
                }
                hasher.update(&buffer[..read]);
                written += read as u64;
                on_bytes(written);
            }
            Err(error) => break Err(anyhow!(error)),
        }
    };
    if let Err(error) = result {
        let _ = fs::remove_file(&temporary);
        return Err(error).with_context(|| format!("download of {} failed", file.name));
    }
    if written != file.size {
        let _ = fs::remove_file(&temporary);
        return Err(anyhow!(
            "download size {written} does not match trusted size {} for {}",
            file.size,
            file.name
        ));
    }
    let digest = hex_digest(&hasher.finalize());
    if !digest.eq_ignore_ascii_case(file.sha256) {
        let _ = fs::remove_file(&temporary);
        return Err(anyhow!("hash mismatch for downloaded {}", file.name));
    }
    fs::rename(&temporary, &destination)
        .with_context(|| format!("could not finalize {}", destination.display()))?;
    Ok(true)
}
