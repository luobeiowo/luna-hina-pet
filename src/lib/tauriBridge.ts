import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

import type {
  AppConfig,
  BridgeSnapshot,
  ClipboardMode,
  GameCharacter,
  GameDifficulty,
  GameMode,
  GameRecordEntry,
  PetResolution,
  StickerCatalog,
  StickerItem,
} from '../types/companion';

const STORAGE_KEY_CONFIG = 'hina_luna_preview_config_v1';
const DEFAULT_BRIDGE_DIR = '';
const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  );
}

export function getStickerImageUrl(id: string, size: PetResolution = '240'): string {
  if (isTauriRuntime()) {
    const isWindows = navigator.userAgent.toLowerCase().includes('windows');
    return isWindows
      ? `http://sticker.localhost/${size}/${encodeURIComponent(id)}.png`
      : `sticker://localhost/${size}/${encodeURIComponent(id)}.png`;
  }
  return `/stickers/${size}/${encodeURIComponent(id)}.png`;
}

function defaultConfig(): AppConfig {
  return {
    shortcut: 'CommandOrControl+Shift+E',
    petX: null,
    petY: null,
    petVisible: true,
    petResolution: '240',
    clipboardMode: 'white_bg',
    lunaCooldownUntilMs: null,
    gameHighScore: 0,
    challengeHighScore: 0,
    endlessHighScore: 0,
    endlessBestSec: 0,
    gameRecords: {},
    initialSatiety: 30,
    gameCharacter: 'hina',
    gameDifficulty: 'normal',
    gameVolume: 70,
    gameMuted: false,
    gameWindowWidth: null,
    gameWindowHeight: null,
  };
}

function readPreviewConfig(): AppConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
    if (!raw) return defaultConfig();
    return { ...defaultConfig(), ...(JSON.parse(raw) as Partial<AppConfig>) };
  } catch {
    return defaultConfig();
  }
}

function writePreviewConfig(cfg: AppConfig): AppConfig {
  try {
    localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(cfg));
  } catch {
    // ignore storage quota error in private mode
  }
  window.dispatchEvent(new CustomEvent<AppConfig>('preview:config', { detail: cfg }));
  return cfg;
}

let previewBridgeState: BridgeSnapshot = {
  bridgeDir: DEFAULT_BRIDGE_DIR,
  available: true,
  stateStatus: 'pending',
  taskId: 'PREVIEW-SIMULATION',
  requestedBy: 'hina',
  stateUpdatedAt: new Date().toISOString(),
  justFinishedAtMs: null,
  lInboxUnread: false,
  lInboxUpdatedAtMs: null,
  lastCheckedAtMs: Date.now(),
};

export function emitPreviewBridgePatch(patch: Partial<BridgeSnapshot>): BridgeSnapshot {
  previewBridgeState = {
    ...previewBridgeState,
    ...patch,
    lastCheckedAtMs: Date.now(),
  };
  window.dispatchEvent(
    new CustomEvent<BridgeSnapshot>('preview:bridge', { detail: previewBridgeState }),
  );
  return previewBridgeState;
}

export async function getAppConfig(): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>('get_app_config');
  }
  return readPreviewConfig();
}

export async function savePetPosition(x: number, y: number): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('save_pet_position', { x: Math.round(x), y: Math.round(y) });
    return;
  }
  const cfg = readPreviewConfig();
  writePreviewConfig({ ...cfg, petX: Math.round(x), petY: Math.round(y) });
}

export async function resetPetPosition(): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>('reset_pet_position');
  }
  const cfg = readPreviewConfig();
  return writePreviewConfig({ ...cfg, petX: null, petY: null });
}

export async function updateShortcut(shortcutStr: string): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>('update_shortcut', { shortcutStr });
  }
  const trimmed = shortcutStr.trim();
  if (!trimmed) throw new Error('快捷键不能为空');
  const cfg = readPreviewConfig();
  return writePreviewConfig({ ...cfg, shortcut: trimmed });
}

export async function updatePreferences(opts: {
  clipboardMode?: ClipboardMode;
  petResolution?: PetResolution;
  initialSatiety?: number;
  gameCharacter?: GameCharacter;
  gameDifficulty?: GameDifficulty;
  gameVolume?: number;
  gameMuted?: boolean;
}): Promise<AppConfig> {
  const clampedSat =
    opts.initialSatiety !== undefined
      ? Math.max(10, Math.min(50, Math.round(opts.initialSatiety)))
      : undefined;
  const clampedVol =
    opts.gameVolume !== undefined
      ? Math.max(0, Math.min(100, Math.round(opts.gameVolume)))
      : undefined;

  if (isTauriRuntime()) {
    return invoke<AppConfig>('update_preferences', {
      clipboardMode: opts.clipboardMode ?? null,
      petResolution: opts.petResolution ?? null,
      initialSatiety: clampedSat ?? null,
      gameCharacter: opts.gameCharacter ?? null,
      gameDifficulty: opts.gameDifficulty ?? null,
      gameVolume: clampedVol ?? null,
      gameMuted: opts.gameMuted ?? null,
    });
  }
  const cfg = readPreviewConfig();
  return writePreviewConfig({
    ...cfg,
    clipboardMode: opts.clipboardMode ?? cfg.clipboardMode,
    petResolution: opts.petResolution ?? cfg.petResolution,
    initialSatiety: clampedSat ?? cfg.initialSatiety,
    gameCharacter: opts.gameCharacter ?? cfg.gameCharacter,
    gameDifficulty: opts.gameDifficulty ?? cfg.gameDifficulty,
    gameVolume: clampedVol ?? cfg.gameVolume,
    gameMuted: opts.gameMuted ?? cfg.gameMuted,
  });
}

