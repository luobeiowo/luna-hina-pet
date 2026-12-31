use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

pub const DEFAULT_SHORTCUT: &str = "CommandOrControl+Shift+E";
pub const LUNA_COOLDOWN_DURATION_MS: u64 = 3 * 60 * 60 * 1000;

fn default_shortcut() -> String {
    DEFAULT_SHORTCUT.to_string()
}

fn default_pet_visible() -> bool {
    true
}

fn default_pet_resolution() -> String {
    "240".to_string()
}

fn default_clipboard_mode() -> String {
    "white_bg".to_string()
}

fn default_initial_satiety() -> u8 {
    30
}

fn default_game_character() -> String {
    "hina".to_string()
}

fn default_game_difficulty() -> String {
    "normal".to_string()
}

fn default_game_volume() -> u8 {
    70
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameRecordEntry {
    #[serde(default)]
    pub high_score: u32,
    #[serde(default)]
    pub best_sec: u32,
    #[serde(default)]
    pub best_combo: u32,
    #[serde(default)]
    pub best_accuracy: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    #[serde(default)]
    pub pet_x: Option<i32>,
    #[serde(default)]
    pub pet_y: Option<i32>,
    #[serde(default = "default_pet_visible")]
    pub pet_visible: bool,
    #[serde(default = "default_pet_resolution")]
    pub pet_resolution: String,
    #[serde(default = "default_clipboard_mode")]
    pub clipboard_mode: String,
    #[serde(default)]
    pub luna_cooldown_until_ms: Option<u64>,
    #[serde(default)]
    pub game_high_score: u32,
    #[serde(default)]
    pub challenge_high_score: u32,
    #[serde(default)]
    pub endless_high_score: u32,
    #[serde(default)]
    pub endless_best_sec: u32,
    #[serde(default)]
    pub game_records: BTreeMap<String, GameRecordEntry>,
    #[serde(default = "default_initial_satiety")]
    pub initial_satiety: u8,
    #[serde(default = "default_game_character")]
    pub game_character: String,
    #[serde(default = "default_game_difficulty")]
    pub game_difficulty: String,
    #[serde(default = "default_game_volume")]
    pub game_volume: u8,
    #[serde(default)]
    pub game_muted: bool,
    #[serde(default)]
    pub game_window_width: Option<u32>,
    #[serde(default)]
    pub game_window_height: Option<u32>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            shortcut: default_shortcut(),
            pet_x: None,
            pet_y: None,
            pet_visible: true,
            pet_resolution: default_pet_resolution(),
            clipboard_mode: default_clipboard_mode(),
            luna_cooldown_until_ms: None,
            game_high_score: 0,
            challenge_high_score: 0,
            endless_high_score: 0,
            endless_best_sec: 0,
            game_records: BTreeMap::new(),
            initial_satiety: default_initial_satiety(),
            game_character: default_game_character(),
            game_difficulty: default_game_difficulty(),
            game_volume: default_game_volume(),
            game_muted: false,
            game_window_width: None,
            game_window_height: None,
        }
    }
}

pub fn config_file_path(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = app.path().app_config_dir() {
        return dir.join("config.json");
    }
    std::env::temp_dir()
        .join("hina-luna-companion")
        .join("config.json")
}

pub fn load_config(path: &Path) -> AppConfig {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<AppConfig>(&raw).unwrap_or_default(),
        Err(_) => AppConfig::default(),
    }
}

pub fn save_config(path: &Path, cfg: &AppConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let serialized =
        serde_json::to_string_pretty(cfg).map_err(|e| format!("序列化配置失败: {e}"))?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, serialized).map_err(|e| format!("写入临时配置失败: {e}"))?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp_path, path).map_err(|e| format!("保存配置文件失败: {e}"))?;
    Ok(())
}

pub fn now_epoch_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_config_deserializes_with_safe_game_defaults() {
        let legacy_json = r#"{
            "shortcut": "CommandOrControl+Shift+E",
            "gameHighScore": 1200,
            "initialSatiety": 30,
            "gameCharacter": "luna",
            "gameDifficulty": "hard"
        }"#;
        let cfg: AppConfig = serde_json::from_str(legacy_json).expect("legacy config should parse");
        assert_eq!(cfg.game_high_score, 1200);
        assert_eq!(cfg.game_character, "luna");
        assert_eq!(cfg.game_difficulty, "hard");
        assert_eq!(cfg.game_volume, 70);
        assert!(!cfg.game_muted);
        assert!(cfg.game_records.is_empty());
        assert_eq!(cfg.game_window_width, None);
        assert_eq!(cfg.game_window_height, None);
    }
}
