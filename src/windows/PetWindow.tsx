import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Gamepad2, EyeOff, Power, Settings, Smile, Timer, X } from 'lucide-react';

import { StickerImage } from '../components/StickerImage';
import {
  COOLDOWN_RECOVERED_DURATION_MS,
  IDLE_STICKER_POOL,
  PAT_STICKER_POOL,
  formatRemainingDuration,
  resolvePetPresentation,
} from '../lib/petStateMachine';
import {
  clearLunaCooldown,
  dismissLInboxAlert,
  getAppConfig,
  getBridgeSnapshot,
  isTauriRuntime,
  openGameWindow,
  openPickerWindow,
  openSettingsWindow,
  quitApp,
  savePetPosition,
  setPetVisible,
  startNativeWindowDrag,
  startOrResetLunaCooldown,
  subscribeBridgeUpdates,
  subscribeConfigUpdates,
  subscribePetVisibility,
} from '../lib/tauriBridge';
import type { AppConfig, BridgeSnapshot } from '../types/companion';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'heart' | 'star' | 'smoke' | 'confetti';
  color: string;
  rotation: number;
  vRot: number;
}

const CANVAS_W = 240;
const CANVAS_H = 280;

export function PetWindow() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [bridge, setBridge] = useState<BridgeSnapshot | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isVisible, setIsVisible] = useState(true);
  const [isHovered, setIsHovered] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const [idleIndex, setIdleIndex] = useState(0);
  const [patActiveUntilMs, setPatActiveUntilMs] = useState(0);
  const [patStickerId, setPatStickerId] = useState<string>(PAT_STICKER_POOL[0]);
  const [cooldownRecoveredUntilMs, setCooldownRecoveredUntilMs] = useState(0);

  // Brief cross-fade outgoing sprite (unmounted after 220ms to guarantee 1-sprite residency)
  const [fadingOutId, setFadingOutId] = useState<string | null>(null);
  const prevStickerRef = useRef<string>('H01');

  // Preview-mode local drag offset (Tauri mode moves the OS window natively)
  const [previewOffset, setPreviewOffset] = useState({ x: 0, y: 0 });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const canvasDirtyRef = useRef(false);
  const rafIdRef = useRef(0);
  const kickLoopRef = useRef<() => void>(() => {});

  // Spring physics refs (kept out of React state for zero re-render 60fps animation)
  const physicsRef = useRef({
    scaleX: 1,
    scaleY: 1,
    vScaleX: 0,
    vScaleY: 0,
    tiltDeg: 0,
    vTilt: 0,
    tiltTarget: 0,
    jumpY: 0,
    vJumpY: 0,
    smokeTimer: 0,
    doneJumpPhase: 0,
  });

  const dragMetaRef = useRef({
    pointerDown: false,
    didDrag: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastMoveX: 0,
  });

  const prevCooldownActiveRef = useRef(false);

  // Load initial config & bridge snapshot + subscribe to live events
  useEffect(() => {
    let active = true;
    const unlisteners: Array<() => void> = [];

    void (async () => {
      const [cfg, snap] = await Promise.all([getAppConfig(), getBridgeSnapshot()]);
      if (!active) return;
      setConfig(cfg);
      setBridge(snap);
      setIsVisible(cfg.petVisible);

      unlisteners.push(await subscribeConfigUpdates((next) => setConfig(next)));
      unlisteners.push(await subscribeBridgeUpdates((next) => setBridge(next)));
      unlisteners.push(await subscribePetVisibility((vis) => setIsVisible(vis)));

      // Track OS window move velocity in Tauri for drag-tilt + debounced position persistence
      if (isTauriRuntime()) {
        let saveTimer: number | null = null;
        let prevPosX: number | null = null;
        let prevMoveTime = performance.now();

        const unlistenMoved = await getCurrentWindow().onMoved(({ payload }) => {
          const now = performance.now();
          if (prevPosX !== null && now - prevMoveTime < 120) {
            const dx = payload.x - prevPosX;
            physicsRef.current.tiltTarget = Math.max(-16, Math.min(16, dx * 0.65));
            kickLoopRef.current();
          }
          prevPosX = payload.x;
          prevMoveTime = now;

          if (saveTimer !== null) {
            window.clearTimeout(saveTimer);
          }
          saveTimer = window.setTimeout(() => {
            physicsRef.current.tiltTarget = 0;
            kickLoopRef.current();
            void savePetPosition(payload.x, payload.y);
          }, 260);
        });
        unlisteners.push(() => {
          if (saveTimer !== null) window.clearTimeout(saveTimer);
          unlistenMoved();
        });
      }
    })();

    return () => {
      active = false;
      for (const fn of unlisteners) fn();
    };
  }, []);

  // Rotate idle sticker every 3.5 minutes
  useEffect(() => {
    if (!isVisible) return;
    const id = window.setInterval(() => {
      setIdleIndex((prev) => {
        const next = (prev + 1 + Math.floor(Math.random() * (IDLE_STICKER_POOL.length - 1))) % IDLE_STICKER_POOL.length;
        return next;
      });
    }, 210_000);
    return () => window.clearInterval(id);
  }, [isVisible]);

  // 1-second clock tick for cooldown countdown & timed celebrations
  useEffect(() => {
    if (!isVisible) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isVisible]);

  // Detect Luna 3h cooldown reaching zero -> trigger L12 "满血复活"
  useEffect(() => {
    const until = config?.lunaCooldownUntilMs ?? null;
    const isCurrentlyCooling = until !== null && until > nowMs;
    if (prevCooldownActiveRef.current && !isCurrentlyCooling && until !== null && until <= nowMs) {
      setCooldownRecoveredUntilMs(Date.now() + COOLDOWN_RECOVERED_DURATION_MS);
      void clearLunaCooldown();
    }
    prevCooldownActiveRef.current = isCurrentlyCooling;
  }, [config?.lunaCooldownUntilMs, nowMs]);

  const presentation = useMemo(
    () =>
      resolvePetPresentation({
        nowMs,
        idleStickerId: IDLE_STICKER_POOL[idleIndex],
        patActiveUntilMs,
        patStickerId,
        bridge,
        lunaCooldownUntilMs: config?.lunaCooldownUntilMs ?? null,
        cooldownRecoveredUntilMs,
      }),
    [
      nowMs,
      idleIndex,
      patActiveUntilMs,
      patStickerId,
      bridge,
      config?.lunaCooldownUntilMs,
      cooldownRecoveredUntilMs,
    ],
  );

  const moodRef = useRef(presentation.mood);
  useEffect(() => {
    moodRef.current = presentation.mood;
  }, [presentation.mood]);

  const spawnBurstParticles = useCallback(
    (style: 'hearts' | 'confetti' | 'smoke', originX = 120, originY = 120) => {
      const list = particlesRef.current;
      if (style === 'smoke') {
        if (list.length > 26) return;
        list.push({
          x: originX + (Math.random() - 0.5) * 34,
          y: originY - 38 + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 18,
          vy: -26 - Math.random() * 24,
          size: 7 + Math.random() * 8,
          alpha: 0.72,
          life: 0,
          maxLife: 0.9 + Math.random() * 0.45,
          kind: 'smoke',
          color: '#cbd5e1',
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 1.6,
        });
        return;
      }

      const count = style === 'confetti' ? 14 : 9;
      const palette =
        style === 'hearts'
          ? ['#ff6b9d', '#ff9ecd', '#ffd166', '#ffb4a2']
          : ['#ff7eb6', '#72efdd', '#ffd166', '#a78bfa', '#60a5fa'];

      for (let i = 0; i < count; i++) {
        if (list.length > 48) break;
        const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
        const speed = 55 + Math.random() * 85;
        list.push({
          x: originX + (Math.random() - 0.5) * 26,
          y: originY - 12 + (Math.random() - 0.5) * 14,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 20,
          size: style === 'hearts' ? 8 + Math.random() * 5 : 6 + Math.random() * 5,
          alpha: 1,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.45,
          kind: style === 'hearts' ? (i % 2 === 0 ? 'heart' : 'star') : 'confetti',
          color: palette[i % palette.length],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 6,
        });
      }
    },
    [],
  );

  // Brief 220ms cross-fade on sprite swap, then immediately unmount previous image
  useEffect(() => {
    const prev = prevStickerRef.current;
    if (prev !== presentation.stickerId) {
      setFadingOutId(prev);
      prevStickerRef.current = presentation.stickerId;
      // Trigger celebratory burst on done / cooldown recovery
      if (
        presentation.mood === 'done_celebrate' ||
        presentation.mood === 'cooldown_recovered'
      ) {
        spawnBurstParticles('confetti', 120, 125);
        physicsRef.current.doneJumpPhase = 1;
      }
      const timer = window.setTimeout(() => {
        setFadingOutId(null);
      }, 220);
      return () => window.clearTimeout(timer);
    }
  }, [presentation.stickerId, presentation.mood, spawnBurstParticles]);

  // On-demand 60fps spring physics & Canvas particle loop:
  // Steady moods (idle/sleepy/peek/jump/jitter) run purely on GPU CSS compositor keyframes (0 JS wakeups).
  // This RAF loop wakes only for spring impulses (pat/drag), active particles, or running smoke, and auto-sleeps when settled.
  useEffect(() => {
    if (!isVisible) {
      if (rafIdRef.current !== 0) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      return;
    }

    let lastTime = performance.now();
    let paused = document.hidden;

    const drawParticles = (dt: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const list = particlesRef.current;
      if (list.length === 0) {
        if (canvasDirtyRef.current) {
          const ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, CANVAS_W, CANVAS_H);
          canvasDirtyRef.current = false;
        }
        return;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvasDirtyRef.current = true;
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          list.splice(i, 1);
          continue;
        }
        const progress = p.life / p.maxLife;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind !== 'smoke') {
          p.vy += 180 * dt;
        } else {
          p.size += 10 * dt;
        }
        p.rotation += p.vRot * dt;
        const alpha = p.alpha * (1 - progress);

        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;

        if (p.kind === 'smoke') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'heart') {
          const s = p.size * 0.45;
          ctx.beginPath();
          ctx.moveTo(0, s);
          ctx.bezierCurveTo(-s * 1.4, -s * 0.2, -s * 0.7, -s * 1.4, 0, -s * 0.4);
          ctx.bezierCurveTo(s * 0.7, -s * 1.4, s * 1.4, -s * 0.2, 0, s);
          ctx.fill();
        } else if (p.kind === 'star') {
          const spikes = 5;
          const outer = p.size * 0.55;
          const inner = outer * 0.45;
          ctx.beginPath();
          for (let j = 0; j < spikes * 2; j++) {
            const rad = j % 2 === 0 ? outer : inner;
            const a = (j * Math.PI) / spikes - Math.PI / 2;
            if (j === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
            else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
          }
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(-p.size * 0.5, -p.size * 0.3, p.size, p.size * 0.6);
        }
        ctx.restore();
      }
    };

    const tick = (now: number) => {
      if (paused) {
        rafIdRef.current = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const ph = physicsRef.current;
      const mood = moodRef.current;

      const kScale = 190;
      const dScale = 14;
      ph.vScaleX += ((1 - ph.scaleX) * kScale - ph.vScaleX * dScale) * dt;
      ph.vScaleY += ((1 - ph.scaleY) * kScale - ph.vScaleY * dScale) * dt;
      ph.scaleX += ph.vScaleX * dt;
      ph.scaleY += ph.vScaleY * dt;

      const kTilt = 140;
      const dTilt = 12;
      ph.vTilt += ((ph.tiltTarget - ph.tiltDeg) * kTilt - ph.vTilt * dTilt) * dt;
      ph.tiltDeg += ph.vTilt * dt;

      if (mood === 'running') {
        ph.smokeTimer += dt;
        if (ph.smokeTimer > 0.18) {
          ph.smokeTimer = 0;
          spawnBurstParticles('smoke', 120, 102);
        }
      }

      drawParticles(dt);

      const springSettled =
        Math.abs(1 - ph.scaleX) < 0.0015 &&
        Math.abs(1 - ph.scaleY) < 0.0015 &&
        Math.abs(ph.vScaleX) < 0.005 &&
        Math.abs(ph.vScaleY) < 0.005 &&
        Math.abs(ph.tiltTarget - ph.tiltDeg) < 0.06 &&
        Math.abs(ph.vTilt) < 0.06;

      if (stageRef.current) {
        if (springSettled && ph.tiltTarget === 0) {
          ph.scaleX = 1;
          ph.scaleY = 1;
          ph.vScaleX = 0;
          ph.vScaleY = 0;
          ph.tiltDeg = 0;
          ph.vTilt = 0;
          stageRef.current.style.transform = '';
        } else {
          stageRef.current.style.transform = `scale(${ph.scaleX.toFixed(4)}, ${ph.scaleY.toFixed(4)}) rotate(${ph.tiltDeg.toFixed(2)}deg)`;
        }
      }

      const needsNextFrame =
        !springSettled ||
        ph.tiltTarget !== 0 ||
        particlesRef.current.length > 0 ||
        canvasDirtyRef.current ||
        mood === 'running';

      if (needsNextFrame) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = 0;
      }
    };

    const kick = () => {
      if (paused || rafIdRef.current !== 0) return;
      lastTime = performance.now();
      rafIdRef.current = window.requestAnimationFrame(tick);
    };
    kickLoopRef.current = kick;

    const handleVisibilityChange = () => {
      paused = document.hidden;
      if (!paused) {
        kick();
      } else if (rafIdRef.current !== 0) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (moodRef.current === 'running' || particlesRef.current.length > 0) {
      kick();
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (rafIdRef.current !== 0) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, [isVisible, spawnBurstParticles]);

  // Wake RAF loop automatically when entering smoke/confetti moods
  useEffect(() => {
    if (
      presentation.mood === 'running' ||
      presentation.mood === 'done_celebrate' ||
      presentation.mood === 'cooldown_recovered'
    ) {
      kickLoopRef.current();
    }
  }, [presentation.mood]);

  const triggerHeadPat = useCallback(() => {
    const nextId = PAT_STICKER_POOL[Math.floor(Math.random() * PAT_STICKER_POOL.length)];
    setPatStickerId(nextId);
    setPatActiveUntilMs(Date.now() + 2800);
    setNowMs(Date.now());

    // Q-elastic squash & rebound impulse
    const ph = physicsRef.current;
    ph.scaleX = 1.2;
    ph.scaleY = 0.82;
    ph.vScaleX = -0.6;
    ph.vScaleY = 0.85;
    spawnBurstParticles('hearts', 120, 126);
    kickLoopRef.current();
  }, [spawnBurstParticles]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setMenuOpen(false);
    dragMetaRef.current = {
      pointerDown: true,
      didDrag: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastMoveX: e.clientX,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const meta = dragMetaRef.current;
    if (!meta.pointerDown) return;

    const totalDx = e.clientX - meta.startX;
    const totalDy = e.clientY - meta.startY;
    if (!meta.didDrag && Math.hypot(totalDx, totalDy) > 5) {
      meta.didDrag = true;
      if (isTauriRuntime()) {
        meta.pointerDown = false;
        void startNativeWindowDrag();
        return;
      }
    }

    if (meta.didDrag && !isTauriRuntime()) {
      const stepDx = e.clientX - meta.lastX;
      const stepDy = e.clientY - meta.lastY;
      meta.lastX = e.clientX;
      meta.lastY = e.clientY;
      physicsRef.current.tiltTarget = Math.max(-16, Math.min(16, stepDx * 1.1));
      kickLoopRef.current();
      setPreviewOffset((prev) => ({ x: prev.x + stepDx, y: prev.y + stepDy }));
    }
  };

  const handlePointerUp = () => {
    const meta = dragMetaRef.current;
    if (!meta.pointerDown) return;
    meta.pointerDown = false;
    physicsRef.current.tiltTarget = 0;
    kickLoopRef.current();

    if (!meta.didDrag) {
      triggerHeadPat();
    }
  };

  const handleBubbleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (presentation.bubbleAction === 'dismiss_inbox') {
      void dismissLInboxAlert();
    }
  };

  const remainingCooldownText =
    config?.lunaCooldownUntilMs && config.lunaCooldownUntilMs > nowMs
      ? formatRemainingDuration(config.lunaCooldownUntilMs - nowMs)
      : null;

  return (
    <div
      className="pet-root"
      style={
        !isTauriRuntime()
          ? { transform: `translate3d(${previewOffset.x}px, ${previewOffset.y}px, 0)` }
          : undefined
      }
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen((prev) => !prev);
      }}
    >
      {/* Lightweight 60fps Canvas micro-particles */}
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        className="pet-particle-canvas"
      />

      {/* Floating speech bubble or Luna cooldown hover badge */}
      {presentation.bubbleText ? (
        <button
          type="button"
          className={`pet-bubble ${
            presentation.bubbleAction === 'dismiss_inbox' ? 'pet-bubble-alert' : ''
          }`}
          onClick={handleBubbleClick}
          title={presentation.tooltip}
        >
          <span>{presentation.bubbleText}</span>
          {presentation.bubbleAction === 'dismiss_inbox' && (
            <X size={12} className="pet-bubble-close" />
          )}
        </button>
      ) : remainingCooldownText && isHovered ? (
        <div className="pet-cooldown-pill">
          <Timer size={12} />
          <span>露娜冷却剩余 {remainingCooldownText}</span>
        </div>
      ) : null}

      {/* Main GPU-animated Pet Stage (max 1 resident sprite; brief 220ms fade layer) */}
      <div
        className="pet-hit-area"
        title={presentation.tooltip}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className={`pet-mood-stage mood-${presentation.mood} ${isVisible ? '' : 'pet-paused'}`}>
          <div ref={stageRef} className="pet-sprite-stage">
            {fadingOutId && (
              <StickerImage
                id={fadingOutId}
                alt="切换过渡"
                size={config?.petResolution ?? '240'}
                className="pet-sprite pet-sprite-fadeout"
              />
            )}
            <StickerImage
              id={presentation.stickerId}
              alt={presentation.stickerId}
              size={config?.petResolution ?? '240'}
              className="pet-sprite"
            />
          </div>
        </div>
      </div>

      {/* Compact Right-Click Context Menu */}
      {menuOpen && (
        <div
          className="pet-context-menu"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              void openPickerWindow();
            }}
          >
            <Smile size={14} />
            <span>表情包速发</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              void openGameWindow();
            }}
          >
            <Gamepad2 size={14} />
            <span>投喂 Hina &amp; 露娜</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              void startOrResetLunaCooldown();
            }}
          >
            <Timer size={14} />
            <span>{remainingCooldownText ? '重置露娜 3h 冷却' : '开启露娜 3h 冷却'}</span>
          </button>
          {remainingCooldownText && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void clearLunaCooldown();
              }}
            >
              <X size={14} />
              <span>提前结束冷却</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              void openSettingsWindow();
            }}
          >
            <Settings size={14} />
            <span>快捷键设置</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              void setPetVisible(false);
            }}
          >
            <EyeOff size={14} />
            <span>隐藏桌宠</span>
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              setMenuOpen(false);
              void quitApp();
            }}
          >
            <Power size={14} />
            <span>退出伴侣</span>
          </button>
        </div>
      )}
    </div>
  );
}
