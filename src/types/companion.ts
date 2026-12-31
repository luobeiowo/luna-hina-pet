export type StickerGroup =
  | 'all'
  | 'hina'
  | 'luna'
  | 'hina_luna'
  | 'user_hina'
  | 'user_luna'
  | 'trio';

export type ClipboardMode = 'white_bg' | 'transparent_png';
export type PetResolution = '240' | '512';
export type ViewMode = 'pet' | 'picker' | 'game' | 'settings';
export type GameMode = 'casual' | 'challenge' | 'endless';
export type GameCharacter = 'hina' | 'luna';
export type GameDifficulty = 'easy' | 'normal' | 'hard';

export interface StickerItem {
  id: string;
  group: Exclude<StickerGroup, 'all'>;
  label: string;
  keywords: string[];
}

export interface StickerCatalog {
  stickers: StickerItem[];
  assetsDir: string;
  available240: number;
  available512: number;
  missingIds: string[];
  warning?: string | null;
}

export interface GameRecordEntry {
  highScore: number;
  bestSec: number;
  bestCombo: number;
  bestAccuracy: number;
}

export interface AppConfig {
  shortcut: string;
  petX: number | null;
  petY: number | null;
  petVisible: boolean;
  petResolution: PetResolution;
  clipboardMode: ClipboardMode;
  lunaCooldownUntilMs: number | null;
  gameHighScore: number;
  challengeHighScore: number;
  endlessHighScore: number;
  endlessBestSec: number;
  gameRecords: Record<string, GameRecordEntry>;
  initialSatiety: number;
  gameCharacter: GameCharacter;
  gameDifficulty: GameDifficulty;
  gameVolume: number;
  gameMuted: boolean;
  gameWindowWidth: number | null;
  gameWindowHeight: number | null;
}

export interface BridgeSnapshot {
  bridgeDir: string;
  available: boolean;
  stateStatus: string | null;
  taskId: string | null;
  requestedBy: string | null;
  stateUpdatedAt: string | null;
  justFinishedAtMs: number | null;
  lInboxUnread: boolean;
  lInboxUpdatedAtMs: number | null;
  lastCheckedAtMs: number;
}

export type PetMoodKind =
  | 'pat'
  | 'inbox_alert'
  | 'running'
  | 'done_celebrate'
  | 'cooldown_recovered'
  | 'cooldown_sleepy'
  | 'idle';

export interface PetPresentation {
  mood: PetMoodKind;
  stickerId: string;
  bubbleText: string | null;
  bubbleAction: 'dismiss_inbox' | null;
  tooltip: string;
  particleStyle: 'none' | 'hearts' | 'smoke' | 'confetti';
}
