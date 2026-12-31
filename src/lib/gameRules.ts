import type {
  GameCharacter,
  GameDifficulty,
  GameMode,
  GameRecordEntry,
} from '../types/companion';

export const GAME_DURATION_SEC = 60;
export const DEFAULT_INITIAL_SATIETY = 30;
export const MIN_INITIAL_SATIETY = 10;
export const MAX_INITIAL_SATIETY = 50;
export const MAX_SATIETY = 100;
export const DEFAULT_GAME_VOLUME = 70;

export const FEED_GAIN_FISH = 8;
export const FEED_GAIN_SPECIAL = 12;
export const SATIETY_DAMAGE_SHIELD_MS = 500;

export type DropKind = 'fish' | 'cat_can' | 'gem' | 'bug' | 'git_push' | 'dup_key';

export interface DifficultyConfig {
  id: GameDifficulty;
  label: string;
  penaltyPct: number;
  casualSpeedStart: number;
  casualSpeedGain: number;
  challengeSpeedStart: number;
  challengeSpeedGain: number;
  endlessSpeedRate: number;
  endlessSpeedCap: number;
  casualHazardStart: number;
  casualHazardGain: number;
  challengeHazardStart: number;
  challengeHazardGain: number;
  endlessHazardCap: number;
  spawnBaseCasual: number;
  spawnMinCasual: number;
  spawnBaseChallenge: number;
  spawnMinChallenge: number;
  spawnMinEndless: number;
}

export const DIFFICULTY_CONFIGS: Record<GameDifficulty, DifficultyConfig> = {
  easy: {
    id: 'easy',
    label: '简单',
    penaltyPct: 10,
    casualSpeedStart: 0.85,
    casualSpeedGain: 0.3,
    challengeSpeedStart: 0.9,
    challengeSpeedGain: 0.48,
    endlessSpeedRate: 0.01,
    endlessSpeedCap: 2.15,
    casualHazardStart: 0.3,
    casualHazardGain: 0.14,
    challengeHazardStart: 0.35,
    challengeHazardGain: 0.15,
    endlessHazardCap: 0.58,
    spawnBaseCasual: 1.08,
    spawnMinCasual: 0.62,
    spawnBaseChallenge: 1.0,
    spawnMinChallenge: 0.52,
    spawnMinEndless: 0.42,
  },
  normal: {
    id: 'normal',
    label: '普通',
    penaltyPct: 12,
    casualSpeedStart: 0.95,
    casualSpeedGain: 0.37,
    challengeSpeedStart: 1.0,
    challengeSpeedGain: 0.68,
    endlessSpeedRate: 0.0135,
    endlessSpeedCap: 2.65,
    casualHazardStart: 0.34,
    casualHazardGain: 0.16,
    challengeHazardStart: 0.38,
    challengeHazardGain: 0.18,
    endlessHazardCap: 0.65,
    spawnBaseCasual: 1.0,
    spawnMinCasual: 0.54,
    spawnBaseChallenge: 0.94,
    spawnMinChallenge: 0.44,
    spawnMinEndless: 0.34,
  },
  hard: {
    id: 'hard',
    label: '困难',
    penaltyPct: 15,
    casualSpeedStart: 1.05,
    casualSpeedGain: 0.45,
    challengeSpeedStart: 1.1,
    challengeSpeedGain: 0.95,
    endlessSpeedRate: 0.018,
    endlessSpeedCap: 3.2,
    casualHazardStart: 0.38,
    casualHazardGain: 0.18,
    challengeHazardStart: 0.42,
    challengeHazardGain: 0.22,
    endlessHazardCap: 0.72,
    spawnBaseCasual: 0.92,
    spawnMinCasual: 0.45,
    spawnBaseChallenge: 0.86,
    spawnMinChallenge: 0.36,
    spawnMinEndless: 0.28,
  },
};

export interface HitEvaluation {
  kind: 'feed' | 'swat' | 'wrong_button' | 'ignore';
  message: string;
}

export type LunaSatietyTier =
  | 'starving'
  | 'expecting'
  | 'happy'
  | 'satisfied'
  | 'full';

export interface LunaSatietyMood {
  tier: LunaSatietyTier;
  stickerId: string;
  label: string;
  isFull: boolean;
}

export interface CharacterProfile {
  id: GameCharacter;
  name: string;
  badge: string;
  specialFoodKind: 'cat_can' | 'gem';
  specialFoodLabel: string;
  specialFoodEmoji: string;
  wrongFoodKind: 'cat_can' | 'gem';
  wrongFoodLabel: string;
  wrongFoodEmoji: string;
  wrongFoodReason: string;
  victoryStickers: [string, string];
}

