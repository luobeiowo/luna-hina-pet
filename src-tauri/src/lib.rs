mod assets;
mod bridge_watcher;
mod clipboard_win;
mod config;
mod shortcut;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_global_shortcut::ShortcutState;

use assets::{
    load_sticker_catalog, resolve_sticker_png, resolve_stickers_dir, serve_sticker_uri,
    StickerCatalog,
};
use bridge_watcher::{
    resolve_bridge_dir, spawn_readonly_watcher, BridgeSnapshot, BridgeWatcherState,
};
use config::{
    config_file_path, load_config, now_epoch_ms, save_config, AppConfig, GameRecordEntry,
    LUNA_COOLDOWN_DURATION_MS,
};
use shortcut::{apply_global_shortcut, format_display_shortcut};

struct AppState {
    config: Mutex<AppConfig>,
    config_path: PathBuf,
    stickers_dir: PathBuf,
    bridge: Arc<BridgeWatcherState>,
    picker_menu_item: Mutex<Option<MenuItem<Wry>>>,
}

fn position_pet_default(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if let Ok(Some(monitor)) = win.current_monitor() {
        let size = monitor.size();
        let pos = monitor.position();
        let scale = monitor.scale_factor();
        let win_w = (240.0 * scale) as i32;
        let win_h = (280.0 * scale) as i32;
        let margin_x = (24.0 * scale) as i32;
        let margin_y = (64.0 * scale) as i32;
        let target_x = pos.x + size.width as i32 - win_w - margin_x;
        let target_y = pos.y + size.height as i32 - win_h - margin_y;
        let _ = win.set_position(PhysicalPosition::new(target_x.max(pos.x), target_y.max(pos.y)));
    }
}

fn apply_saved_pet_position(app: &AppHandle, cfg: &AppConfig) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if let (Some(x), Some(y)) = (cfg.pet_x, cfg.pet_y) {
        if let Ok(Some(monitor)) = win.current_monitor() {
            let size = monitor.size();
            let pos = monitor.position();
            let max_x = pos.x + size.width as i32 - 80;
            let max_y = pos.y + size.height as i32 - 80;
            let clamped_x = x.clamp(pos.x - 40, max_x.max(pos.x));
            let clamped_y = y.clamp(pos.y - 40, max_y.max(pos.y));
            let _ = win.set_position(PhysicalPosition::new(clamped_x, clamped_y));
            return;
        }
        let _ = win.set_position(PhysicalPosition::new(x, y));
    } else {
        position_pet_default(app);
    }
}

fn set_pet_visibility_internal(app: &AppHandle, visible: bool) {
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut cfg) = state.config.lock() {
            cfg.pet_visible = visible;
            let _ = save_config(&state.config_path, &cfg);
        }
    }
    if let Some(win) = app.get_webview_window("main") {
        if visible {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        } else {
            let _ = win.hide();
        }
    }
    let _ = app.emit("pet:visibility", visible);
}

fn toggle_pet_visibility(app: &AppHandle) {
    let currently_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(true);
    set_pet_visibility_internal(app, !currently_visible);
}

pub fn toggle_picker_window(app: &AppHandle) {
    if let Some(existing) = app.get_webview_window("picker") {
        let _ = existing.close();
        return;
    }
    spawn_window_open(app, open_or_focus_picker);
}

fn spawn_window_open(app: &AppHandle, opener: fn(&AppHandle)) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        opener(&handle);
    });
}

fn open_or_focus_picker(app: &AppHandle) {
    if let Some(existing) = app.get_webview_window("picker") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }

    let _ = WebviewWindowBuilder::new(app, "picker", WebviewUrl::App("index.html".into()))
        .title("表情包速发 · Hina & Luna")
        .inner_size(560.0, 520.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .center()
        .build();
}

const DEFAULT_GAME_WIN_W: f64 = 640.0;
const DEFAULT_GAME_WIN_H: f64 = 740.0;
const MIN_GAME_WIN_W: u32 = 480;
const MIN_GAME_WIN_H: u32 = 580;
const MAX_GAME_WIN_W: u32 = 2560;
const MAX_GAME_WIN_H: u32 = 1600;

