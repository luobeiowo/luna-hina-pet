import { useCallback, useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  ArrowLeft,
  BookOpen,
  Flame,
  Gauge,
  Home,
  Infinity as InfinityIcon,
  LogOut,
  MousePointerClick,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trophy,
  Utensils,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';

import { StickerImage } from '../components/StickerImage';
import { gameAudio } from '../lib/gameAudio';
import {
  CHARACTER_PROFILES,
  DEFAULT_GAME_VOLUME,
  DEFAULT_INITIAL_SATIETY,
  DIFFICULTY_CONFIGS,
  FEED_GAIN_FISH,
  FEED_GAIN_SPECIAL,
  GAME_DURATION_SEC,
  MAX_INITIAL_SATIETY,
  MAX_SATIETY,
  MIN_INITIAL_SATIETY,
  applyProtectedSatietyDamage,
  applySatietyDelta,
  clampGameVolume,
  clampInitialSatiety,
  computeAccuracyPct,
  computeHazardChance,
  computeSpawnIntervalSec,
  computeSpeedMultiplier,
  evaluateItemClick,
  formatElapsedClock,
  getGameRecord,
  getModeDisplayName,
  getSatietyPenalty,
  getWrongButtonMessage,
  isChallengeRules,
  isEndlessMode,
  isItemHazardForCharacter,
  makeGameRecordKey,
  remapItemOnArenaResize,
  resolveCharacterSatietyMood,
  type DropKind,
} from '../lib/gameRules';
import {
  closeGameWindow,
  getAppConfig,
  isTauriRuntime,
  resetGameWindowSize,
  saveGameHighScore,
  saveGameWindowSize,
  updatePreferences,
} from '../lib/tauriBridge';
import type {
  GameCharacter,
  GameDifficulty,
  GameMode,
  GameRecordEntry,
} from '../types/companion';

type GamePhase = 'menu' | 'select' | 'countdown' | 'playing' | 'paused' | 'won' | 'lost';
type ActiveModal = 'none' | 'help' | 'settings';
type PauseReason = 'manual' | 'blur' | 'hidden';
type CountdownStep = 3 | 2 | 1 | 'go';

interface FallingItem {
  id: number;
  kind: DropKind;
  isHazard: boolean;
  isWrongSpeciesFood: boolean;
  label: string;
  emoji: string;
  x: number;
  y: number;
  vx: number;
  baseVy: number;
  baseRadius: number;
  radius: number;
  rotation: number;
  vRot: number;
  bg: string;
  border: string;
  points: number;
  satietyGain: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

interface SatietyFlash {
  text: string;
  kind: 'gain' | 'loss' | 'shield' | 'full';
}

interface RoundSummary {
  score: number;
  maxCombo: number;
  accuracyPct: number;
  correctCount: number;
  mistakeCount: number;
  missedFoods: number;
  survivedSec: number;
  endSatiety: number;
  peakSpeedMult: number;
  prevBestScore: number;
  isNewRecord: boolean;
}

const BASE_ARENA_W = 540;
const BASE_ARENA_H = 460;

function getItemSpec(kind: DropKind, character: GameCharacter) {
  const isHazard = isItemHazardForCharacter(character, kind);
  switch (kind) {
    case 'fish':
      return {
        isHazard: false,
        isWrongSpeciesFood: false,
        label: '小鱼干',
        emoji: '🐟',
        radius: 26,
        bg: '#fff7ed',
        border: '#fb923c',
        points: 15,
        satietyGain: FEED_GAIN_FISH,
        speedMin: 95,
        speedMax: 145,
      };
    case 'cat_can':
      return {
        isHazard,
        isWrongSpeciesFood: isHazard,
        label: isHazard ? '猫罐头(禁)' : '猫罐头',
        emoji: '🥫',
        radius: 27,
        bg: isHazard ? '#fff1f2' : '#fdf2f8',
        border: isHazard ? '#e11d48' : '#ec4899',
        points: 30,
        satietyGain: isHazard ? 0 : FEED_GAIN_SPECIAL,
        speedMin: 112,
        speedMax: 168,
      };
    case 'gem':
      return {
        isHazard,
        isWrongSpeciesFood: isHazard,
        label: isHazard ? '宝石(禁)' : '算力宝石',
        emoji: '💎',
        radius: 27,
        bg: isHazard ? '#fff1f2' : '#eff6ff',
        border: isHazard ? '#e11d48' : '#38bdf8',
        points: 30,
        satietyGain: isHazard ? 0 : FEED_GAIN_SPECIAL,
        speedMin: 115,
        speedMax: 172,
      };
    case 'bug':
      return {
        isHazard: true,
        isWrongSpeciesFood: false,
        label: 'Bug',
        emoji: '🐛',
        radius: 27,
        bg: '#fef2f2',
        border: '#ef4444',
        points: 20,
        satietyGain: 0,
        speedMin: 105,
        speedMax: 165,
      };
    case 'git_push':
      return {
        isHazard: true,
        isWrongSpeciesFood: false,
        label: 'git push',
        emoji: '🚀',
        radius: 29,
        bg: '#fff1f2',
        border: '#e11d48',
        points: 30,
        satietyGain: 0,
        speedMin: 130,
        speedMax: 195,
      };
    case 'dup_key':
      return {
        isHazard: true,
        isWrongSpeciesFood: false,
        label: '重复 Key',
        emoji: '🔑',
        radius: 28,
        bg: '#faf5ff',
        border: '#9333ea',
        points: 25,
        satietyGain: 0,
        speedMin: 115,
        speedMax: 178,
      };
  }
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function GameWindow() {
  const [phase, setPhase] = useState<GamePhase>('menu');
  const [selectedMode, setSelectedMode] = useState<GameMode>('casual');
  const [character, setCharacter] = useState<GameCharacter>('hina');
  const [difficulty, setDifficulty] = useState<GameDifficulty>('normal');
  const [initialSatiety, setInitialSatiety] = useState<number>(DEFAULT_INITIAL_SATIETY);

  const [volume, setVolume] = useState<number>(DEFAULT_GAME_VOLUME);
  const [muted, setMuted] = useState<boolean>(false);
  const [savedWindowSize, setSavedWindowSize] = useState<{ w: number; h: number }>({
    w: 640,
    h: 740,
  });

  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [pauseReason, setPauseReason] = useState<PauseReason>('manual');
  const [confirmExitTarget, setConfirmExitTarget] = useState<null | 'menu' | 'select'>(null);
  const [countdownStep, setCountdownStep] = useState<CountdownStep>(3);

  const [satiety, setSatiety] = useState<number>(DEFAULT_INITIAL_SATIETY);
  const [satietyFlash, setSatietyFlash] = useState<SatietyFlash | null>(null);
  const [shieldActive, setShieldActive] = useState(false);
  const [timeLeft, setTimeLeft] = useState(GAME_DURATION_SEC);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [speedMult, setSpeedMult] = useState(1);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [gameRecords, setGameRecords] = useState<Record<string, GameRecordEntry>>({});
  const [roundSummary, setRoundSummary] = useState<RoundSummary | null>(null);
  const [eatPopping, setEatPopping] = useState(false);
  const [isShaking, setIsShaking] = useState(false);

  const arenaContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const arenaSizeRef = useRef({ width: BASE_ARENA_W, height: BASE_ARENA_H, dpr: 1 });

  const phaseRef = useRef<GamePhase>(phase);
  const activeModalRef = useRef<ActiveModal>(activeModal);
  const confirmExitRef = useRef<null | 'menu' | 'select'>(confirmExitTarget);
  const pausedFromRef = useRef<'playing' | 'countdown'>('playing');
  const pausedAtMsRef = useRef<number>(0);

  const activeModeRef = useRef<GameMode>(selectedMode);
  const activeCharRef = useRef<GameCharacter>(character);
  const activeDiffRef = useRef<GameDifficulty>(difficulty);
  const gameRecordsRef = useRef<Record<string, GameRecordEntry>>(gameRecords);

  const eatPopTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const shieldTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const resizeSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    activeModalRef.current = activeModal;
  }, [activeModal]);

  useEffect(() => {
    confirmExitRef.current = confirmExitTarget;
  }, [confirmExitTarget]);

  useEffect(() => {
    gameRecordsRef.current = gameRecords;
  }, [gameRecords]);

  useEffect(() => {
    gameAudio.setVolume(volume);
    gameAudio.setMuted(muted);
  }, [volume, muted]);

  const engineRef = useRef({
    nextId: 1,
    items: [] as FallingItem[],
    texts: [] as FloatingText[],
    particles: [] as SparkParticle[],
    spawnTimer: 0,
    elapsed: 0,
    nextMilestoneSec: 30,
    speedMult: 1,
    peakSpeedMult: 1,
    score: 0,
    combo: 0,
    maxCombo: 0,
    satiety: DEFAULT_INITIAL_SATIETY,
    damageShieldUntilMs: 0,
    correctFeeds: 0,
    correctSwats: 0,
    wrongClicks: 0,
    missedHazards: 0,
    missedFoods: 0,
    lastHudSync: 0,
  });

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const { width: arenaW, height: arenaH, dpr } = arenaSizeRef.current;
    const eng = engineRef.current;
    const challenge = isChallengeRules(activeModeRef.current);
    const uiScale = Math.max(1, Math.min(1.32, Math.min(arenaW / 540, arenaH / 460)));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, arenaW, arenaH);

    const floorGrad = ctx.createLinearGradient(0, arenaH - 58, 0, arenaH);
    floorGrad.addColorStop(0, 'rgba(244, 63, 94, 0)');
    floorGrad.addColorStop(1, 'rgba(244, 63, 94, 0.13)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, arenaH - 58, arenaW, 58);

    for (const item of eng.items) {
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.rotate(item.rotation);

      const w = Math.round((item.isHazard ? 82 : 70) * uiScale);
      const h = Math.round(47 * uiScale);
      drawRoundRect(ctx, -w / 2, -h / 2, w, h, Math.round(14 * uiScale));
      ctx.fillStyle = item.bg;
      ctx.shadowColor = item.isHazard
        ? 'rgba(239, 68, 68, 0.24)'
        : 'rgba(56, 189, 248, 0.24)';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = item.isWrongSpeciesFood ? 2.4 : 2;
      if (item.isWrongSpeciesFood) {
        ctx.setLineDash([4, 3]);
      }
      ctx.strokeStyle = item.border;
      ctx.stroke();
      if (item.isWrongSpeciesFood) {
        ctx.setLineDash([]);
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${Math.round(18 * uiScale)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.fillText(item.emoji, 0, -Math.round(6 * uiScale));

      ctx.font = `600 ${Math.round(11 * uiScale)}px "Segoe UI", "Microsoft YaHei UI", sans-serif`;
      ctx.fillStyle = item.isHazard ? '#991b1b' : '#0f172a';
      ctx.fillText(item.label, 0, Math.round(12 * uiScale));

      if (challenge) {
        const bx = w / 2 - Math.round(11 * uiScale);
        const by = -h / 2 + 1;
        const br = 9.5 * uiScale;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = item.isHazard ? '#e11d48' : '#0284c7';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.font = `700 ${Math.round(9.5 * uiScale)}px "Segoe UI", "Microsoft YaHei UI", sans-serif`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(item.isHazard ? '右' : '左', bx, by + 0.5);
      }

      ctx.restore();
    }

    for (const p of eng.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * uiScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const t of eng.texts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t.life / t.maxLife);
      ctx.font = `700 ${Math.round(13.5 * uiScale)}px "Segoe UI", "Microsoft YaHei UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }
  }, []);

  // Load persisted config, records, audio preferences & remembered window size
  useEffect(() => {
    void getAppConfig().then((cfg) => {
      const savedInit = clampInitialSatiety(cfg.initialSatiety ?? DEFAULT_INITIAL_SATIETY);
      const savedChar: GameCharacter = cfg.gameCharacter === 'luna' ? 'luna' : 'hina';
      const savedDiff: GameDifficulty =
        cfg.gameDifficulty === 'easy' || cfg.gameDifficulty === 'hard'
          ? cfg.gameDifficulty
          : 'normal';
      const savedVol = clampGameVolume(cfg.gameVolume ?? DEFAULT_GAME_VOLUME);
      const savedMuted = Boolean(cfg.gameMuted);

      setInitialSatiety(savedInit);
      setSatiety(savedInit);
      setCharacter(savedChar);
      setDifficulty(savedDiff);
      setVolume(savedVol);
      setMuted(savedMuted);
      activeCharRef.current = savedChar;
      activeDiffRef.current = savedDiff;
      setGameRecords(cfg.gameRecords ?? {});
      if (cfg.gameWindowWidth && cfg.gameWindowHeight) {
        setSavedWindowSize({ w: cfg.gameWindowWidth, h: cfg.gameWindowHeight });
      }
    });
  }, []);

  // Responsive HiDPI Canvas sizing + proportional hitbox sync + window size persistence
  useEffect(() => {
    const container = arenaContainerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const syncCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.round(rect.width));
      const height = Math.max(240, Math.round(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const prev = arenaSizeRef.current;

      const sizeChanged = prev.width !== width || prev.height !== height;
      arenaSizeRef.current = { width, height, dpr };

      const targetPixelW = Math.round(width * dpr);
      const targetPixelH = Math.round(height * dpr);
      if (canvas.width !== targetPixelW || canvas.height !== targetPixelH) {
        canvas.width = targetPixelW;
        canvas.height = targetPixelH;
      }

      if (sizeChanged && prev.width > 0 && prev.height > 0) {
        const eng = engineRef.current;
        for (const item of eng.items) {
          const next = remapItemOnArenaResize(item, prev.width, prev.height, width, height);
          item.x = next.x;
          item.y = next.y;
          item.radius = next.radius;
        }
        const sx = width / prev.width;
        const sy = height / prev.height;
        for (const t of eng.texts) {
          t.x *= sx;
          t.y *= sy;
        }
        for (const p of eng.particles) {
          p.x *= sx;
          p.y *= sy;
        }
        renderCanvas();
      }
    };

    const scheduleWindowSizePersist = () => {
      if (resizeSaveTimerRef.current !== null) {
        window.clearTimeout(resizeSaveTimerRef.current);
      }
      resizeSaveTimerRef.current = window.setTimeout(() => {
        const w = Math.round(window.innerWidth);
        const h = Math.round(window.innerHeight);
        if (w < 480 || h < 580) return;

        const persist = async () => {
          if (isTauriRuntime()) {
            try {
              const win = getCurrentWindow();
              const [isMax, isMin] = await Promise.all([win.isMaximized(), win.isMinimized()]);
              if (isMax || isMin) return;
            } catch {
              // fallback to saving logical viewport size
            }
          }
          setSavedWindowSize({ w, h });
          void saveGameWindowSize(w, h);
        };
        void persist();
      }, 450);
    };

    syncCanvasSize();
    const observer = new ResizeObserver(syncCanvasSize);
    observer.observe(container);
    const onWinResize = () => {
      syncCanvasSize();
      scheduleWindowSizePersist();
    };
    window.addEventListener('resize', onWinResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onWinResize);
      if (resizeSaveTimerRef.current !== null) {
        window.clearTimeout(resizeSaveTimerRef.current);
      }
    };
  }, [renderCanvas]);

  const triggerEatPop = useCallback(() => {
    setEatPopping(true);
    if (eatPopTimerRef.current !== null) window.clearTimeout(eatPopTimerRef.current);
    eatPopTimerRef.current = window.setTimeout(() => setEatPopping(false), 230);
  }, []);

  const triggerArenaShake = useCallback(() => {
    setIsShaking(true);
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = window.setTimeout(() => setIsShaking(false), 250);
  }, []);

  const triggerShieldGlow = useCallback(() => {
    setShieldActive(true);
    if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
    shieldTimerRef.current = window.setTimeout(() => setShieldActive(false), 500);
  }, []);

  const triggerSatietyFlash = useCallback((text: string, kind: SatietyFlash['kind']) => {
    setSatietyFlash({ text, kind });
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setSatietyFlash(null), 650);
  }, []);

  useEffect(() => {
    return () => {
      if (eatPopTimerRef.current !== null) window.clearTimeout(eatPopTimerRef.current);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const pauseGame = useCallback((reason: PauseReason) => {
    const cur = phaseRef.current;
    if (cur !== 'playing' && cur !== 'countdown') return;
    pausedFromRef.current = cur;
    pausedAtMsRef.current = performance.now();
    setPauseReason(reason);
    setConfirmExitTarget(null);
    setPhase('paused');
    if (reason === 'manual') {
      gameAudio.playPause();
    }
  }, []);

  const resumeGame = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    const pausedDuration = Math.max(0, performance.now() - pausedAtMsRef.current);
    if (engineRef.current.damageShieldUntilMs > pausedAtMsRef.current) {
      engineRef.current.damageShieldUntilMs += pausedDuration;
    }
    setConfirmExitTarget(null);
    setActiveModal('none');
    gameAudio.playResume();
    if (pausedFromRef.current === 'countdown') {
      setCountdownStep(3);
      setPhase('countdown');
    } else {
      setPhase('playing');
    }
  }, []);

  // Auto-pause on window blur / minimize / tab switch (P0 core protection!)
  useEffect(() => {
    const onBlur = () => pauseGame('blur');
    const onVisibility = () => {
      if (document.hidden) {
        pauseGame('hidden');
      }
    };

    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);

    let unlistenFocus: (() => void) | null = null;
    if (isTauriRuntime()) {
      void getCurrentWindow()
        .onFocusChanged(({ payload: focused }) => {
          if (!focused) {
            pauseGame('blur');
          }
        })
        .then((fn) => {
          unlistenFocus = fn;
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      if (unlistenFocus) unlistenFocus();
    };
  }, [pauseGame]);

  // Global Esc shortcut: cancel confirm -> close modal -> pause/resume -> back to menu
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();

      if (confirmExitRef.current) {
        setConfirmExitTarget(null);
        gameAudio.playClick();
        return;
      }
      if (activeModalRef.current !== 'none') {
        setActiveModal('none');
        gameAudio.playClick();
        return;
      }
      const cur = phaseRef.current;
      if (cur === 'playing' || cur === 'countdown') {
        pauseGame('manual');
      } else if (cur === 'paused') {
        resumeGame();
      } else if (cur === 'select') {
        gameAudio.playClick();
        setPhase('menu');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pauseGame, resumeGame]);

  const handleSelectCharacter = (nextChar: GameCharacter) => {
    gameAudio.playClick();
    setCharacter(nextChar);
    activeCharRef.current = nextChar;
    void updatePreferences({ gameCharacter: nextChar });
  };

  const handleSelectDifficulty = (nextDiff: GameDifficulty) => {
    gameAudio.playClick();
    setDifficulty(nextDiff);
    activeDiffRef.current = nextDiff;
    void updatePreferences({ gameDifficulty: nextDiff });
  };

  const handleInitialSatietyChange = (val: number) => {
    const clamped = clampInitialSatiety(val);
    setInitialSatiety(clamped);
    if (phase === 'menu' || phase === 'select') {
      setSatiety(clamped);
    }
    void updatePreferences({ initialSatiety: clamped });
  };

  const handleVolumeChange = (val: number) => {
    const clamped = clampGameVolume(val);
    setVolume(clamped);
    if (clamped > 0 && muted) {
      setMuted(false);
      void updatePreferences({ gameVolume: clamped, gameMuted: false });
    } else {
      void updatePreferences({ gameVolume: clamped });
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    gameAudio.setMuted(nextMuted);
    if (!nextMuted) {
      gameAudio.playClick();
    }
    void updatePreferences({ gameMuted: nextMuted });
  };

  const handleResetWindowSize = () => {
    gameAudio.playClick();
    void resetGameWindowSize().then((cfg) => {
      setSavedWindowSize({
        w: cfg.gameWindowWidth ?? 640,
        h: cfg.gameWindowHeight ?? 740,
      });
    });
  };

  const resetArenaToCleanState = useCallback(
    (startSat: number) => {
      engineRef.current = {
        nextId: 1,
        items: [],
        texts: [],
        particles: [],
        spawnTimer: 0.28,
        elapsed: 0,
        nextMilestoneSec: 30,
        speedMult: computeSpeedMultiplier(activeModeRef.current, 0, activeDiffRef.current),
        peakSpeedMult: computeSpeedMultiplier(activeModeRef.current, 0, activeDiffRef.current),
        score: 0,
        combo: 0,
        maxCombo: 0,
        satiety: startSat,
        damageShieldUntilMs: 0,
        correctFeeds: 0,
        correctSwats: 0,
        wrongClicks: 0,
        missedHazards: 0,
        missedFoods: 0,
        lastHudSync: 0,
      };
      setTimeLeft(GAME_DURATION_SEC);
      setElapsedSec(0);
      setSpeedMult(engineRef.current.speedMult);
      setScore(0);
      setCombo(0);
      setSatiety(startSat);
      setSatietyFlash(null);
      setShieldActive(false);
      setRoundSummary(null);
      setConfirmExitTarget(null);
      setActiveModal('none');
      renderCanvas();
    },
    [renderCanvas],
  );

  const startNewGame = useCallback(
    (overrideOpts?: {
      mode?: GameMode;
      char?: GameCharacter;
      diff?: GameDifficulty;
    }) => {
      const mode = overrideOpts?.mode ?? selectedMode;
      const charId = overrideOpts?.char ?? character;
      const diff = overrideOpts?.diff ?? difficulty;
      activeModeRef.current = mode;
      activeCharRef.current = charId;
      activeDiffRef.current = diff;

      const startSat = clampInitialSatiety(initialSatiety);
      resetArenaToCleanState(startSat);
      setCountdownStep(3);
      setPhase('countdown');
    },
    [selectedMode, character, difficulty, initialSatiety, resetArenaToCleanState],
  );

  const leaveMatchTo = useCallback(
    (target: 'menu' | 'select') => {
      gameAudio.playClick();
      resetArenaToCleanState(clampInitialSatiety(initialSatiety));
      setPhase(target);
    },
    [initialSatiety, resetArenaToCleanState],
  );

  // 3-2-1-GO opening countdown
  useEffect(() => {
    if (phase !== 'countdown') return;

    const sequence: CountdownStep[] = [3, 2, 1, 'go'];
    let idx = 0;
    setCountdownStep(sequence[0]);
    gameAudio.playCountdown(sequence[0]);

    const timer = window.setInterval(() => {
      idx += 1;
      if (idx < sequence.length) {
        const nextStep = sequence[idx];
        setCountdownStep(nextStep);
        gameAudio.playCountdown(nextStep);
      } else {
        window.clearInterval(timer);
        setPhase('playing');
      }
    }, 650);

    return () => window.clearInterval(timer);
  }, [phase]);

  const finishGame = useCallback((outcome: 'won' | 'lost') => {
    const eng = engineRef.current;
    const mode = activeModeRef.current;
    const charId = activeCharRef.current;
    const diff = activeDiffRef.current;
    const survivedSec = eng.elapsed;
    const satietyBonus =
      outcome === 'won' ? Math.round(eng.satiety * (mode === 'challenge' ? 2.5 : 1.5)) : 0;
    const finalScore = eng.score + satietyBonus;
    const correctCount = eng.correctFeeds + eng.correctSwats;
    const mistakeCount = eng.wrongClicks + eng.missedHazards;
    const accuracyPct = computeAccuracyPct(correctCount, mistakeCount);

    const prevRecord = getGameRecord(gameRecordsRef.current, mode, charId, diff);
    const isNewRecord = finalScore > prevRecord.highScore;

    setScore(finalScore);
    setElapsedSec(survivedSec);
    setSatiety(eng.satiety);
    setRoundSummary({
      score: finalScore,
      maxCombo: eng.maxCombo,
      accuracyPct,
      correctCount,
      mistakeCount,
      missedFoods: eng.missedFoods,
      survivedSec,
      endSatiety: eng.satiety,
      peakSpeedMult: eng.peakSpeedMult,
      prevBestScore: prevRecord.highScore,
      isNewRecord,
    });
    setPhase(outcome);
    gameAudio.playResult(outcome === 'won' || (isEndlessMode(mode) && survivedSec >= GAME_DURATION_SEC));

    const key = makeGameRecordKey(mode, charId, diff);
    const survivedWhole = Math.floor(survivedSec);
    setGameRecords((prev) => {
      const existing = prev[key] ?? {
        highScore: 0,
        bestSec: 0,
        bestCombo: 0,
        bestAccuracy: 0,
      };
      return {
        ...prev,
        [key]: {
          highScore: Math.max(existing.highScore, finalScore),
          bestSec: Math.max(existing.bestSec, survivedWhole),
          bestCombo: Math.max(existing.bestCombo, eng.maxCombo),
          bestAccuracy: Math.max(existing.bestAccuracy, accuracyPct),
        },
      };
    });

    void saveGameHighScore(finalScore, mode, {
      survivedSec: survivedWhole,
      character: charId,
      difficulty: diff,
      maxCombo: eng.maxCombo,
      accuracyPct,
    });
  }, []);

  const spawnBurst = (x: number, y: number, color: string, count = 12) => {
    const list = engineRef.current.particles;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 70 + Math.random() * 140;
      list.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        size: 3.5 + Math.random() * 3.5,
        color,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
      });
    }
  };

  // Main 60fps Game Loop (runs ONLY when phase === 'playing'; freezes completely when paused!)
  useEffect(() => {
    if (phase !== 'playing') return;

    let rafId = 0;
    let lastTime = performance.now();

    const spawnItem = () => {
      const eng = engineRef.current;
      const mode = activeModeRef.current;
      const charId = activeCharRef.current;
      const diff = activeDiffRef.current;
      const profile = CHARACTER_PROFILES[charId];
      const challenge = isChallengeRules(mode);
      const hazardChance = computeHazardChance(mode, eng.elapsed, diff);
      const roll = Math.random();

      let kind: DropKind;
      if (roll < hazardChance) {
        const hRoll = Math.random();
        if (challenge && hRoll < 0.34) {
          kind = profile.wrongFoodKind;
        } else if (hRoll < 0.58) {
          kind = 'bug';
        } else if (hRoll < 0.8) {
          kind = 'git_push';
        } else {
          kind = 'dup_key';
        }
      } else {
        kind = Math.random() < 0.56 ? 'fish' : profile.specialFoodKind;
      }

      const spec = getItemSpec(kind, charId);
      const { width: arenaW, height: arenaH } = arenaSizeRef.current;
      const uiScale = Math.max(1, Math.min(1.32, Math.min(arenaW / 540, arenaH / 460)));
      const scaledRadius = Math.round(spec.radius * uiScale);
      const baseVy = spec.speedMin + Math.random() * (spec.speedMax - spec.speedMin);
      const pad = scaledRadius + 22;

      eng.items.push({
        id: eng.nextId++,
        kind,
        isHazard: spec.isHazard,
        isWrongSpeciesFood: spec.isWrongSpeciesFood,
        label: spec.label,
        emoji: spec.emoji,
        x: pad + Math.random() * Math.max(40, arenaW - pad * 2),
        y: -scaledRadius - 6,
        vx: (Math.random() - 0.5) * (challenge ? 48 : 36) * uiScale,
        baseVy,
        baseRadius: spec.radius,
        radius: scaledRadius,
        rotation: (Math.random() - 0.5) * 0.25,
        vRot: (Math.random() - 0.5) * 1.15,
        bg: spec.bg,
        border: spec.border,
        points: spec.points,
        satietyGain: spec.satietyGain,
      });
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const eng = engineRef.current;
      const mode = activeModeRef.current;
      const diff = activeDiffRef.current;
      const endless = isEndlessMode(mode);
      const penalty = getSatietyPenalty(diff);
      const { width: arenaW, height: arenaH } = arenaSizeRef.current;
      const heightSpeedFactor = Math.max(
        0.85,
        Math.min(1.65, 0.55 + 0.45 * (arenaH / BASE_ARENA_H)),
      );

      eng.elapsed += dt;
      const remaining = endless ? 0 : Math.max(0, GAME_DURATION_SEC - eng.elapsed);

      const currentSpeed = computeSpeedMultiplier(mode, eng.elapsed, diff);
      eng.speedMult = currentSpeed;
      eng.peakSpeedMult = Math.max(eng.peakSpeedMult, currentSpeed);

      if (endless && eng.elapsed >= eng.nextMilestoneSec) {
        const secMark = eng.nextMilestoneSec;
        eng.nextMilestoneSec += 30;
        const hzPct = Math.round(computeHazardChance(mode, eng.elapsed, diff) * 100);
        eng.texts.push({
          x: arenaW / 2,
          y: Math.max(64, arenaH * 0.18),
          text: `🔥 已坚持 ${secMark}s · 速度 ${currentSpeed.toFixed(1)}x · 干扰 ${hzPct}%`,
          color: '#7c3aed',
          life: 0,
          maxLife: 1.6,
        });
      }

      const spawnInterval = computeSpawnIntervalSec(mode, eng.elapsed, diff);
      eng.spawnTimer -= dt;
      if (eng.spawnTimer <= 0) {
        spawnItem();
        eng.spawnTimer = spawnInterval * (0.78 + Math.random() * 0.42);
      }

      for (let i = eng.items.length - 1; i >= 0; i--) {
        const item = eng.items[i];
        item.x += item.vx * dt;
        item.y += item.baseVy * currentSpeed * heightSpeedFactor * dt;
        item.rotation += item.vRot * dt;

        if (item.x < item.radius + 10) {
          item.x = item.radius + 10;
          item.vx = Math.abs(item.vx);
        } else if (item.x > arenaW - item.radius - 10) {
          item.x = arenaW - item.radius - 10;
          item.vx = -Math.abs(item.vx);
        }

        if (item.y - item.radius > arenaH - 18) {
          eng.items.splice(i, 1);
          if (item.isHazard) {
            eng.missedHazards += 1;
            const dmg = applyProtectedSatietyDamage(
              eng.satiety,
              penalty,
              now,
              eng.damageShieldUntilMs,
            );
            eng.satiety = dmg.nextSatiety;
            eng.damageShieldUntilMs = dmg.nextShieldUntilMs;
            eng.combo = 0;
            setSatiety(eng.satiety);
            setCombo(0);

            if (dmg.shielded) {
              gameAudio.playShield();
              triggerSatietyFlash('🛡️ 免扣', 'shield');
              eng.texts.push({
                x: Math.max(84, Math.min(arenaW - 84, item.x)),
                y: arenaH - 42,
                text: '🛡️ 0.5s 保护免扣!',
                color: '#0284c7',
                life: 0,
                maxLife: 0.8,
              });
            } else {
              gameAudio.playWrong();
              triggerArenaShake();
              triggerShieldGlow();
              triggerSatietyFlash(`-${penalty}%`, 'loss');
              spawnBurst(item.x, arenaH - 22, '#ef4444', 14);
              eng.texts.push({
                x: Math.max(92, Math.min(arenaW - 92, item.x)),
                y: arenaH - 42,
                text: `漏掉 ${item.label}! 饱腹 -${penalty}%`,
                color: '#dc2626',
                life: 0,
                maxLife: 1.0,
              });
            }
            if (eng.satiety <= 0) {
              renderCanvas();
              finishGame('lost');
              return;
            }
          } else {
            eng.missedFoods += 1;
            if (eng.combo > 0) {
              eng.combo = 0;
              setCombo(0);
              eng.texts.push({
                x: Math.max(82, Math.min(arenaW - 82, item.x)),
                y: arenaH - 42,
                text: '漏掉食物 · Combo中断',
                color: '#64748b',
                life: 0,
                maxLife: 0.85,
              });
            }
          }
        }
      }

      for (let i = eng.particles.length - 1; i >= 0; i--) {
        const p = eng.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          eng.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 260 * dt;
      }

      for (let i = eng.texts.length - 1; i >= 0; i--) {
        const t = eng.texts[i];
        t.life += dt;
        if (t.life >= t.maxLife) {
          eng.texts.splice(i, 1);
          continue;
        }
        t.y -= 42 * dt;
      }

      renderCanvas();

      if (now - eng.lastHudSync > 85) {
        eng.lastHudSync = now;
        setTimeLeft(remaining);
        setElapsedSec(eng.elapsed);
        setSpeedMult(currentSpeed);
      }

      if (!endless && remaining <= 0) {
        finishGame('won');
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [phase, finishGame, renderCanvas, triggerArenaShake, triggerShieldGlow, triggerSatietyFlash]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== 'playing') return;
    if (e.button === 2) {
      e.preventDefault();
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const { width: arenaW } = arenaSizeRef.current;
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    const eng = engineRef.current;
    const mode = activeModeRef.current;
    const diff = activeDiffRef.current;
    const challenge = isChallengeRules(mode);
    const penalty = getSatietyPenalty(diff);
    const nowMs = performance.now();

    for (let i = eng.items.length - 1; i >= 0; i--) {
      const item = eng.items[i];
      const dist = Math.hypot(clickX - item.x, clickY - item.y);
      if (dist <= item.radius + 22) {
        const result = evaluateItemClick(mode, item.isHazard, e.button, diff);
        if (result.kind === 'ignore') return;

        eng.items.splice(i, 1);

        if (result.kind === 'wrong_button') {
          eng.wrongClicks += 1;
          const dmg = applyProtectedSatietyDamage(
            eng.satiety,
            penalty,
            nowMs,
            eng.damageShieldUntilMs,
          );
          eng.satiety = dmg.nextSatiety;
          eng.damageShieldUntilMs = dmg.nextShieldUntilMs;
          eng.combo = 0;
          setSatiety(eng.satiety);
          setCombo(0);

          if (dmg.shielded) {
            gameAudio.playShield();
            triggerSatietyFlash('🛡️ 免扣', 'shield');
            spawnBurst(item.x, item.y, '#38bdf8', 10);
            eng.texts.push({
              x: Math.max(92, Math.min(arenaW - 92, item.x)),
              y: item.y - 6,
              text: '🛡️ 0.5s 保护免扣!',
              color: '#0284c7',
              life: 0,
              maxLife: 0.85,
            });
          } else {
            gameAudio.playWrong();
            triggerArenaShake();
            triggerShieldGlow();
            triggerSatietyFlash(`-${penalty}%`, 'loss');
            spawnBurst(item.x, item.y, '#dc2626', 16);
            eng.texts.push({
              x: Math.max(106, Math.min(arenaW - 106, item.x)),
              y: item.y - 6,
              text: getWrongButtonMessage(activeCharRef.current, item.kind, e.button, penalty),
              color: '#dc2626',
              life: 0,
              maxLife: 1.05,
            });
          }
          if (eng.satiety <= 0) {
            renderCanvas();
            finishGame('lost');
          }
          return;
        }

        const wasFull = eng.satiety >= MAX_SATIETY;
        eng.combo += 1;
        eng.maxCombo = Math.max(eng.maxCombo, eng.combo);
        const comboBonus = Math.min(25, Math.floor(eng.combo / 3) * 5);
        const basePoints = challenge ? Math.round(item.points * 1.25) : item.points;
        const gained = basePoints + comboBonus;
        eng.score += gained;

        if (result.kind === 'feed') {
          eng.correctFeeds += 1;
          const nextSat = applySatietyDelta(eng.satiety, item.satietyGain);
          eng.satiety = nextSat;
          setSatiety(nextSat);
          triggerEatPop();
          if (!wasFull && nextSat >= MAX_SATIETY) {
            gameAudio.playFullSatiety();
            triggerSatietyFlash('100% 吃饱!', 'full');
          } else {
            gameAudio.playFeed(item.satietyGain >= FEED_GAIN_SPECIAL, eng.combo);
            triggerSatietyFlash(wasFull ? '吃饱刷分!' : `+${item.satietyGain}%`, wasFull ? 'full' : 'gain');
          }
        } else {
          eng.correctSwats += 1;
          gameAudio.playSwat(eng.combo);
        }

        setScore(eng.score);
        setCombo(eng.combo);

        spawnBurst(item.x, item.y, item.border, 13);
        const feedTag =
          result.kind === 'feed'
            ? wasFull
              ? `吃饱刷分! +${gained}`
              : `${result.message} +${gained} (+${item.satietyGain}%饱腹)`
            : `${result.message} +${gained}`;

        eng.texts.push({
          x: Math.max(76, Math.min(arenaW - 76, item.x)),
          y: item.y - 6,
          text: feedTag,
          color: result.kind === 'swat' ? '#e11d48' : wasFull ? '#d97706' : '#0284c7',
          life: 0,
          maxLife: 0.78,
        });
        return;
      }
    }
  };

  const inMatch = phase === 'countdown' || phase === 'playing' || phase === 'paused';
  const activeMode = inMatch ? activeModeRef.current : selectedMode;
  const activeChar = inMatch ? activeCharRef.current : character;
  const activeDiff = inMatch ? activeDiffRef.current : difficulty;
  const activeDiffCfg = DIFFICULTY_CONFIGS[activeDiff];
  const activeProfile = CHARACTER_PROFILES[activeChar];
  const activeEndless = isEndlessMode(activeMode);
  const activeChallenge = isChallengeRules(activeMode);
  const currentMood = resolveCharacterSatietyMood(activeChar, satiety);
  const currentComboRecord = getGameRecord(gameRecords, activeMode, activeChar, activeDiff);
  const selectedComboRecord = getGameRecord(gameRecords, selectedMode, character, difficulty);
  const endlessHighHonor = activeEndless && (roundSummary?.survivedSec ?? elapsedSec) >= GAME_DURATION_SEC;

  return (
    <div
      className={`game-page theme-${activeChar} ${isShaking ? 'game-shake' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Top Arcade HUD */}
      <header className="game-hud">
        <div className="hud-chip">
          <Trophy size={14} className="accent-amber" />
          <span>
            分数 <strong>{score}</strong>
          </span>
          <small>最高 {currentComboRecord.highScore}</small>
        </div>

        <div className="hud-timer">
          {activeEndless ? (
            <>
              <span className="endless-clock">∞ {formatElapsedClock(elapsedSec)}</span>
              <div className="hud-progress-track">
                <div className="hud-progress-fill endless-fill" style={{ width: '100%' }} />
              </div>
            </>
          ) : (
            <>
              <span>⏱ {timeLeft.toFixed(1)}s</span>
              <div className="hud-progress-track">
                <div
                  className="hud-progress-fill"
                  style={{
                    width: `${((GAME_DURATION_SEC - timeLeft) / GAME_DURATION_SEC) * 100}%`,
                  }}
                />
              </div>
            </>
          )}
        </div>

        <div className="hud-badges">
          <div
            className={`speed-pill ${speedMult >= 2.3 ? 'extreme' : speedMult >= 1.6 ? 'fast' : ''}`}
            title="当前下落速度倍率（随时间提升）"
          >
            <Gauge size={12} />
            <span>{speedMult.toFixed(1)}x</span>
          </div>
          <div className={`combo-pill ${combo >= 3 ? 'hot' : ''}`}>
            <Flame size={12} />
            <span>x{combo}</span>
          </div>
          <button
            type="button"
            className="hud-icon-btn"
            onClick={handleToggleMute}
            title={muted ? '取消静音' : '静音'}
            aria-label={muted ? '取消静音' : '静音'}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          {inMatch && (
            <button
              type="button"
              className="hud-icon-btn pause-btn"
              onClick={() => (phase === 'paused' ? resumeGame() : pauseGame('manual'))}
              title={phase === 'paused' ? '继续游戏 (Esc)' : '暂停游戏 (Esc)'}
              aria-label={phase === 'paused' ? '继续游戏' : '暂停游戏'}
            >
              {phase === 'paused' ? <Play size={14} /> : <Pause size={14} />}
            </button>
          )}
        </div>
      </header>

      {/* Unified Satiety Survival & Mood Meter (0% ~ 100%) */}
      <div
        className={`satiety-bar-card tier-${currentMood.tier} ${shieldActive ? 'shielded' : ''} ${
          satietyFlash ? `flash-${satietyFlash.kind}` : ''
        }`}
      >
        <div className="satiety-bar-top">
          <span className="satiety-title">
            <Utensils size={13} />
            <span>
              {activeProfile.name}饱腹度 <strong>{satiety}%</strong>
            </span>
            {satietyFlash && (
              <span className={`satiety-delta-pill kind-${satietyFlash.kind}`}>
                {satietyFlash.text}
              </span>
            )}
            {shieldActive && !satietyFlash && (
              <span className="shield-state-tag">
                <Shield size={11} /> 0.5s 保护
              </span>
            )}
            {currentMood.isFull && !shieldActive && !satietyFlash && (
              <span className="full-state-tag">
                <Sparkles size={11} /> 吃饱状态 · 继续刷分
              </span>
            )}
          </span>
          <span className="satiety-mood-text">{currentMood.label}</span>
        </div>
        <div className="satiety-track">
          <div
            className={`satiety-fill tier-${currentMood.tier}`}
            style={{ width: `${satiety}%` }}
          />
          <span className="satiety-tick" style={{ left: '20%' }} />
          <span className="satiety-tick" style={{ left: '50%' }} />
          <span className="satiety-tick" style={{ left: '80%' }} />
        </div>
      </div>

      {/* Main 60fps Fluid Full-Window Arena */}
      <div ref={arenaContainerRef} className="game-arena">
        <canvas
          ref={canvasRef}
          className="game-canvas"
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handleCanvasPointerDown}
        />

        {/* Character Sitting at Bottom Center with Live 5-Tier Satiety Expression */}
        <div
          className={`game-luna-anchor mood-${currentMood.tier} ${eatPopping ? 'luna-eat-pop' : ''}`}
        >
          {phase === 'playing' && (
            <div className={`arena-mood-bubble tier-${currentMood.tier}`}>
              {currentMood.label}
            </div>
          )}
          <StickerImage
            id={currentMood.stickerId}
            alt={activeProfile.name}
            size="240"
            className="game-luna-sprite"
          />
        </div>

        {/* 1. Main Menu Overlay */}
        {phase === 'menu' && (
          <div className="game-overlay">
            <div className="game-card menu-card">
              <div className="menu-duo-stickers">
                <StickerImage id="H02" alt="Hina" size="240" className="game-card-sticker tiny" />
                <StickerImage id="L03" alt="露娜" size="240" className="game-card-sticker tiny" />
              </div>

              <div className="menu-title-block">
                <h1>投喂 Hina &amp; 露娜</h1>
                <p className="menu-subtitle">饱腹大作战 · 轻松解压桌面小游戏</p>
              </div>

              <div className="menu-last-config">
                <span>
                  当前档案：<strong>{CHARACTER_PROFILES[character].badge}</strong> ·{' '}
                  <strong>{getModeDisplayName(selectedMode)}</strong> ·{' '}
                  <strong>{DIFFICULTY_CONFIGS[difficulty].label}</strong>
                </span>
                <span className="menu-best-tag">
                  <Trophy size={12} /> 最高 {selectedComboRecord.highScore}
                </span>
              </div>

              <div className="menu-actions-stack">
                <button
                  type="button"
                  className="primary-btn large"
                  onClick={() => {
                    gameAudio.playClick();
                    setPhase('select');
                  }}
                >
                  <Play size={16} />
                  <span>开始游戏（选择角色 / 模式）</span>
                </button>

                <button
                  type="button"
                  className="secondary-accent-btn"
                  onClick={() => {
                    gameAudio.playClick();
                    startNewGame();
                  }}
                >
                  <Zap size={15} />
                  <span>
                    快速开局（{CHARACTER_PROFILES[character].name} · {getModeDisplayName(selectedMode)} ·{' '}
                    {DIFFICULTY_CONFIGS[difficulty].label}）
                  </span>
                </button>

                <div className="menu-secondary-grid">
                  <button
                    type="button"
                    className="ghost-card-btn"
                    onClick={() => {
                      gameAudio.playClick();
                      setActiveModal('help');
                    }}
                  >
                    <BookOpen size={14} />
                    <span>操作说明</span>
                  </button>
                  <button
                    type="button"
                    className="ghost-card-btn"
                    onClick={() => {
                      gameAudio.playClick();
                      setActiveModal('settings');
                    }}
                  >
                    <Settings size={14} />
                    <span>游戏设置</span>
                  </button>
                  <button
                    type="button"
                    className="ghost-card-btn danger"
                    onClick={() => {
                      gameAudio.playClick();
                      void closeGameWindow();
                    }}
                  >
                    <LogOut size={14} />
                    <span>退出游戏</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. Character / Mode / Difficulty Select Overlay */}
        {phase === 'select' && (
          <div className="game-overlay">
            <div className="game-card compact select-card">
              <div className="card-topbar">
                <button
                  type="button"
                  className="mini-nav-btn"
                  onClick={() => {
                    gameAudio.playClick();
                    setPhase('menu');
                  }}
                >
                  <ArrowLeft size={13} />
                  <span>主界面</span>
                </button>
                <span className="card-topbar-title">角色与模式选择</span>
                <button
                  type="button"
                  className="mini-nav-btn"
                  onClick={() => {
                    gameAudio.playClick();
                    setActiveModal('help');
                  }}
                >
                  <BookOpen size={13} />
                  <span>规则</span>
                </button>
              </div>

              <div className="ready-hero-row">
                <StickerImage
                  id={resolveCharacterSatietyMood(character, initialSatiety).stickerId}
                  alt={CHARACTER_PROFILES[character].name}
                  size="240"
                  className="game-card-sticker tiny"
                />
                <div className="ready-hero-text">
                  <h2>投喂 {CHARACTER_PROFILES[character].name}</h2>
                  <span className="ready-mood-preview">
                    {CHARACTER_PROFILES[character].badge} ·{' '}
                    {resolveCharacterSatietyMood(character, initialSatiety).label}
                  </span>
                </div>
              </div>

              <div className="setup-selectors">
                <div className="char-switch-row" role="radiogroup" aria-label="选择投喂角色">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={character === 'hina'}
                    className={`char-pill hina ${character === 'hina' ? 'active' : ''}`}
                    onClick={() => handleSelectCharacter('hina')}
                  >
                    <span>🐱 投喂 Hina</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={character === 'luna'}
                    className={`char-pill luna ${character === 'luna' ? 'active' : ''}`}
                    onClick={() => handleSelectCharacter('luna')}
                  >
                    <span>🐉 投喂 露娜</span>
                  </button>
                </div>

                <div className="mode-3-row" role="tablist" aria-label="选择游戏模式">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedMode === 'casual'}
                    className={`mode-switch-btn ${selectedMode === 'casual' ? 'active' : ''}`}
                    onClick={() => {
                      gameAudio.playClick();
                      setSelectedMode('casual');
                    }}
                  >
                    <MousePointerClick size={13} />
                    <span>休闲模式</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedMode === 'challenge'}
                    className={`mode-switch-btn challenge ${selectedMode === 'challenge' ? 'active' : ''}`}
                    onClick={() => {
                      gameAudio.playClick();
                      setSelectedMode('challenge');
                    }}
                  >
                    <Swords size={13} />
                    <span>挑战模式</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedMode === 'endless'}
                    className={`mode-switch-btn endless ${selectedMode === 'endless' ? 'active' : ''}`}
                    onClick={() => {
                      gameAudio.playClick();
                      setSelectedMode('endless');
                    }}
                  >
                    <InfinityIcon size={13} />
                    <span>无限模式</span>
                  </button>
                </div>

                <div className="diff-and-satiety-row">
                  <div className="diff-group" role="radiogroup" aria-label="选择难度">
                    {(['easy', 'normal', 'hard'] as GameDifficulty[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        role="radio"
                        aria-checked={difficulty === d}
                        className={`diff-chip diff-${d} ${difficulty === d ? 'active' : ''}`}
                        onClick={() => handleSelectDifficulty(d)}
                      >
                        {DIFFICULTY_CONFIGS[d].label}
                      </button>
                    ))}
                  </div>

                  <div className="satiety-slider-mini">
                    <label htmlFor="init-satiety-range">
                      初饱 <strong>{initialSatiety}%</strong>
                    </label>
                    <input
                      id="init-satiety-range"
                      type="range"
                      min={MIN_INITIAL_SATIETY}
                      max={MAX_INITIAL_SATIETY}
                      step={5}
                      value={initialSatiety}
                      onChange={(e) => handleInitialSatietyChange(Number(e.target.value))}
                    />
                  </div>
                </div>
              </div>

              {selectedMode === 'casual' ? (
                <div className="diet-guide-box">
                  <div className="diet-row good">
                    <span className="key-tag left">任意键</span>
                    <span>
                      投喂 <strong>🐟 小鱼干(+{FEED_GAIN_FISH}%)</strong> /{' '}
                      <strong>
                        {CHARACTER_PROFILES[character].specialFoodEmoji}{' '}
                        {CHARACTER_PROFILES[character].specialFoodLabel}(+{FEED_GAIN_SPECIAL}%)
                      </strong>
                      ，点掉 🐛/🚀/🔑
                    </span>
                  </div>
                  <div className="diet-subnote">
                    {DIFFICULTY_CONFIGS[difficulty].label}难度（漏干扰 -
                    {DIFFICULTY_CONFIGS[difficulty].penaltyPct}% · 含 0.5s 保护）· 漏食物不扣饱腹但断连击
                  </div>
                </div>
              ) : (
                <div className="diet-guide-box challenge">
                  <div className="diet-row good">
                    <span className="key-tag left">左键喂</span>
                    <span>
                      <strong>🐟 小鱼干(+{FEED_GAIN_FISH}%)</strong>、
                      <strong>
                        {CHARACTER_PROFILES[character].specialFoodEmoji}{' '}
                        {CHARACTER_PROFILES[character].specialFoodLabel}(+{FEED_GAIN_SPECIAL}%)
                      </strong>
                    </span>
                  </div>
                  <div className="diet-row bad">
                    <span className="key-tag right">右键拍</span>
                    <span>
                      <strong>
                        {CHARACTER_PROFILES[character].wrongFoodEmoji}{' '}
                        {CHARACTER_PROFILES[character].wrongFoodLabel}
                      </strong>
                      （{CHARACTER_PROFILES[character].wrongFoodReason}）、🐛/🚀/🔑
                    </span>
                  </div>
                  <div className="diet-subnote">
                    {DIFFICULTY_CONFIGS[difficulty].label}难度 · 误操作 -
                    {DIFFICULTY_CONFIGS[difficulty].penaltyPct}%（含 0.5s 保护）·{' '}
                    {selectedMode === 'endless' ? '无限时长进阶' : '60秒限时挑战'}
                  </div>
                </div>
              )}

              <div className="combo-record-banner">
                <span>
                  {getModeDisplayName(selectedMode)} · {CHARACTER_PROFILES[character].name} ·{' '}
                  {DIFFICULTY_CONFIGS[difficulty].label} 最佳：
                </span>
                <strong>{selectedComboRecord.highScore} 分</strong>
                {selectedComboRecord.bestCombo > 0 && (
                  <small>
                    连击 x{selectedComboRecord.bestCombo} · 正确率 {selectedComboRecord.bestAccuracy}%
                    {selectedMode === 'endless' && selectedComboRecord.bestSec > 0
                      ? ` · ${selectedComboRecord.bestSec}s`
                      : ''}
                  </small>
                )}
              </div>

              <button
                type="button"
                className="primary-btn large"
                onClick={() => startNewGame()}
              >
                <Play size={16} />
                <span>开始投喂！（3-2-1 倒计时）</span>
              </button>
            </div>
          </div>
        )}

        {/* 3. Opening 3-2-1-GO Countdown Overlay */}
        {phase === 'countdown' && (
          <div className="game-overlay countdown-overlay">
            <div className="countdown-stage">
              <div key={String(countdownStep)} className="countdown-number">
                {countdownStep === 'go' ? 'GO!' : countdownStep}
              </div>
              <div className="countdown-hint">
                {activeChallenge ? (
                  <>
                    <span className="key-tag left">左键喂</span> 🐟/
                    {activeProfile.specialFoodEmoji}
                    {activeProfile.specialFoodLabel} ·{' '}
                    <span className="key-tag right">右键拍</span>{' '}
                    {activeProfile.wrongFoodEmoji}
                    {activeProfile.wrongFoodLabel} &amp; 🐛/🚀/🔑
                  </>
                ) : (
                  <>
                    休闲投喂 {activeProfile.name} · 左右键皆可投喂与拍飞干扰物
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 4. Pause Overlay (Manual Esc / Button / Auto-Pause on Blur & Minimize) */}
        {phase === 'paused' && (
          <div className="game-overlay">
            <div className="game-card pause-card">
              <div className="pause-badge">
                <Pause size={16} />
                <span>{pauseReason === 'manual' ? '游戏已暂停' : '已自动暂停'}</span>
              </div>
              <p className="pause-reason-text">
                {pauseReason === 'manual'
                  ? '计时、物品掉落与饱腹度已完全冻结，随时按 Esc 继续～'
                  : '检测到切换窗口或最小化，已为你自动冻结对局，猫猫龙龙不会饿死啦～'}
              </p>

              <div className="pause-snapshot">
                <div>
                  <span>当前得分</span>
                  <strong>{score}</strong>
                </div>
                <div>
                  <span>当前饱腹</span>
                  <strong>{satiety}%</strong>
                </div>
                <div>
                  <span>{activeEndless ? '已坚持' : '剩余时间'}</span>
                  <strong>
                    {activeEndless ? formatElapsedClock(elapsedSec) : `${timeLeft.toFixed(1)}s`}
                  </strong>
                </div>
              </div>

              <div className="pause-actions">
                <button type="button" className="primary-btn large" onClick={resumeGame}>
                  <Play size={16} />
                  <span>继续游戏 (Esc)</span>
                </button>
                <button
                  type="button"
                  className="secondary-accent-btn"
                  onClick={() => {
                    gameAudio.playClick();
                    startNewGame({
                      mode: activeModeRef.current,
                      char: activeCharRef.current,
                      diff: activeDiffRef.current,
                    });
                  }}
                >
                  <RotateCcw size={14} />
                  <span>重新开始本局</span>
                </button>
                <div className="pause-exit-row">
                  <button
                    type="button"
                    className="ghost-card-btn"
                    onClick={() => {
                      gameAudio.playClick();
                      setConfirmExitTarget('select');
                    }}
                  >
                    <SlidersHorizontal size={14} />
                    <span>换角色 / 模式</span>
                  </button>
                  <button
                    type="button"
                    className="ghost-card-btn danger"
                    onClick={() => {
                      gameAudio.playClick();
                      setConfirmExitTarget('menu');
                    }}
                  >
                    <Home size={14} />
                    <span>返回主界面</span>
                  </button>
                </div>
              </div>

              <div className="pause-audio-bar">
                <button
                  type="button"
                  className="mini-nav-btn"
                  onClick={handleToggleMute}
                  title={muted ? '取消静音' : '静音'}
                >
                  {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  <span>{muted ? '已静音' : `${volume}%`}</span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={muted ? 0 : volume}
                  aria-label="音效音量"
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="mini-nav-btn"
                  onClick={() => {
                    gameAudio.playClick();
                    setActiveModal('help');
                  }}
                >
                  <BookOpen size={13} />
                  <span>说明</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 5. Settlement Overlay (Won / Lost) */}
        {(phase === 'won' || phase === 'lost') && roundSummary && (
          <div className="game-overlay">
            <div className={`game-card compact ${phase === 'won' ? 'victory' : 'defeat'}`}>
              {phase === 'won' || endlessHighHonor ? (
                <div className="result-stickers-row">
                  <StickerImage
                    id={activeProfile.victoryStickers[0]}
                    alt={activeProfile.name}
                    size="240"
                    className="game-card-sticker tiny"
                  />
                  <StickerImage
                    id={activeProfile.victoryStickers[1]}
                    alt="好耶！"
                    size="240"
                    className="game-card-sticker tiny"
                  />
                </div>
              ) : (
                <StickerImage
                  id="T12"
                  alt="全军覆没"
                  size="240"
                  className="game-card-sticker tiny"
                />
              )}

              <h2>
                {phase === 'won' ? (
                  `${activeProfile.name}${roundSummary.endSatiety >= MAX_SATIETY ? '吃饱饱 · 完美通关！' : '投喂成功 · 好耶！'}`
                ) : activeEndless ? (
                  endlessHighHonor ? (
                    `∞ 无限投喂 ${activeProfile.name} · 战果辉煌！`
                  ) : (
                    <>
                      <ShieldAlert size={18} /> 饱腹度归零 · 无限挑战结束
                    </>
                  )
                ) : (
                  <>
                    <ShieldAlert size={18} /> {activeProfile.name}饿扁了 · 饱腹度归零
                  </>
                )}
              </h2>

              <div className="result-meta-line">
                <span>
                  {getModeDisplayName(activeMode)} · {activeProfile.name} · {activeDiffCfg.label}
                </span>
                {roundSummary.isNewRecord ? (
                  <span className="new-record-badge">🏆 新纪录！</span>
                ) : (
                  <span className="best-compare-tag">
                    本档最高 {Math.max(roundSummary.prevBestScore, roundSummary.score)}
                  </span>
                )}
              </div>

              <div className="result-stats grid-2x2">
                <div>
                  <span>最终得分</span>
                  <strong>{roundSummary.score}</strong>
                  <small>峰值 {roundSummary.peakSpeedMult.toFixed(1)}x 速</small>
                </div>
                <div>
                  <span>最高连击</span>
                  <strong>x{roundSummary.maxCombo}</strong>
                  <small>结束饱腹 {roundSummary.endSatiety}%</small>
                </div>
                <div>
                  <span>操作正确率</span>
                  <strong>{roundSummary.accuracyPct}%</strong>
                  <small>
                    正 {roundSummary.correctCount} / 误 {roundSummary.mistakeCount}
                  </small>
                </div>
                <div>
                  <span>生存时间</span>
                  <strong>
                    {activeEndless
                      ? formatElapsedClock(roundSummary.survivedSec)
                      : `${roundSummary.survivedSec.toFixed(1)}s`}
                  </strong>
                  <small>漏食物 {roundSummary.missedFoods} 次</small>
                </div>
              </div>

              <div className="result-actions">
                <button
                  type="button"
                  className="primary-btn large"
                  onClick={() =>
                    startNewGame({
                      mode: activeMode,
                      char: activeChar,
                      diff: activeDiff,
                    })
                  }
                >
                  <RotateCcw size={15} />
                  <span>再来一局</span>
                </button>
                <div className="result-secondary-row">
                  <button
                    type="button"
                    className="ghost-card-btn"
                    onClick={() => leaveMatchTo('select')}
                  >
                    <SlidersHorizontal size={14} />
                    <span>重玩（换角色 / 模式）</span>
                  </button>
                  <button
                    type="button"
                    className="ghost-card-btn"
                    onClick={() => leaveMatchTo('menu')}
                  >
                    <Home size={14} />
                    <span>返回主界面</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Secondary Confirmation Dialog for Leaving Active Match */}
        {confirmExitTarget && (
          <div className="game-modal-backdrop" role="dialog" aria-modal="true" aria-label="确认离开对局">
            <div className="game-modal-card confirm-card">
              <h3>确认放弃当前对局？</h3>
              <p>
                {confirmExitTarget === 'menu'
                  ? '本局投喂进度尚未结算，返回主界面后当前得分和连击不会计入存档。'
                  : '本局投喂进度尚未结算，切换角色或模式后将结束当前对局。'}
              </p>
              <div className="confirm-actions">
                <button
                  type="button"
                  className="ghost-card-btn"
                  onClick={() => {
                    gameAudio.playClick();
                    setConfirmExitTarget(null);
                  }}
                >
                  留在本局
                </button>
                <button
                  type="button"
                  className="danger-solid-btn"
                  onClick={() => leaveMatchTo(confirmExitTarget)}
                >
                  确认离开
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Help / How to Play Modal */}
        {activeModal === 'help' && (
          <div className="game-modal-backdrop" role="dialog" aria-modal="true" aria-label="操作说明">
            <div className="game-modal-card help-modal">
              <div className="modal-header">
                <h3>
                  <BookOpen size={16} /> 操作与规则说明
                </h3>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => {
                    gameAudio.playClick();
                    setActiveModal('none');
                  }}
                  aria-label="关闭说明"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="help-sections">
                <section className="help-block">
                  <h4>🖱️ 鼠标左右键操作</h4>
                  <ul>
                    <li>
                      <strong>休闲模式（60秒）</strong>：左右键皆可，点食物直接投喂，点干扰物直接拍飞，轻松享受。
                    </li>
                    <li>
                      <strong>挑战模式（60秒） / 无限模式</strong>：
                      <span className="key-tag left">左键</span> 投喂美食，
                      <span className="key-tag right">右键</span> 拍飞干扰物，点错键会扣饱腹并断连击！
                    </li>
                  </ul>
                </section>

                <section className="help-block">
                  <h4>🍱 角色专属食谱判定（挑战 / 无限必看）</h4>
                  <div className="help-diet-grid">
                    <div className="help-diet-col hina">
                      <strong>🐱 投喂 Hina</strong>
                      <span>✅ 左键吃：🐟 小鱼干(+8%)、🥫 猫罐头(+12%)</span>
                      <span>❌ 右键拍：💎 算力宝石(龙粮啃不动)、🐛/🚀/🔑</span>
                    </div>
                    <div className="help-diet-col luna">
                      <strong>🐉 投喂 露娜</strong>
                      <span>✅ 左键吃：🐟 小鱼干(+8%)、💎 算力宝石(+12%)</span>
                      <span>❌ 右键拍：🥫 猫罐头(猫粮不吃)、🐛/🚀/🔑</span>
                    </div>
                  </div>
                </section>

                <section className="help-block">
                  <h4>📊 饱腹度与保底机制</h4>
                  <ul>
                    <li>初始饱腹默认 <strong>30%</strong>（可调 10%–50%）；上限 <strong>100%</strong> 吃饱不溢出，可继续刷分；降到 <strong>0%</strong> 失败。</li>
                    <li>漏掉食物 <strong>不扣饱腹</strong>，但会中断 Combo；漏掉干扰物或点错键扣 <strong>10%/12%/15%</strong>（简单/普通/困难），触发后带 <strong>0.5 秒连扣保护</strong>。</li>
                    <li>按 <strong>Esc</strong> 随时暂停/继续；<strong>切换窗口或最小化</strong>自动冻结对局，放心摸鱼不怕饿死！</li>
                  </ul>
                </section>
              </div>

              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  gameAudio.playClick();
                  setActiveModal('none');
                }}
              >
                我知道啦
              </button>
            </div>
          </div>
        )}

        {/* Game Settings Modal */}
        {activeModal === 'settings' && (
          <div className="game-modal-backdrop" role="dialog" aria-modal="true" aria-label="游戏设置">
            <div className="game-modal-card settings-modal">
              <div className="modal-header">
                <h3>
                  <Settings size={16} /> 游戏设置
                </h3>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => {
                    gameAudio.playClick();
                    setActiveModal('none');
                  }}
                  aria-label="关闭设置"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="settings-list">
                <div className="setting-row">
                  <div className="setting-label">
                    <strong>音效音量</strong>
                    <span>{muted ? '已静音' : `${volume}%`}</span>
                  </div>
                  <div className="setting-audio-controls">
                    <button
                      type="button"
                      className={`mini-nav-btn ${muted ? 'active-muted' : ''}`}
                      onClick={handleToggleMute}
                    >
                      {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                      <span>{muted ? '取消静音' : '静音'}</span>
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={muted ? 0 : volume}
                      onChange={(e) => handleVolumeChange(Number(e.target.value))}
                    />
                    <button
                      type="button"
                      className="mini-nav-btn"
                      onClick={() => gameAudio.playFeed(true, 4)}
                    >
                      试听
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-label">
                    <strong>初始饱腹度</strong>
                    <span>{initialSatiety}%（10% ~ 50%）</span>
                  </div>
                  <input
                    type="range"
                    min={MIN_INITIAL_SATIETY}
                    max={MAX_INITIAL_SATIETY}
                    step={5}
                    value={initialSatiety}
                    onChange={(e) => handleInitialSatietyChange(Number(e.target.value))}
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-label">
                    <strong>默认难度</strong>
                    <span>失误扣 {DIFFICULTY_CONFIGS[difficulty].penaltyPct}% 饱腹</span>
                  </div>
                  <div className="diff-group">
                    {(['easy', 'normal', 'hard'] as GameDifficulty[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`diff-chip diff-${d} ${difficulty === d ? 'active' : ''}`}
                        onClick={() => handleSelectDifficulty(d)}
                      >
                        {DIFFICULTY_CONFIGS[d].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-label">
                    <strong>默认角色</strong>
                    <span>{CHARACTER_PROFILES[character].badge}</span>
                  </div>
                  <div className="char-switch-row compact-pair">
                    <button
                      type="button"
                      className={`char-pill hina ${character === 'hina' ? 'active' : ''}`}
                      onClick={() => handleSelectCharacter('hina')}
                    >
                      🐱 Hina
                    </button>
                    <button
                      type="button"
                      className={`char-pill luna ${character === 'luna' ? 'active' : ''}`}
                      onClick={() => handleSelectCharacter('luna')}
                    >
                      🐉 露娜
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-label">
                    <strong>窗口尺寸记忆</strong>
                    <span>
                      当前已记忆 {savedWindowSize.w} × {savedWindowSize.h}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="mini-nav-btn"
                    onClick={handleResetWindowSize}
                  >
                    <RotateCcw size={12} />
                    <span>恢复默认 (640×740)</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  gameAudio.playClick();
                  setActiveModal('none');
                }}
              >
                完成并保存
              </button>
            </div>
          </div>
        )}
      </div>

      <footer className="game-footer">
        {activeChallenge
          ? `左键喂 🐟/${activeProfile.specialFoodEmoji}${activeProfile.specialFoodLabel} · 右键拍 ${activeProfile.wrongFoodEmoji}${activeProfile.wrongFoodLabel} 及 🐛/🚀/🔑 · Esc 暂停 · 切窗自动暂停`
          : `休闲模式：左右键皆可投喂 ${activeProfile.name}（🐟/${activeProfile.specialFoodEmoji}）与拍飞干扰物 · Esc 暂停 · 切窗自动暂停`}
      </footer>
    </div>
  );
}
