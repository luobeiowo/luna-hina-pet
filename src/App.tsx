import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';

import { PreviewDock } from './components/PreviewDock';
import { isTauriRuntime } from './lib/tauriBridge';
import type { ViewMode } from './types/companion';
import { GameWindow } from './windows/GameWindow';
import { PetWindow } from './windows/PetWindow';
import { PickerWindow } from './windows/PickerWindow';
import { SettingsWindow } from './windows/SettingsWindow';

function readInitialView(): ViewMode {
  if (isTauriRuntime()) {
    try {
      const label = getCurrentWindow().label;
      if (label === 'picker' || label === 'game' || label === 'settings') {
        return label;
      }
      if (label === 'main') {
        return 'pet';
      }
    } catch {
      // fall through to URL param fallback
    }
  }
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  if (view === 'picker' || view === 'game' || view === 'settings' || view === 'pet') {
    return view;
  }
  return 'pet';
}

export function App() {
  const tauri = isTauriRuntime();
  const [view, setView] = useState<ViewMode>(readInitialView);

  useEffect(() => {
    document.body.dataset.view = view;
    document.body.dataset.runtime = tauri ? 'tauri' : 'preview';
  }, [view, tauri]);

  useEffect(() => {
    if (tauri) return;
    const onNavigate = (e: Event) => {
      const next = (e as CustomEvent<ViewMode>).detail;
      if (next === 'pet' || next === 'picker' || next === 'game' || next === 'settings') {
        setView(next);
      }
    };
    window.addEventListener('preview:navigate', onNavigate);
    return () => window.removeEventListener('preview:navigate', onNavigate);
  }, [tauri]);

  const content =
    view === 'picker' ? (
      <PickerWindow />
    ) : view === 'game' ? (
      <GameWindow />
    ) : view === 'settings' ? (
      <SettingsWindow />
    ) : (
      <PetWindow />
    );

  if (tauri) {
    return content;
  }

  return (
    <div className="preview-stage">
      <PreviewDock activeView={view} onSelectView={setView} />
      <div className={`preview-viewport preview-viewport-${view}`}>{content}</div>
    </div>
  );
}

export default App;