fn clamp_game_window_size(w: u32, h: u32) -> (u32, u32) {
    (
        w.clamp(MIN_GAME_WIN_W, MAX_GAME_WIN_W),
        h.clamp(MIN_GAME_WIN_H, MAX_GAME_WIN_H),
    )
}

fn persist_game_window_size_from_window(app: &AppHandle, win: &tauri::Window) {
    if win.is_minimized().unwrap_or(false) || win.is_maximized().unwrap_or(false) {
        return;
    }
    let Ok(phys) = win.inner_size() else {
        return;
    };
    let scale = win.scale_factor().unwrap_or(1.0).max(0.5);
    let logical_w = (phys.width as f64 / scale).round() as u32;
    let logical_h = (phys.height as f64 / scale).round() as u32;
    if logical_w < MIN_GAME_WIN_W || logical_h < MIN_GAME_WIN_H {
        return;
    }
    let (cw, ch) = clamp_game_window_size(logical_w, logical_h);
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut cfg) = state.config.lock() {
            if cfg.game_window_width != Some(cw) || cfg.game_window_height != Some(ch) {
                cfg.game_window_width = Some(cw);
                cfg.game_window_height = Some(ch);
                let _ = save_config(&state.config_path, &cfg);
            }
        }
    }
}

fn open_or_focus_game(app: &AppHandle) {
    if let Some(existing) = app.get_webview_window("game") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }

    let (init_w, init_h) = app
        .try_state::<AppState>()
        .and_then(|s| s.config.lock().ok().map(|c| (c.game_window_width, c.game_window_height)))
        .and_then(|(w, h)| match (w, h) {
            (Some(w), Some(h)) => {
                let (cw, ch) = clamp_game_window_size(w, h);
                Some((cw as f64, ch as f64))
            }
            _ => None,
        })
        .unwrap_or((DEFAULT_GAME_WIN_W, DEFAULT_GAME_WIN_H));

    let _ = WebviewWindowBuilder::new(app, "game", WebviewUrl::App("index.html".into()))
        .title("投喂 Hina & 露娜 · 饱腹大作战")
        .inner_size(init_w, init_h)
        .min_inner_size(MIN_GAME_WIN_W as f64, MIN_GAME_WIN_H as f64)
        .resizable(true)
        .center()
        .build();
}

fn open_or_focus_settings(app: &AppHandle) {
    if let Some(existing) = app.get_webview_window("settings") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }

    let _ = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("index.html".into()))
        .title("快捷键与偏好设置 · Hina & Luna")
        .inner_size(480.0, 540.0)
        .min_inner_size(420.0, 460.0)
        .resizable(true)
        .center()
        .build();
}

fn start_or_reset_luna_cooldown_internal(app: &AppHandle) -> AppConfig {
    let until = now_epoch_ms() + LUNA_COOLDOWN_DURATION_MS;
    let updated = if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut cfg) = state.config.lock() {
            cfg.luna_cooldown_until_ms = Some(until);
            let _ = save_config(&state.config_path, &cfg);
            cfg.clone()
        } else {
            AppConfig::default()
        }
    } else {
        AppConfig::default()
    };
    let _ = app.emit("config:update", &updated);
    updated
}