export const CHARACTER_PROFILES: Record<GameCharacter, CharacterProfile> = {
  hina: {
    id: 'hina',
    name: 'Hina',
    badge: '🐱 哈基米',
    specialFoodKind: 'cat_can',
    specialFoodLabel: '猫罐头',
    specialFoodEmoji: '🥫',
    wrongFoodKind: 'gem',
    wrongFoodLabel: '算力宝石',
    wrongFoodEmoji: '💎',
    wrongFoodReason: '龙粮·猫猫啃不动',
    victoryStickers: ['H03', 'T05'],
  },
  luna: {
    id: 'luna',
    name: '露娜',
    badge: '🐉 小龙龙',
    specialFoodKind: 'gem',
    specialFoodLabel: '算力宝石',
    specialFoodEmoji: '💎',
    wrongFoodKind: 'cat_can',
    wrongFoodLabel: '猫罐头',
    wrongFoodEmoji: '🥫',
    wrongFoodReason: '猫粮·龙龙不吃',
    victoryStickers: ['L12', 'T05'],
  },
};

export function isChallengeRules(mode: GameMode): boolean {
  return mode === 'challenge' || mode === 'endless';
}

export function isEndlessMode(mode: GameMode): boolean {
  return mode === 'endless';
}

export function clampInitialSatiety(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_INITIAL_SATIETY;
  return Math.max(MIN_INITIAL_SATIETY, Math.min(MAX_INITIAL_SATIETY, Math.round(value)));
}

/**
 * Applies a satiety change clamped strictly to [0, 100] (never overflows 100%).
 */
export function applySatietyDelta(currentPct: number, deltaPct: number): number {
  return Math.max(0, Math.min(MAX_SATIETY, Math.round(currentPct + deltaPct)));
}

/**
 * Applies satiety loss with 0.5s consecutive-mistake protection window:
 * prevents rapid back-to-back double deductions within 500ms.
 */
export function applyProtectedSatietyDamage(
  currentPct: number,
  penaltyPct: number,
  nowMs: number,
  shieldUntilMs: number,
): { nextSatiety: number; nextShieldUntilMs: number; shielded: boolean } {
  if (nowMs < shieldUntilMs) {
    return {
      nextSatiety: currentPct,
      nextShieldUntilMs: shieldUntilMs,
      shielded: true,
    };
  }
  return {
    nextSatiety: applySatietyDelta(currentPct, -Math.abs(penaltyPct)),
    nextShieldUntilMs: nowMs + SATIETY_DAMAGE_SHIELD_MS,
    shielded: false,
  };
}

export function getSatietyPenalty(difficulty: GameDifficulty = 'normal'): number {
  return DIFFICULTY_CONFIGS[difficulty].penaltyPct;
}

/**
 * Species diet rule:
 * - fish: loved by both Hina and Luna
 * - cat_can: loved by Hina, HAZARD for Luna (must swat!)
 * - gem: loved by Luna, HAZARD for Hina (must swat!)
 * - bug / git_push / dup_key: hazards for both
 */
export function isItemHazardForCharacter(
  character: GameCharacter,
  kind: DropKind,
): boolean {
  if (kind === 'fish') return false;
  if (kind === 'cat_can') return character !== 'hina';
  if (kind === 'gem') return character !== 'luna';
  return true;
}

export function getWrongButtonMessage(
  character: GameCharacter,
  kind: DropKind,
  mouseButton: number,
  penaltyPct: number,
): string {
  if (mouseButton === 0) {
    if (character === 'hina' && kind === 'gem') {
      return `猫猫啃不动宝石! 饱腹 -${penaltyPct}%`;
    }
    if (character === 'luna' && kind === 'cat_can') {
      return `龙龙不吃猫罐头! 饱腹 -${penaltyPct}%`;
    }
    return `误喂干扰物! 饱腹 -${penaltyPct}%`;
  }
  return `右键误拍食物! 饱腹 -${penaltyPct}%`;
}

/**
 * Maps current satiety (0% ~ 100%) to 5 expression tiers for BOTH Hina and Luna:
 * - 0%~20%: 饿得委屈巴巴 (H13 / L11)
 * - 20%~50%: 期待投喂 (H07 / L05)
 * - 50%~80%: 开心摇尾巴 (H02 / L03)
 * - 80%~99%: 一脸满足 (H04 / L01)
 * - 100%: 摸着肚子，懒洋洋地眯眼 · 吃饱状态 (H15 / L12)
 */
