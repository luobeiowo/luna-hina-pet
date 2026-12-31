import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Search, Settings, Sparkles, X } from 'lucide-react';

import { StickerImage } from '../components/StickerImage';
import {
  STICKER_GROUP_TABS,
  filterStickers,
  formatShortcutLabel,
} from '../lib/stickerSearch';
import {
  closePickerWindow,
  copyStickerToClipboard,
  getAppConfig,
  getStickersCatalog,
  openSettingsWindow,
  startNativeWindowDrag,
  subscribeConfigUpdates,
  updatePreferences,
} from '../lib/tauriBridge';
import type {
  AppConfig,
  ClipboardMode,
  StickerCatalog,
  StickerGroup,
} from '../types/companion';

export function PickerWindow() {
  const [catalog, setCatalog] = useState<StickerCatalog | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [query, setQuery] = useState('');
  const [selectedTab, setSelectedTab] = useState<StickerGroup | 'user_interact'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    let unlistenConfig: (() => void) | null = null;

    void (async () => {
      const [cat, cfg] = await Promise.all([getStickersCatalog(), getAppConfig()]);
      if (!active) return;
      setCatalog(cat);
      setConfig(cfg);
      unlistenConfig = await subscribeConfigUpdates((next) => setConfig(next));
    })();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void closePickerWindow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.setTimeout(() => searchInputRef.current?.focus(), 60);

    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
      unlistenConfig?.();
    };
  }, []);

  const filtered = useMemo(() => {
    return filterStickers(catalog?.stickers ?? [], query, selectedTab);
  }, [catalog?.stickers, query, selectedTab]);

  const clipboardMode: ClipboardMode = config?.clipboardMode ?? 'white_bg';

  const handleToggleMode = async () => {
    const nextMode: ClipboardMode =
      clipboardMode === 'white_bg' ? 'transparent_png' : 'white_bg';
    const updated = await updatePreferences({ clipboardMode: nextMode });
    setConfig(updated);
    setStatusToast({
      kind: 'ok',
      text:
        nextMode === 'white_bg'
          ? '已切至「白底兼容」：微信/QQ 直接 Ctrl+V 不黑底'
          : '已切至「透明 PNG」：保留透明通道',
    });
  };

  const handleSelectSticker = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      const msg = await copyStickerToClipboard(id, clipboardMode);
      setCopiedId(id);
      setStatusToast({ kind: 'ok', text: msg });
      window.setTimeout(() => {
        void closePickerWindow();
      }, 240);
    } catch (err) {
      setStatusToast({ kind: 'err', text: String(err) });
      setBusyId(null);
    }
  };

  return (
    <div className="picker-shell">
      {/* Draggable Floating Header */}
      <header
        className="picker-header"
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button, input')) return;
          void startNativeWindowDrag();
        }}
      >
        <div className="picker-title-group">
          <Sparkles size={16} className="accent-pink" />
          <span className="picker-title">表情包速发</span>
          <span className="picker-shortcut-badge">
            {formatShortcutLabel(config?.shortcut ?? 'CommandOrControl+Shift+E')}
          </span>
        </div>

        <div className="picker-header-actions">
          <button
            type="button"
            className={`mode-pill ${clipboardMode === 'white_bg' ? 'mode-white' : 'mode-alpha'}`}
            onClick={() => void handleToggleMode()}
            title="切换写入 Windows 剪贴板的背景模式"
          >
            <Copy size={12} />
            <span>{clipboardMode === 'white_bg' ? '白底兼容 (微信推荐)' : '透明 PNG'}</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            title="快捷键与偏好设置"
            onClick={() => void openSettingsWindow()}
          >
            <Settings size={15} />
          </button>

          <button
            type="button"
            className="icon-btn"
            title="关闭 (Esc) 并释放缩略图内存"
            onClick={() => void closePickerWindow()}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {/* Search Bar */}
      <div className="picker-search-wrap">
        <Search size={15} className="picker-search-icon" />
        <input
          ref={searchInputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜中文 / 拼音 / 英文关键词（如：贴贴、cpu、edu、ciallo、好耶）…"
          className="picker-search-input"
        />
        {query && (
          <button
            type="button"
            className="picker-clear-btn"
            onClick={() => {
              setQuery('');
              searchInputRef.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {/* Group Filter Tabs */}
      <div className="picker-tabs" role="tablist">
        {STICKER_GROUP_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selectedTab === tab.id}
            className={`picker-tab ${selectedTab === tab.id ? 'active' : ''}`}
            onClick={() => setSelectedTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
        <span className="picker-count">{filtered.length} 张</span>
      </div>

      {/* Graceful Missing Asset Banner */}
      {catalog?.warning && (
        <div className="picker-warning">
          <AlertTriangle size={14} />
          <span>{catalog.warning}</span>
        </div>
      )}

      {/* Sticker Grid */}
      <main className="picker-grid">
        {filtered.length === 0 ? (
          <div className="picker-empty">
            <p>没有匹配的表情包喵~ 换个关键词或切换分组试试？</p>
          </div>
        ) : (
          filtered.map((item) => {
            const isCopied = copiedId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`sticker-card ${isCopied ? 'copied' : ''}`}
                disabled={busyId !== null}
                onClick={() => void handleSelectSticker(item.id)}
                title={`${item.id} · ${item.label}（点击即复制到剪贴板）`}
              >
                <div className="sticker-thumb-box">
                  <StickerImage
                    id={item.id}
                    alt={item.label}
                    size="240"
                    className="sticker-thumb"
                  />
                  {isCopied && (
                    <div className="sticker-copied-overlay">
                      <Check size={24} />
                    </div>
                  )}
                </div>
                <span className="sticker-card-label">{item.label}</span>
              </button>
            );
          })
        )}
      </main>

      {/* Footer Status Toast */}
      <footer className="picker-footer">
        {statusToast ? (
          <span className={statusToast.kind === 'err' ? 'toast-err' : 'toast-ok'}>
            {statusToast.text}
          </span>
        ) : (
          <span className="footer-hint">
            点击任意表情即刻写入剪贴板并自动关闭浮窗释放内存 · 按 Esc 退出
          </span>
        )}
      </footer>
    </div>
  );
}