export async function saveGameWindowSize(width: number, height: number): Promise<AppConfig> {
  const safeW = Math.max(480, Math.min(2560, Math.round(width)));
  const safeH = Math.max(580, Math.min(1600, Math.round(height)));
  if (isTauriRuntime()) {
    return invoke<AppConfig>('save_game_window_size', { width: safeW, height: safeH });
  }
  const cfg = readPreviewConfig();
  return writePreviewConfig({
    ...cfg,
    gameWindowWidth: safeW,
    gameWindowHeight: safeH,
  });
}

export async function resetGameWindowSize(): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>('reset_game_window_size');
  }
  const cfg = readPreviewConfig();
  return writePreviewConfig({
    ...cfg,
    gameWindowWidth: 640,
    gameWindowHeight: 740,
  });
}

export async function startOrResetLunaCooldown(customDurationMs?: number): Promise<AppConfig> {
  if (isTauriRuntime() && !customDurationMs) {
    return invoke<AppConfig>('start_or_reset_luna_cooldown');
  }
  const cfg = readPreviewConfig();
  return writePreviewConfig({
    ...cfg,
    lunaCooldownUntilMs: Date.now() + (customDurationMs ?? THREE_HOURS_MS),
  });
}

export async function clearLunaCooldown(): Promise<AppConfig> {
  if (isTauriRuntime()) {
    return invoke<AppConfig>('clear_luna_cooldown');
  }
  const cfg = readPreviewConfig();
  return writePreviewConfig({ ...cfg, lunaCooldownUntilMs: null });
}

export async function saveGameHighScore(
  score: number,
  mode: GameMode = 'casual',
  opts?: {
    survivedSec?: number;
    character?: GameCharacter;
    difficulty?: GameDifficulty;
    maxCombo?: number;
    accuracyPct?: number;
  },
): Promise<AppConfig> {
  const safeScore = Math.max(0, Math.floor(score));
  const safeSec =
    opts?.survivedSec !== undefined ? Math.max(0, Math.floor(opts.survivedSec)) : undefined;
  const safeCombo =
    opts?.maxCombo !== undefined ? Math.max(0, Math.floor(opts.maxCombo)) : undefined;
  const safeAcc =
    opts?.accuracyPct !== undefined
      ? Math.max(0, Math.min(100, Math.round(opts.accuracyPct)))
      : undefined;

  if (isTauriRuntime()) {
    return invoke<AppConfig>('save_game_high_score', {
      score: safeScore,
      mode,
      survivedSec: safeSec ?? null,
      character: opts?.character ?? null,
      difficulty: opts?.difficulty ?? null,
      maxCombo: safeCombo ?? null,
      accuracyPct: safeAcc ?? null,
    });
  }

  const cfg = readPreviewConfig();
  const charNorm: GameCharacter = opts?.character ?? cfg.gameCharacter ?? 'hina';
  const diffNorm: GameDifficulty = opts?.difficulty ?? cfg.gameDifficulty ?? 'normal';
  const key = `${mode}:${charNorm}:${diffNorm}`;
  const prevEntry: GameRecordEntry = cfg.gameRecords?.[key] ?? {
    highScore: 0,
    bestSec: 0,
    bestCombo: 0,
    bestAccuracy: 0,
  };
  const nextRecords: Record<string, GameRecordEntry> = {
    ...(cfg.gameRecords ?? {}),
    [key]: {
      highScore: Math.max(prevEntry.highScore, safeScore),
      bestSec: Math.max(prevEntry.bestSec, safeSec ?? 0),
      bestCombo: Math.max(prevEntry.bestCombo, safeCombo ?? 0),
      bestAccuracy: Math.max(prevEntry.bestAccuracy, safeAcc ?? 0),
    },
  };

  return writePreviewConfig({
    ...cfg,
    gameRecords: nextRecords,
    gameHighScore:
      mode === 'casual' ? Math.max(cfg.gameHighScore ?? 0, safeScore) : cfg.gameHighScore ?? 0,
    challengeHighScore:
      mode === 'challenge'
        ? Math.max(cfg.challengeHighScore ?? 0, safeScore)
        : cfg.challengeHighScore ?? 0,
    endlessHighScore:
      mode === 'endless'
        ? Math.max(cfg.endlessHighScore ?? 0, safeScore)
        : cfg.endlessHighScore ?? 0,
    endlessBestSec:
      mode === 'endless'
        ? Math.max(cfg.endlessBestSec ?? 0, safeSec ?? 0)
        : cfg.endlessBestSec ?? 0,
  });
}