export function resolveCharacterSatietyMood(
  character: GameCharacter,
  satietyPct: number,
): LunaSatietyMood {
  const s = Math.max(0, Math.min(MAX_SATIETY, satietyPct));
  const isHina = character === 'hina';

  if (s >= MAX_SATIETY) {
    return {
      tier: 'full',
      stickerId: isHina ? 'H15' : 'L12',
      label: isHina ? '吃饱啦 · 揉肚皮懒洋洋眯眼 zZ' : '吃饱啦 · 摸肚子懒洋洋眯眼 zZ',
      isFull: true,
    };
  }
  if (s >= 80) {
    return {
      tier: 'satisfied',
      stickerId: isHina ? 'H04' : 'L01',
      label: isHina ? '贴贴~ 一脸满足喵！' : '一脸满足~',
      isFull: false,
    };
  }
  if (s >= 50) {
    return {
      tier: 'happy',
      stickerId: isHina ? 'H02' : 'L03',
      label: isHina ? '嗷呜！开心摇尾巴♪' : '开心摇尾巴♪',
      isFull: false,
    };
  }
  if (s >= 20) {
    return {
      tier: 'expecting',
      stickerId: isHina ? 'H07' : 'L05',
      label: isHina ? '盯—— 期待投喂喵~' : '期待投喂~',
      isFull: false,
    };
  }
  return {
    tier: 'starving',
    stickerId: isHina ? 'H13' : 'L11',
    label: isHina ? '饿得委屈巴巴喵…' : '饿得委屈巴巴…',
    isFull: false,
  };
}

export function resolveLunaSatietyMood(satietyPct: number): LunaSatietyMood {
  return resolveCharacterSatietyMood('luna', satietyPct);
}

/**
 * Smooth ease-out curve (slows down late-game acceleration spike so 40s-60s stays fun & fair!).
 */
function easeOutCurve(progress01: number): number {
  const p = Math.max(0, Math.min(1, progress01));
  return 1 - (1 - p) * (1 - p);
}

/**
 * Computes falling speed multiplier over elapsed play time with eased late-game slope.
 */
export function computeSpeedMultiplier(
  mode: GameMode,
  elapsedSec: number,
  difficulty: GameDifficulty = 'normal',
): number {
  const cfg = DIFFICULTY_CONFIGS[difficulty];
  const t = Math.max(0, elapsedSec);
  if (mode === 'casual') {
    const eased = easeOutCurve(t / GAME_DURATION_SEC);
    return cfg.casualSpeedStart + eased * cfg.casualSpeedGain;
  }
  if (mode === 'challenge') {
    const eased = easeOutCurve(t / GAME_DURATION_SEC);
    return cfg.challengeSpeedStart + eased * cfg.challengeSpeedGain;
  }
  // Endless mode: smooth sub-linear ramp so it climbs steadily without an unfair cliff
  const ramp = Math.pow(t, 0.85) * cfg.endlessSpeedRate * 1.45;
  return Math.min(cfg.endlessSpeedCap, cfg.challengeSpeedStart + ramp);
}

/**
 * Computes hazard ratio over elapsed play time with eased late-game slope.
 */
export function computeHazardChance(
  mode: GameMode,
  elapsedSec: number,
  difficulty: GameDifficulty = 'normal',
): number {
  const cfg = DIFFICULTY_CONFIGS[difficulty];
  const t = Math.max(0, elapsedSec);
  if (mode === 'casual') {
    return cfg.casualHazardStart + easeOutCurve(t / GAME_DURATION_SEC) * cfg.casualHazardGain;
  }
  if (mode === 'challenge') {
    return cfg.challengeHazardStart + easeOutCurve(t / GAME_DURATION_SEC) * cfg.challengeHazardGain;
  }
  return Math.min(cfg.endlessHazardCap, cfg.challengeHazardStart + t * 0.0028);
}

/**
 * Computes spawn interval in seconds with softened late-game density floor.
 */
