use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

pub fn normalize_shortcut(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("快捷键不能为空".to_string());
    }
    let normalized = trimmed
        .replace("Ctrl+", "CommandOrControl+")
        .replace("ctrl+", "CommandOrControl+");
    let _: Shortcut = normalized
        .parse()
        .map_err(|e| format!("快捷键格式无效（{trimmed}）: {e}"))?;
    Ok(normalized)
}

pub fn format_display_shortcut(shortcut: &str) -> String {
    shortcut.replace("CommandOrControl", "Ctrl")
}

pub fn apply_global_shortcut(app: &AppHandle, shortcut_str: &str) -> Result<String, String> {
    let normalized = normalize_shortcut(shortcut_str)?;
    let parsed: Shortcut = normalized
        .parse()
        .map_err(|e| format!("解析快捷键失败: {e}"))?;

    let manager = app.global_shortcut();
    manager
        .unregister_all()
        .map_err(|e| format!("注销旧快捷键失败: {e}"))?;
    manager
        .register(parsed)
        .map_err(|e| format!("注册全局快捷键失败（可能已被其他软件占用）: {e}"))?;

    Ok(normalized)
}