export async function getStickersCatalog(): Promise<StickerCatalog> {
  if (isTauriRuntime()) {
    return invoke<StickerCatalog>('get_stickers_catalog');
  }
  try {
    const res = await fetch('/stickers/stickers.json');
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const stickers = (await res.json()) as StickerItem[];
    return {
      stickers,
      assetsDir: 'assets/stickers (Vite 预览代理)',
      available240: stickers.length,
      available512: stickers.length,
      missingIds: [],
      warning: null,
    };
  } catch (err) {
    return {
      stickers: [],
      assetsDir: 'assets/stickers',
      available240: 0,
      available512: 0,
      missingIds: [],
      warning: `无法加载 stickers.json：${String(err)}`,
    };
  }
}

export async function copyStickerToClipboard(
  id: string,
  mode: ClipboardMode,
): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('copy_sticker_to_clipboard', { id, mode });
  }

  // Browser preview fallback using Canvas + navigator.clipboard.write
  const url = getStickerImageUrl(id, '240');
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`贴图 ${id}.png 缺失或加载失败`));
    img.src = url;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 240;
  canvas.height = img.naturalHeight || 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 初始化失败');
  if (mode === 'white_bg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG 编码失败');

  if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return mode === 'white_bg'
      ? `已复制 ${id}（白底兼容模式 · 浏览器剪贴板）`
      : `已复制 ${id}（透明 PNG 模式 · 浏览器剪贴板）`;
  }
  return `浏览器未授权剪贴板写入，已模拟选中 ${id}（桌面版将走 Win32 CF_DIB + PNG）`;
}

export async function getBridgeSnapshot(): Promise<BridgeSnapshot> {
  if (isTauriRuntime()) {
    return invoke<BridgeSnapshot>('get_bridge_snapshot');
  }
  return previewBridgeState;
}

export async function dismissLInboxAlert(): Promise<BridgeSnapshot> {
  if (isTauriRuntime()) {
    return invoke<BridgeSnapshot>('dismiss_l_inbox_alert');
  }
  return emitPreviewBridgePatch({ lInboxUnread: false });
}

export async function setPetVisible(visible: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('set_pet_visible', { visible });
  }
}

export async function openPickerWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('open_picker');
  } else {
    window.dispatchEvent(new CustomEvent('preview:navigate', { detail: 'picker' }));
  }
}

export async function closePickerWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('close_picker');
  } else {
    window.dispatchEvent(new CustomEvent('preview:navigate', { detail: 'pet' }));
  }
}

export async function openGameWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('open_game');
  } else {
    window.dispatchEvent(new CustomEvent('preview:navigate', { detail: 'game' }));
  }
}

export async function closeGameWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('close_game');
  } else {
    window.dispatchEvent(new CustomEvent('preview:navigate', { detail: 'pet' }));
  }
}

export async function openSettingsWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('open_settings');
  } else {
    window.dispatchEvent(new CustomEvent('preview:navigate', { detail: 'settings' }));
  }
}

export async function quitApp(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('quit_app');
  }
}

export async function startNativeWindowDrag(): Promise<void> {
  if (isTauriRuntime()) {
    await getCurrentWindow().startDragging();
  }
}

export async function readCurrentWindowPosition(): Promise<{ x: number; y: number } | null> {
  if (!isTauriRuntime()) return null;
  try {
    const pos = await getCurrentWindow().outerPosition();
    return { x: pos.x, y: pos.y };
  } catch {
    return null;
  }
}

export async function subscribeBridgeUpdates(
  cb: (snapshot: BridgeSnapshot) => void,
): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    return listen<BridgeSnapshot>('bridge:update', (event) => cb(event.payload));
  }
  const handler = (ev: Event) => cb((ev as CustomEvent<BridgeSnapshot>).detail);
  window.addEventListener('preview:bridge', handler);
  return () => window.removeEventListener('preview:bridge', handler);
}

export async function subscribeConfigUpdates(
  cb: (config: AppConfig) => void,
): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    return listen<AppConfig>('config:update', (event) => cb(event.payload));
  }
  const handler = (ev: Event) => cb((ev as CustomEvent<AppConfig>).detail);
  window.addEventListener('preview:config', handler);
  return () => window.removeEventListener('preview:config', handler);
}

export async function subscribePetVisibility(
  cb: (visible: boolean) => void,
): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    return listen<boolean>('pet:visibility', (event) => cb(event.payload));
  }
  return () => {};
}
