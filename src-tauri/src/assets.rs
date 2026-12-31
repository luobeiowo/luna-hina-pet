use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StickerItem {
    pub id: String,
    pub group: String,
    pub label: String,
    pub keywords: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StickerCatalog {
    pub stickers: Vec<StickerItem>,
    pub assets_dir: String,
    pub available_240: usize,
    pub available_512: usize,
    pub missing_ids: Vec<String>,
    pub warning: Option<String>,
}

fn dir_has_any_png(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && path
                .extension()
                .and_then(|s| s.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("png"))
                .unwrap_or(false)
        {
            return true;
        }
    }
    false
}

fn has_sticker_images(dir: &Path) -> bool {
    dir_has_any_png(&dir.join("240")) || dir_has_any_png(&dir.join("512"))
}

fn has_stickers_metadata(dir: &Path) -> bool {
    dir.join("stickers.json").is_file()
}

pub fn resolve_stickers_dir(app: &AppHandle) -> PathBuf {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(custom) = std::env::var("HINA_LUNA_ASSETS_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            candidates.push(p.clone());
            candidates.push(p.join("stickers"));
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors() {
            candidates.push(ancestor.join("assets").join("stickers"));
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors() {
            candidates.push(ancestor.join("assets").join("stickers"));
        }
    }

    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("assets").join("stickers"));
    }

    // Pass 1 (highest priority): directory with BOTH stickers.json AND actual PNG files.
    if let Some(best) = candidates
        .iter()
        .find(|dir| has_stickers_metadata(dir) && has_sticker_images(dir))
    {
        return best.clone();
    }

    // Pass 2: directory with actual PNG files even if stickers.json is missing.
    if let Some(with_imgs) = candidates.iter().find(|dir| has_sticker_images(dir)) {
        return with_imgs.clone();
    }

    // Pass 3: directory with stickers.json only (graceful placeholder fallback).
    if let Some(meta_only) = candidates.iter().find(|dir| has_stickers_metadata(dir)) {
        return meta_only.clone();
    }

    PathBuf::from("assets").join("stickers")
}

pub fn is_valid_sticker_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 24
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn resolve_sticker_png(stickers_dir: &Path, id: &str, preferred_size: &str) -> Option<PathBuf> {
    if !is_valid_sticker_id(id) {
        return None;
    }

    let order = if preferred_size == "512" {
        ["512", "240"]
    } else {
        ["240", "512"]
    };

    for size in order {
        let candidate = stickers_dir.join(size).join(format!("{id}.png"));
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

pub fn load_sticker_catalog(stickers_dir: &Path) -> StickerCatalog {
    let json_path = stickers_dir.join("stickers.json");
    let raw = match fs::read_to_string(&json_path) {
        Ok(content) => content,
        Err(err) => {
            return StickerCatalog {
                stickers: Vec::new(),
                assets_dir: stickers_dir.display().to_string(),
                available_240: 0,
                available_512: 0,
                missing_ids: Vec::new(),
                warning: Some(format!(
                    "未找到 stickers.json（{}）：{err}。请确认贴图包已解压至 assets/stickers/ 目录。",
                    json_path.display()
                )),
            };
        }
    };

    let stickers: Vec<StickerItem> = match serde_json::from_str(&raw) {
        Ok(list) => list,
        Err(err) => {
            return StickerCatalog {
                stickers: Vec::new(),
                assets_dir: stickers_dir.display().to_string(),
                available_240: 0,
                available_512: 0,
                missing_ids: Vec::new(),
                warning: Some(format!("解析 stickers.json 失败：{err}")),
            };
        }
    };

    let mut available_240 = 0usize;
    let mut available_512 = 0usize;
    let mut missing_ids = Vec::new();

    for item in &stickers {
        let has_240 = stickers_dir
            .join("240")
            .join(format!("{}.png", item.id))
            .is_file();
        let has_512 = stickers_dir
            .join("512")
            .join(format!("{}.png", item.id))
            .is_file();
        if has_240 {
            available_240 += 1;
        }
        if has_512 {
            available_512 += 1;
        }
        if !has_240 && !has_512 {
            missing_ids.push(item.id.clone());
        }
    }

    let warning = if !missing_ids.is_empty() {
        Some(format!(
            "有 {} 张贴图暂未解压到 assets/stickers/240 或 512（示例：{}），界面将自动降级占位。",
            missing_ids.len(),
            missing_ids
                .iter()
                .take(4)
                .cloned()
                .collect::<Vec<_>>()
                .join(", ")
        ))
    } else {
        None
    };

    StickerCatalog {
        stickers,
        assets_dir: stickers_dir.display().to_string(),
        available_240,
        available_512,
        missing_ids,
        warning,
    }
}

pub fn serve_sticker_uri(
    stickers_dir: &Path,
    uri_path: &str,
) -> tauri::http::Response<Vec<u8>> {
    let trimmed = uri_path.trim_start_matches('/');
    let mut parts = trimmed.split('/');

    let (file_path, content_type) = match (parts.next(), parts.next(), parts.next()) {
        (Some("stickers.json"), None, None) => (
            stickers_dir.join("stickers.json"),
            "application/json; charset=utf-8",
        ),
        (Some(size @ ("240" | "512")), Some(file_name), None) => {
            let Some(stem) = file_name.strip_suffix(".png") else {
                return not_found_response("Invalid sticker filename");
            };
            if !is_valid_sticker_id(stem) {
                return not_found_response("Invalid sticker id");
            }
            let primary = stickers_dir.join(size).join(file_name);
            if primary.is_file() {
                (primary, "image/png")
            } else {
                let fallback_size = if size == "512" { "240" } else { "512" };
                (
                    stickers_dir.join(fallback_size).join(file_name),
                    "image/png",
                )
            }
        }
        _ => return not_found_response("Unknown sticker resource path"),
    };

    match fs::read(&file_path) {
        Ok(bytes) => tauri::http::Response::builder()
            .status(200)
            .header("Content-Type", content_type)
            .header("Access-Control-Allow-Origin", "*")
            .header("Cache-Control", "no-store")
            .body(bytes)
            .unwrap_or_else(|_| not_found_response("Response build error")),
        Err(_) => not_found_response("Sticker asset missing"),
    }
}

fn not_found_response(message: &str) -> tauri::http::Response<Vec<u8>> {
    tauri::http::Response::builder()
        .status(404)
        .header("Content-Type", "text/plain; charset=utf-8")
        .header("Access-Control-Allow-Origin", "*")
        .body(message.as_bytes().to_vec())
        .expect("build 404 response")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_stickers_directory_loads_all_72_pngs() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("assets")
            .join("stickers");
        assert!(has_stickers_metadata(&dir));
        assert!(has_sticker_images(&dir));
        let catalog = load_sticker_catalog(&dir);
        assert_eq!(catalog.stickers.len(), 72);
        assert_eq!(catalog.available_240, 72);
        assert_eq!(catalog.available_512, 72);
        assert!(catalog.missing_ids.is_empty());

        let resp = serve_sticker_uri(&dir, "/240/H01.png");
        assert_eq!(resp.status(), 200);
        assert!(resp.body().len() > 10_000);
    }
}
