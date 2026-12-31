use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::config::now_epoch_ms;

const POLL_INTERVAL_SECS: u64 = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeSnapshot {
    pub bridge_dir: String,
    pub available: bool,
    pub state_status: Option<String>,
    pub task_id: Option<String>,
    pub requested_by: Option<String>,
    pub state_updated_at: Option<String>,
    pub just_finished_at_ms: Option<u64>,
    pub l_inbox_unread: bool,
    pub l_inbox_updated_at_ms: Option<u64>,
    pub last_checked_at_ms: u64,
}

#[derive(Debug, Deserialize)]
struct BridgeStateFile {
    task_id: Option<String>,
    status: Option<String>,
    requested_by: Option<String>,
    updated_at: Option<String>,
}

pub struct BridgeWatcherState {
    snapshot: Mutex<BridgeSnapshot>,
}

impl BridgeWatcherState {
    pub fn new(bridge_dir: Option<&Path>) -> Self {
        let dir_str = bridge_dir
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        let available = bridge_dir.map(|p| p.is_dir()).unwrap_or(false);
        Self {
            snapshot: Mutex::new(BridgeSnapshot {
                bridge_dir: dir_str,
                available,
                state_status: None,
                task_id: None,
                requested_by: None,
                state_updated_at: None,
                just_finished_at_ms: None,
                l_inbox_unread: false,
                l_inbox_updated_at_ms: None,
                last_checked_at_ms: now_epoch_ms(),
            }),
        }
    }

    pub fn snapshot(&self) -> BridgeSnapshot {
        self.snapshot
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_else(|_| BridgeSnapshot {
                bridge_dir: String::new(),
                available: false,
                state_status: None,
                task_id: None,
                requested_by: None,
                state_updated_at: None,
                just_finished_at_ms: None,
                l_inbox_unread: false,
                l_inbox_updated_at_ms: None,
                last_checked_at_ms: now_epoch_ms(),
            })
    }

    pub fn dismiss_l_inbox_alert(&self, app: &AppHandle) -> BridgeSnapshot {
        let updated = if let Ok(mut guard) = self.snapshot.lock() {
            guard.l_inbox_unread = false;
            guard.clone()
        } else {
            self.snapshot()
        };
        let _ = app.emit("bridge:update", &updated);
        updated
    }
}

fn looks_like_bridge_dir(dir: &Path) -> bool {
    dir.is_dir() && dir.join("state.json").is_file() && dir.join("l-inbox.md").is_file()
}

/// Resolves an optional local bridge directory without hardcoding any machine-specific path:
/// 1. `HINA_LUNA_BRIDGE_DIR` environment variable if set.
/// 2. Sibling directory of the app folder containing both `state.json` and `l-inbox.md` (read-only discovery).
pub fn resolve_bridge_dir() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("HINA_LUNA_BRIDGE_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }

    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            roots.push(exe_dir.to_path_buf());
            if let Some(parent) = exe_dir.parent() {
                roots.push(parent.to_path_buf());
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd.clone());
        if let Some(parent) = cwd.parent() {
            roots.push(parent.to_path_buf());
        }
    }

    for root in roots {
        if looks_like_bridge_dir(&root) {
            return Some(root);
        }
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if looks_like_bridge_dir(&path) {
                return Some(path);
            }
        }
    }

    None
}

fn file_mtime(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).ok()?.modified().ok()
}

fn system_time_to_ms(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Strictly read-only background watcher:
/// - Checks mtime of `state.json` and `l-inbox.md` every 3 seconds.
/// - Never reads file contents when mtime is unchanged.
/// - Never writes, creates, or mutates anything inside the bridge directory.
pub fn spawn_readonly_watcher(
    app: AppHandle,
    bridge_dir: Option<PathBuf>,
    shared: Arc<BridgeWatcherState>,
) {
    let Some(bridge_dir) = bridge_dir else {
        return;
    };
    thread::Builder::new()
        .name("bridge-readonly-watcher".to_string())
        .spawn(move || {
            let state_path = bridge_dir.join("state.json");
            let l_inbox_path = bridge_dir.join("l-inbox.md");

            let mut last_state_mtime: Option<SystemTime> = None;
            let mut last_l_inbox_mtime: Option<SystemTime> = file_mtime(&l_inbox_path);
            let mut last_known_status: Option<String> = None;
            let mut initialized_state = false;

            loop {
                let mut changed = false;
                let dir_exists = bridge_dir.is_dir();

                // 1. Check state.json mtime (read ONLY when mtime changes)
                let current_state_mtime = file_mtime(&state_path);
                let parsed_state = if current_state_mtime.is_some()
                    && current_state_mtime != last_state_mtime
                {
                    last_state_mtime = current_state_mtime;
                    fs::read_to_string(&state_path)
                        .ok()
                        .and_then(|raw| serde_json::from_str::<BridgeStateFile>(&raw).ok())
                } else {
                    None
                };

                // 2. Check l-inbox.md mtime (strictly metadata-only; never touches file)
                let current_l_inbox_mtime = file_mtime(&l_inbox_path);
                let l_inbox_bumped = match (last_l_inbox_mtime, current_l_inbox_mtime) {
                    (Some(prev), Some(curr)) if curr > prev => {
                        last_l_inbox_mtime = Some(curr);
                        true
                    }
                    (None, Some(curr)) => {
                        last_l_inbox_mtime = Some(curr);
                        true
                    }
                    _ => false,
                };

                let now_ms = now_epoch_ms();
                let maybe_emit = if let Ok(mut guard) = shared.snapshot.lock() {
                    if guard.available != dir_exists {
                        guard.available = dir_exists;
                        changed = true;
                    }
                    guard.last_checked_at_ms = now_ms;

                    if let Some(parsed) = parsed_state {
                        let new_status = parsed.status.map(|s| s.trim().to_lowercase());
                        if initialized_state
                            && new_status.as_deref() == Some("done")
                            && last_known_status.as_deref() != Some("done")
                        {
                            guard.just_finished_at_ms = Some(now_ms);
                        }
                        if new_status.as_deref() == Some("running") {
                            guard.just_finished_at_ms = None;
                        }
                        last_known_status = new_status.clone();
                        initialized_state = true;

                        guard.state_status = new_status;
                        guard.task_id = parsed.task_id;
                        guard.requested_by = parsed.requested_by;
                        guard.state_updated_at = parsed.updated_at;
                        changed = true;
                    } else if !initialized_state && current_state_mtime.is_none() {
                        initialized_state = true;
                    }

                    if l_inbox_bumped {
                        guard.l_inbox_unread = true;
                        guard.l_inbox_updated_at_ms =
                            current_l_inbox_mtime.map(system_time_to_ms).or(Some(now_ms));
                        changed = true;
                    }

                    if changed {
                        Some(guard.clone())
                    } else {
                        None
                    }
                } else {
                    None
                };

                if let Some(snapshot) = maybe_emit {
                    let _ = app.emit("bridge:update", &snapshot);
                }

                thread::sleep(Duration::from_secs(POLL_INTERVAL_SECS));
            }
        })
        .ok();
}
