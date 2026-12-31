import { useState } from 'react';
import { Gamepad2, Mail, Play, Settings, Smile, Sparkles, Timer } from 'lucide-react';

import {
  clearLunaCooldown,
  emitPreviewBridgePatch,
  startOrResetLunaCooldown,
} from '../lib/tauriBridge';
import type { ViewMode } from '../types/companion';

interface PreviewDockProps {
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
}

/**
 * Rendered ONLY in browser preview mode (never inside Tauri desktop runtime).
 * Lets the user interactively test all 4 views + bridge state transitions right now.
 */
export function PreviewDock({ activeView, onSelectView }: PreviewDockProps) {
  const [simState, setSimState] = useState('待机 (idle)');

  return (
    <div className="preview-dock">
      <div className="preview-dock-row">
        <span className="preview-brand">
          <Sparkles size={14} /> Hina &amp; Luna 浏览器预览壳
        </span>
        <div className="preview-tabs">
          <button
            type="button"
            className={activeView === 'pet' ? 'active' : ''}
            onClick={() => onSelectView('pet')}
          >
            桌宠 (模块A)
          </button>
          <button
            type="button"
            className={activeView === 'picker' ? 'active' : ''}
            onClick={() => onSelectView('picker')}
          >
            <Smile size={13} /> 表情速发 (模块B)
          </button>
          <button
            type="button"
            className={activeView === 'game' ? 'active' : ''}
            onClick={() => onSelectView('game')}
          >
            <Gamepad2 size={13} /> 投喂小游戏 (模块C)
          </button>
          <button
            type="button"
            className={activeView === 'settings' ? 'active' : ''}
            onClick={() => onSelectView('settings')}
          >
            <Settings size={13} /> 快捷键设置
          </button>
        </div>
      </div>

      {activeView === 'pet' && (
        <div className="preview-dock-row sim-row">
          <span className="sim-label">桥接/冷却状态模拟（当前：{simState}）：</span>
          <button
            type="button"
            onClick={() => {
              setSimState('待机 idle');
              void clearLunaCooldown();
              emitPreviewBridgePatch({
                stateStatus: 'pending',
                lInboxUnread: false,
                justFinishedAtMs: null,
              });
            }}
          >
            待机
          </button>
          <button
            type="button"
            onClick={() => {
              setSimState('l-inbox.md 新来信');
              emitPreviewBridgePatch({ lInboxUnread: true, lInboxUpdatedAtMs: Date.now() });
            }}
          >
            <Mail size={12} /> 露娜来信
          </button>
          <button
            type="button"
            onClick={() => {
              setSimState('state.json running');
              emitPreviewBridgePatch({
                stateStatus: 'running',
                lInboxUnread: false,
                justFinishedAtMs: null,
              });
            }}
          >
            <Play size={12} /> CPU烧了 (running)
          </button>
          <button
            type="button"
            onClick={() => {
              setSimState('state.json done');
              emitPreviewBridgePatch({
                stateStatus: 'done',
                lInboxUnread: false,
                justFinishedAtMs: Date.now(),
              });
            }}
          >
            本喵厉害吧 (done)
          </button>
          <button
            type="button"
            onClick={() => {
              setSimState('露娜 3h 冷却中');
              emitPreviewBridgePatch({
                stateStatus: 'pending',
                lInboxUnread: false,
                justFinishedAtMs: null,
              });
              void startOrResetLunaCooldown();
            }}
          >
            <Timer size={12} /> 3h 冷却
          </button>
          <button
            type="button"
            onClick={() => {
              setSimState('露娜 3s 速测满血复活');
              emitPreviewBridgePatch({
                stateStatus: 'pending',
                lInboxUnread: false,
                justFinishedAtMs: null,
              });
              void startOrResetLunaCooldown(3000);
            }}
          >
            3秒满血测试
          </button>
        </div>
      )}
    </div>
  );
}
