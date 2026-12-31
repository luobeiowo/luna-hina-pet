import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  AlertTriangle,
  Check,
  FolderSearch,
  Keyboard,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

import { formatShortcutLabel, getShortcutWarning } from '../lib/stickerSearch';
import {
  getAppConfig,
  getBridgeSnapshot,
  isTauriRuntime,
  resetPetPosition,
  subscribeBridgeUpdates,
  subscribeConfigUpdates,
  updatePreferences,
  updateShortcut,
} from '../lib/tauriBridge';
import type {
  AppConfig,
  BridgeSnapshot,
  ClipboardMode,
  PetResolution,
} from '../types/companion';

const PRESET_SHORTCUTS = [
  { label: 'Ctrl+Shift+E (默认)', value: 'CommandOrControl+Shift+E' },
  { label: 'Ctrl+Alt+E', value: 'CommandOrControl+Alt+E' },
  { label: 'Ctrl+Shift+K', value: 'CommandOrControl+Shift+K' },
];

function keyEventToTauriShortcut(e: KeyboardEvent): string | null {
  const ignoredKeys = new Set(['Control', 'Shift', 'Alt', 'Meta', 'Dead', 'Process']);
  if (ignoredKeys.has(e.key)) return null;

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('CommandOrControl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (parts.length === 0) return null;

  let keyName = e.key;
  if (keyName.length === 1) {
    keyName = keyName.toUpperCase();
  } else if (keyName === ' ') {
    keyName = 'Space';
  }
  parts.push(keyName);
  return parts.join('+');
}

export function SettingsWindow() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [bridge, setBridge] = useState<BridgeSnapshot | null>(null);
  const [draftShortcut, setDraftShortcut] = useState('CommandOrControl+Shift+E');
  const [recording, setRecording] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    const unlisteners: Array<() => void> = [];

    void (async () => {
      const [cfg, snap] = await Promise.all([getAppConfig(), getBridgeSnapshot()]);
      if (!active) return;
      setConfig(cfg);
      setDraftShortcut(cfg.shortcut);
      setBridge(snap);
      unlisteners.push(
        await subscribeConfigUpdates((next) => {
          setConfig(next);
          setDraftShortcut(next.shortcut);
        }),
      );
      unlisteners.push(await subscribeBridgeUpdates((next) => setBridge(next)));
    })();

    return () => {
      active = false;
      for (const fn of unlisteners) fn();
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const handleKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecording(false);
        return;
      }
      const combo = keyEventToTauriShortcut(e);
      if (combo) {
        setDraftShortcut(combo);
        setRecording(false);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [recording]);

  useEffect(() => {
    if (recording) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isTauriRuntime()) {
        e.preventDefault();
        void getCurrentWindow().close();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [recording]);

  const warning = getShortcutWarning(draftShortcut);

  const handleSaveShortcut = async () => {
    try {
      const updated = await updateShortcut(draftShortcut);
      setConfig(updated);
      setFeedback({
        kind: 'ok',
        text: `已生效并保存快捷键：${formatShortcutLabel(updated.shortcut)}`,
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: String(err) });
    }
  };

  const handleClipboardMode = async (mode: ClipboardMode) => {
    const updated = await updatePreferences({ clipboardMode: mode });
    setConfig(updated);
    setFeedback({ kind: 'ok', text: '剪贴板模式已更新并持久化' });
  };

  const handleResolution = async (res: PetResolution) => {
    const updated = await updatePreferences({ petResolution: res });
    setConfig(updated);
    setFeedback({ kind: 'ok', text: `桌宠贴图精度已切换为 ${res}px` });
  };

  const handleResetPosition = async () => {
    const updated = await resetPetPosition();
    setConfig(updated);
    setFeedback({ kind: 'ok', text: '桌宠位置已重置到右下角' });
  };

  return (
    <div className="panel-page">
      <header className="panel-header">
        <div className="panel-title-row">
          <Sparkles size={18} className="accent-pink" />
          <h1>Hina &amp; Luna 伴侣设置</h1>
        </div>
        <p className="panel-subtitle">轻量化 Tauri 2 三合一桌面伴侣 · 本地 JSON 持久化</p>
      </header>

      <section className="settings-card">
        <div className="settings-card-title">
          <Keyboard size={16} />
          <span>表情包速发全局快捷键</span>
        </div>

        <div className="shortcut-row">
          <button
            type="button"
            className={`shortcut-recorder ${recording ? 'recording' : ''}`}
            onClick={() => setRecording((prev) => !prev)}
          >
            {recording
              ? '请按下组合键（如 Ctrl+Shift+E，Esc 取消）…'
              : formatShortcutLabel(draftShortcut)}
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={() => void handleSaveShortcut()}
          >
            <Check size={14} />
            <span>应用</span>
          </button>
        </div>

        <div className="preset-row">
          {PRESET_SHORTCUTS.map((p) => (
            <button
              key={p.value}
              type="button"
              className={`preset-chip ${draftShortcut === p.value ? 'active' : ''}`}
              onClick={() => setDraftShortcut(p.value)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {warning && (
          <div className="inline-warning">
            <AlertTriangle size={14} />
            <span>{warning}</span>
          </div>
        )}
      </section>

      <section className="settings-card">
        <div className="settings-card-title">
          <span>微信 / QQ 剪贴板写入模式</span>
        </div>
        <div className="segmented-row">
          <button
            type="button"
            className={`segment-btn ${(config?.clipboardMode ?? 'white_bg') === 'white_bg' ? 'active' : ''}`}
            onClick={() => void handleClipboardMode('white_bg')}
          >
            <strong>白底兼容（默认）</strong>
            <small>合成白底 CF_DIB + PNG，微信 PC 版直贴不黑底</small>
          </button>
          <button
            type="button"
            className={`segment-btn ${config?.clipboardMode === 'transparent_png' ? 'active' : ''}`}
            onClick={() => void handleClipboardMode('transparent_png')}
          >
            <strong>透明 PNG</strong>
            <small>写入透明 PNG + CF_DIBV5，保留透明通道</small>
          </button>
        </div>
      </section>

      <section className="settings-card">
        <div className="settings-card-title">
          <span>桌宠显存与位置</span>
        </div>
        <div className="pref-inline-row">
          <div className="segmented-mini">
            <button
              type="button"
              className={(config?.petResolution ?? '240') === '240' ? 'active' : ''}
              onClick={() => void handleResolution('240')}
            >
              240px（省内存推荐）
            </button>
            <button
              type="button"
              className={config?.petResolution === '512' ? 'active' : ''}
              onClick={() => void handleResolution('512')}
            >
              512px（高分屏）
            </button>
          </div>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void handleResetPosition()}
          >
            <RotateCcw size={13} />
            <span>重置到右下角</span>
          </button>
        </div>
      </section>

      <section className="settings-card readonly-card">
        <div className="settings-card-title">
          <FolderSearch size={16} />
          <span>三端桥接只读监听</span>
          <span className="readonly-badge">
            <ShieldCheck size={12} /> 严格只读
          </span>
        </div>
        <div className="bridge-meta">
          <div>
            <span>目录：</span>
            <code>
              {bridge?.bridgeDir
                ? bridge.bridgeDir
                : '未配置（可选，设置环境变量 HINA_LUNA_BRIDGE_DIR 启用）'}
            </code>
          </div>
          <div>
            <span>当前状态：</span>
            <strong>{bridge?.stateStatus ?? '未检测到 state.json'}</strong>
            {bridge?.lInboxUnread ? ' · 📬 l-inbox.md 有未读新信' : ''}
          </div>
          <p className="bridge-note">
            Rust 后台每 3 秒仅检查 state.json 与 l-inbox.md 的 mtime，无变更不读盘、绝不写入该目录。
          </p>
        </div>
      </section>

      {feedback && (
        <div className={`settings-toast ${feedback.kind === 'err' ? 'err' : 'ok'}`}>
          {feedback.text}
        </div>
      )}
    </div>
  );
}