export function computeSpawnIntervalSec(
  mode: GameMode,
  elapsedSec: number,
  difficulty: GameDifficulty = 'normal',
): number {
  const cfg = DIFFICULTY_CONFIGS[difficulty];
  const t = Math.max(0, elapsedSec);
  if (mode === 'casual') {
    const eased = easeOutCurve(t / GAME_DURATION_SEC);
    return Math.max(
      cfg.spawnMinCasual,
      cfg.spawnBaseCasual - eased * (cfg.spawnBaseCasual - cfg.spawnMinCasual),
    );
  }
  if (mode === 'challenge') {
    const eased = easeOutCurve(t / GAME_DURATION_SEC);
    return Math.max(
      cfg.spawnMinChallenge,
      cfg.spawnBaseChallenge - eased * (cfg.spawnBaseChallenge - cfg.spawnMinChallenge),
    );
  }
  return Math.max(cfg.spawnMinEndless, cfg.spawnBaseChallenge - t * 0.0052);
}

/**
 * Evaluates a pointer click on a falling item.
 * - Casual: both left (0) and right (2) click count as correct for pure relaxed feeding.
 * - Challenge & Endless: Left click (0) feeds good items, Right click (2) swats hazards;
 *   wrong button deducts satiety & breaks combo!
 */
export function evaluateItemClick(
  mode: GameMode,
  isHazard: boolean,
  mouseButton: number,
  difficulty: GameDifficulty = 'normal',
): HitEvaluation {
  if (mouseButton !== 0 && mouseButton !== 2) {
    return { kind: 'ignore', message: '' };
  }

  if (!isChallengeRules(mode)) {
    return isHazard
      ? { kind: 'swat', message: '拍飞!' }
      : { kind: 'feed', message: '投喂!' };
  }

  const penalty = getSatietyPenalty(difficulty);

  if (mouseButton === 0) {
    return isHazard
      ? { kind: 'wrong_button', message: `误喂干扰物! 饱腹 -${penalty}%` }
      : { kind: 'feed', message: '左键投喂!' };
  }

  return isHazard
    ? { kind: 'swat', message: '右键拍飞!' }
    : { kind: 'wrong_button', message: `右键误拍食物! 饱腹 -${penalty}%` };
}

export function formatElapsedClock(elapsedSec: number): string {
  const safe = Math.max(0, elapsedSec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function getModeDisplayName(mode: GameMode): string {
  if (mode === 'challenge') return '挑战模式';
  if (mode === 'endless') return '无限模式';
  return '休闲模式';
}

export function clampGameVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_GAME_VOLUME;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function makeGameRecordKey(
  mode: GameMode,
  character: GameCharacter,
  difficulty: GameDifficulty,
): string {
  return `${mode}:${character}:${difficulty}`;
}

export function getGameRecord(
  records: Record<string, GameRecordEntry> | undefined,
  mode: GameMode,
  character: GameCharacter,
  difficulty: GameDifficulty,
): GameRecordEntry {
  const key = makeGameRecordKey(mode, character, difficulty);
  const found = records?.[key];
  return {
    highScore: found?.highScore ?? 0,
    bestSec: found?.bestSec ?? 0,
    bestCombo: found?.bestCombo ?? 0,
    bestAccuracy: found?.bestAccuracy ?? 0,
  };
}

/**
 * Computes player accuracy percentage from judged actions:
 * - correctActions: valid feeds + valid swats
 * - mistakes: wrong-button clicks + missed hazards
 */
export function computeAccuracyPct(correctActions: number, mistakes: number): number {
  const good = Math.max(0, Math.floor(correctActions));
  const bad = Math.max(0, Math.floor(mistakes));
  const total = good + bad;
  if (total === 0) return 0;
  return Math.max(0, Math.min(100, Math.round((good / total) * 100)));
}

/**
 * Proportionally remaps an active falling item's coordinates & collision radius when the window resizes,
 * ensuring visuals and hitboxes stay 100% synchronized at any aspect ratio.
 */
export function remapItemOnArenaResize(
  item: { x: number; y: number; baseRadius: number; radius: number },
  prevW: number,
  prevH: number,
  nextW: number,
  nextH: number,
): { x: number; y: number; radius: number } {
  const safePrevW = Math.max(1, prevW);
  const safePrevH = Math.max(1, prevH);
  const uiScale = Math.max(1, Math.min(1.32, Math.min(nextW / 540, nextH / 460)));
  const radius = Math.round(item.baseRadius * uiScale);
  const marginX = radius + 12;
  const rx = item.x / safePrevW;
  const ry = item.y / safePrevH;
  const x = Math.max(marginX, Math.min(Math.max(marginX, nextW - marginX), rx * nextW));
  const y = Math.max(-radius - 12, Math.min(nextH - 22, ry * nextH));
  return { x, y, radius };
}
