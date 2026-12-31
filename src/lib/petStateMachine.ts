import type { BridgeSnapshot, PetPresentation } from '../types/companion';

export const IDLE_STICKER_POOL = ['H01', 'H05', 'L01', 'HL08'] as const;
export const PAT_STICKER_POOL = ['H04', 'RH05'] as const;

export const DONE_CELEBRATE_DURATION_MS = 8500;
export const COOLDOWN_RECOVERED_DURATION_MS = 10000;

export interface PetStateInputs {
  nowMs: number;
  idleStickerId: string;
  patActiveUntilMs: number;
  patStickerId: string;
  bridge: BridgeSnapshot | null;
  lunaCooldownUntilMs: number | null;
  cooldownRecoveredUntilMs: number;
}

export function formatRemainingDuration(remainingMs: number): string {
  const clamped = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Pure priority resolver for the desktop pet's current mood, sprite ID,
 * speech bubble, tooltip, and GPU particle style.
 */
export function resolvePetPresentation(inputs: PetStateInputs): PetPresentation {
  const {
    nowMs,
    idleStickerId,
    patActiveUntilMs,
    patStickerId,
    bridge,
    lunaCooldownUntilMs,
    cooldownRecoveredUntilMs,
  } = inputs;

  // 1. Direct user head-pat feedback (short burst)
  if (nowMs < patActiveUntilMs) {
    const label = patStickerId === 'RH05' ? '再摸五分钟喵~' : '贴贴！喵呜~';
    return {
      mood: 'pat',
      stickerId: patStickerId,
      bubbleText: label,
      bubbleAction: null,
      tooltip: '摸头互动中 · 右键打开快捷菜单',
      particleStyle: 'hearts',
    };
  }

  // 2. Unread Luna letter in l-inbox.md (strictly read-only alert until clicked)
  if (bridge?.lInboxUnread) {
    return {
      mood: 'inbox_alert',
      stickerId: 'H07',
      bubbleText: '露娜来信了 (/l)',
      bubbleAction: 'dismiss_inbox',
      tooltip: '检测到 l-inbox.md 更新（点击气泡消掉提醒）',
      particleStyle: 'none',
    };
  }

  // 3. Bridge state.json == running
  if (bridge?.stateStatus === 'running') {
    const taskHint = bridge.taskId ? `任务运行中：${bridge.taskId}` : '桥接任务执行中…';
    return {
      mood: 'running',
      stickerId: 'H13',
      bubbleText: 'CPU烧了！处理中…',
      bubbleAction: null,
      tooltip: `${taskHint}（只读监听）`,
      particleStyle: 'smoke',
    };
  }

  // 4. Bridge state.json just transitioned to done
  if (
    bridge?.justFinishedAtMs != null &&
    nowMs - bridge.justFinishedAtMs >= 0 &&
    nowMs - bridge.justFinishedAtMs < DONE_CELEBRATE_DURATION_MS
  ) {
    return {
      mood: 'done_celebrate',
      stickerId: 'H06',
      bubbleText: '本喵厉害吧！任务完成~',
      bubbleAction: null,
      tooltip: '桥接任务已进入 done 状态',
      particleStyle: 'confetti',
    };
  }

  // 5. Luna 3h cooldown just hit zero -> full recovery celebration!
  if (nowMs < cooldownRecoveredUntilMs) {
    return {
      mood: 'cooldown_recovered',
      stickerId: 'L12',
      bubbleText: '满血复活！露娜上线~',
      bubbleAction: null,
      tooltip: '露娜 3h 冷却计时已归零',
      particleStyle: 'confetti',
    };
  }

  // 6. Active Luna 3h cooldown countdown
  if (lunaCooldownUntilMs != null && lunaCooldownUntilMs > nowMs) {
    const remaining = formatRemainingDuration(lunaCooldownUntilMs - nowMs);
    return {
      mood: 'cooldown_sleepy',
      stickerId: 'L11',
      bubbleText: null,
      bubbleAction: null,
      tooltip: `露娜冷却回血中 · 剩余 ${remaining}`,
      particleStyle: 'none',
    };
  }

  // 7. Default idle breathing
  return {
    mood: 'idle',
    stickerId: idleStickerId,
    bubbleText: null,
    bubbleAction: null,
    tooltip: '左键摸头 · 按住拖拽 · 右键菜单',
    particleStyle: 'none',
  };
}