fn setup_tray(app: &AppHandle, initial_shortcut: &str) -> tauri::Result<MenuItem<Wry>> {
    let toggle_pet_item = MenuItem::with_id(app, "toggle_pet", "显示/隐藏桌宠", true, None::<&str>)?;
    let picker_label = format!("打开表情包速发 ({})", format_display_shortcut(initial_shortcut));
    let open_picker_item = MenuItem::with_id(app, "open_picker", picker_label, true, None::<&str>)?;
    let open_game_item =
        MenuItem::with_id(app, "open_game", "玩一局：投喂 Hina & 露娜", true, None::<&str>)?;
    let cooldown_item = MenuItem::with_id(
        app,
        "luna_cooldown",
        "开启/重置露娜 3h 冷却计时",
        true,
        None::<&str>,
    )?;
    let settings_item = MenuItem::with_id(app, "open_settings", "快捷键设置", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &toggle_pet_item,
            &open_picker_item,
            &open_game_item,
            &cooldown_item,
            &settings_item,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("hina-luna-tray")
        .menu(&menu)
        .tooltip("Hina & Luna 桌面伴侣")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle_pet" => toggle_pet_visibility(app),
            "open_picker" => spawn_window_open(app, open_or_focus_picker),
            "open_game" => spawn_window_open(app, open_or_focus_game),
            "luna_cooldown" => {
                let _ = start_or_reset_luna_cooldown_internal(app);
            }
            "open_settings" => spawn_window_open(app, open_or_focus_settings),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                set_pet_visibility_internal(tray.app_handle(), true);
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let _ = builder.build(app)?;
    Ok(open_picker_item)
}

#[tauri::command]
fn get_app_config(state: State<'_, AppState>) -> AppConfig {
    state
        .config
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn save_pet_position(x: i32, y: i32, state: State<'_, AppState>) -> Result<(), String> {
    let mut cfg = state.config.lock().map_err(|_| "配置锁异常".to_string())?;
    cfg.pet_x = Some(x);
    cfg.pet_y = Some(y);
    save_config(&state.config_path, &cfg)
}

#[tauri::command]
fn reset_pet_position(app: AppHandle, state: State<'_, AppState>) -> Result<AppConfig, String> {
    let updated = {
        let mut cfg = state.config.lock().map_err(|_| "配置锁异常".to_string())?;
        cfg.pet_x = None;
        cfg.pet_y = None;
        save_config(&state.config_path, &cfg)?;
        cfg.clone()
    };
    position_pet_default(&app);
    let _ = app.emit("config:update", &updated);
    Ok(updated)
}

#[tauri::command]
fn update_shortcut(
    shortcut_str: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    let applied = apply_global_shortcut(&app, &shortcut_str)?;
    let updated = {
        let mut cfg = state.config.lock().map_err(|_| "配置锁异常".to_string())?;
        cfg.shortcut = applied.clone();
        save_config(&state.config_path, &cfg)?;
        cfg.clone()
    };

    if let Ok(guard) = state.picker_menu_item.lock() {
        if let Some(item) = guard.as_ref() {
            let label = format!("打开表情包速发 ({})", format_display_shortcut(&applied));
            let _ = item.set_text(label);
        }
    }

    let _ = app.emit("config:update", &updated);
    Ok(updated)
}

#[tauri::command]
fn update_preferences(
    clipboard_mode: Option<String>,
    pet_resolution: Option<String>,
    initial_satiety: Option<u8>,
    game_character: Option<String>,
    game_difficulty: Option<String>,
    game_volume: Option<u8>,
    game_muted: Option<bool>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    let updated = {
        let mut cfg = state.config.lock().map_err(|_| "配置锁异常".to_string())?;
        if let Some(mode) = clipboard_mode {
            if mode == "white_bg" || mode == "transparent_png" {
                cfg.clipboard_mode = mode;
            }
        }
        if let Some(res) = pet_resolution {
            if res == "240" || res == "512" {
                cfg.pet_resolution = res;
            }
        }
        if let Some(sat) = initial_satiety {
            cfg.initial_satiety = sat.clamp(10, 50);
        }
        if let Some(ch) = game_character {
            if ch == "hina" || ch == "luna" {
                cfg.game_character = ch;
            }
        }
        if let Some(diff) = game_difficulty {
            if diff == "easy" || diff == "normal" || diff == "hard" {
                cfg.game_difficulty = diff;
            }
        }
        if let Some(vol) = game_volume {
            cfg.game_volume = vol.min(100);
        }
        if let Some(muted) = game_muted {
            cfg.game_muted = muted;
        }
        save_config(&state.config_path, &cfg)?;
        cfg.clone()
    };
    let _ = app.emit("config:update", &updated);
    Ok(updated)
}

#[tauri::command]
fn save_game_window_size(
    width: u32,
    height: u32,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    let (cw, ch) = clamp_game_window_size(width, height);
    let updated = {
        let mut cfg = state.config.lock().map_err(|_| "配置锁异常".to_string())?;
        if cfg.game_window_width != Some(cw) || cfg.game_window_height != Some(ch) {
            cfg.game_window_width = Some(cw);
            cfg.game_window_height = Some(ch);
            save_config(&state.config_path, &cfg)?;
        }
        cfg.clone()
    };
    let _ = app.emit("config:update", &updated);
    Ok(updated)
}

#[tauri::command]
async fn reset_game_window_size(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    let updated = {
        let mut cfg = state.config.lock().map_err(|_| "配置锁异常".to_string())?;
        cfg.game_window_width = Some(DEFAULT_GAME_WIN_W as u32);
        cfg.game_window_height = Some(DEFAULT_GAME_WIN_H as u32);
        save_config(&state.config_path, &cfg)?;
        cfg.clone()
    };
    if let Some(win) = app.get_webview_window("game") {
        let _ = win.unmaximize();
        let _ = win.set_size(LogicalSize::new(DEFAULT_GAME_WIN_W, DEFAULT_GAME_WIN_H));
        let _ = win.center();
    }
    let _ = app.emit("config:update", &updated);
    Ok(updated)
}

#[tauri::command]
fn start_or_reset_luna_cooldown(app: AppHandle) -> AppConfig {
    start_or_reset_luna_cooldown_internal(&app)
}

#[tauri::command]
fn clear_luna_cooldown(app: AppHandle, state: State<'_, AppState>) -> Result<AppConfig, String> {
    let updated = {
        let mut cfg = state.config.lock().map_err(|_| "配置锁异常".to_string())?;
        cfg.luna_cooldown_until_ms = None;
        save_config(&state.config_path, &cfg)?;
        cfg.clone()
    };
    let _ = app.emit("config:update", &updated);
    Ok(updated)
}

#[tauri::command]
fn save_game_high_score(
    score: u32,
    mode: Option<String>,
    survived_sec: Option<u32>,
    character: Option<String>,
    difficulty: Option<String>,
    max_combo: Option<u32>,
    accuracy_pct: Option<u8>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    let updated = {
        let mut cfg = state.config.lock().map_err(|_| "配置锁异常".to_string())?;
        let mut dirty = false;

        let mode_norm = match mode.as_deref().unwrap_or("casual") {
            "challenge" => "challenge",
            "endless" => "endless",
            _ => "casual",
        };
        let char_norm = match character.as_deref().unwrap_or(cfg.game_character.as_str()) {
            "luna" => "luna",
            _ => "hina",
        };
        let diff_norm = match difficulty.as_deref().unwrap_or(cfg.game_difficulty.as_str()) {
            "easy" => "easy",
            "hard" => "hard",
            _ => "normal",
        };

        let key = format!("{mode_norm}:{char_norm}:{diff_norm}");
        let entry = cfg
            .game_records
            .entry(key)
            .or_insert_with(GameRecordEntry::default);
        if score > entry.high_score {
            entry.high_score = score;
            dirty = true;
        }
        if let Some(sec) = survived_sec {
            if sec > entry.best_sec {
                entry.best_sec = sec;
                dirty = true;
            }
        }
        if let Some(combo) = max_combo {
            if combo > entry.best_combo {
                entry.best_combo = combo;
                dirty = true;
            }
        }
        if let Some(acc) = accuracy_pct {
            let clamped = acc.min(100);
            if clamped > entry.best_accuracy {
                entry.best_accuracy = clamped;
                dirty = true;
            }
        }

        match mode_norm {
            "challenge" => {
                if score > cfg.challenge_high_score {
                    cfg.challenge_high_score = score;
                    dirty = true;
                }
            }
            "endless" => {
                if score > cfg.endless_high_score {
                    cfg.endless_high_score = score;
                    dirty = true;
                }
                if let Some(sec) = survived_sec {
                    if sec > cfg.endless_best_sec {
                        cfg.endless_best_sec = sec;
                        dirty = true;
                    }
                }
            }
            _ => {
                if score > cfg.game_high_score {
                    cfg.game_high_score = score;
                    dirty = true;
                }
            }
        }
        if dirty {
            save_config(&state.config_path, &cfg)?;
        }
        cfg.clone()
    };
    let _ = app.emit("config:update", &updated);
    Ok(updated)
}

#[tauri::command]
fn get_stickers_catalog(state: State<'_, AppState>) -> StickerCatalog {
    load_sticker_catalog(&state.stickers_dir)
}

#[tauri::command]
fn copy_sticker_to_clipboard(
    id: String,
    mode: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let clipboard_mode = match mode {
        Some(m) if m == "white_bg" || m == "transparent_png" => m,
        _ => state
            .config
            .lock()
            .map(|g| g.clipboard_mode.clone())
            .unwrap_or_else(|_| "white_bg".to_string()),
    };

    let png_path = resolve_sticker_png(&state.stickers_dir, &id, "240").ok_or_else(|| {
        format!(
            "未找到贴图 {id}.png（请确认贴图已解压至 {}）",
            state.stickers_dir.display()
        )
    })?;

    let white_bg = clipboard_mode != "transparent_png";
    clipboard_win::copy_png_file_to_clipboard(&png_path, white_bg)?;
    Ok(if white_bg {
        format!("已复制 {id}（白底兼容模式，微信/QQ 可直接 Ctrl+V）")
    } else {
        format!("已复制 {id}（透明 PNG 模式）")
    })
}

#[tauri::command]
fn get_bridge_snapshot(state: State<'_, AppState>) -> BridgeSnapshot {
    state.bridge.snapshot()
}

#[tauri::command]
fn dismiss_l_inbox_alert(app: AppHandle, state: State<'_, AppState>) -> BridgeSnapshot {
    state.bridge.dismiss_l_inbox_alert(&app)
}

#[tauri::command]
async fn set_pet_visible(visible: bool, app: AppHandle) {
    set_pet_visibility_internal(&app, visible);
}

#[tauri::command]
async fn open_picker(app: AppHandle) {
    open_or_focus_picker(&app);
}

#[tauri::command]
async fn close_picker(app: AppHandle) {
    if let Some(win) = app.get_webview_window("picker") {
        let _ = win.close();
    }
}

#[tauri::command]
async fn open_game(app: AppHandle) {
    open_or_focus_game(&app);
}

#[tauri::command]
async fn close_game(app: AppHandle) {
    if let Some(win) = app.get_webview_window("game") {
        let _ = win.close();
    }
}

#[tauri::command]
async fn open_settings(app: AppHandle) {
    open_or_focus_settings(&app);
}

#[tauri::command]
async fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_picker_window(app);
                    }
                })
                .build(),
        )
        .register_uri_scheme_protocol("sticker", |ctx, request| {
            let stickers_dir = ctx
                .app_handle()
                .try_state::<AppState>()
                .map(|s| s.stickers_dir.clone())
                .unwrap_or_else(|| resolve_stickers_dir(ctx.app_handle()));
            serve_sticker_uri(&stickers_dir, request.uri().path())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_config,
            save_pet_position,
            reset_pet_position,
            update_shortcut,
            update_preferences,
            save_game_window_size,
            reset_game_window_size,
            start_or_reset_luna_cooldown,
            clear_luna_cooldown,
            save_game_high_score,
            get_stickers_catalog,
            copy_sticker_to_clipboard,
            get_bridge_snapshot,
            dismiss_l_inbox_alert,
            set_pet_visible,
            open_picker,
            close_picker,
            open_game,
            close_game,
            open_settings,
            quit_app,
        ])
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    set_pet_visibility_internal(window.app_handle(), false);
                }
            } else if window.label() == "game" {
                if let WindowEvent::CloseRequested { .. } = event {
                    persist_game_window_size_from_window(window.app_handle(), window);
                }
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let cfg_path = config_file_path(&handle);
            let cfg = load_config(&cfg_path);
            let stickers_dir = resolve_stickers_dir(&handle);
            let bridge_dir = resolve_bridge_dir();
            let bridge_state = Arc::new(BridgeWatcherState::new(bridge_dir.as_deref()));

            let picker_item = setup_tray(&handle, &cfg.shortcut).ok();

            if let Err(err) = apply_global_shortcut(&handle, &cfg.shortcut) {
                eprintln!("[Shortcut] 注册默认快捷键失败: {err}");
            }

            apply_saved_pet_position(&handle, &cfg);
            if !cfg.pet_visible {
                if let Some(win) = handle.get_webview_window("main") {
                    let _ = win.hide();
                }
            }

            spawn_readonly_watcher(handle.clone(), bridge_dir, Arc::clone(&bridge_state));

            app.manage(AppState {
                config: Mutex::new(cfg),
                config_path: cfg_path,
                stickers_dir,
                bridge: bridge_state,
                picker_menu_item: Mutex::new(picker_item),
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Hina & Luna Desktop Companion");
}
