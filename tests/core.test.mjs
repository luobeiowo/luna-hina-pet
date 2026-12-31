import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { filterStickers, getShortcutWarning } from '../src/lib/stickerSearch.ts';
import {
  formatRemainingDuration,
  resolvePetPresentation,
} from '../src/lib/petStateMachine.ts';
import {
  DEFAULT_GAME_VOLUME,
  DEFAULT_INITIAL_SATIETY,
  FEED_GAIN_FISH,
  FEED_GAIN_SPECIAL,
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
  getSatietyPenalty,
  getWrongButtonMessage,
  isItemHazardForCharacter,
  makeGameRecordKey,
  remapItemOnArenaResize,
  resolveCharacterSatietyMood,
} from '../src/lib/gameRules.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

test('stickers.json has 72 valid entries and matching 240/512 PNG files', () => {
  const jsonPath = path.join(ROOT, 'assets', 'stickers', 'stickers.json');
  const raw = fs.readFileSync(jsonPath, 'utf8');
  const items = JSON.parse(raw);

  assert.equal(items.length, 72, 'Expected exactly 72 stickers in stickers.json');

  const requiredIds = ['H01', 'H04', 'H05', 'H06', 'H07', 'H13', 'L01', 'L11', 'L12', 'HL08', 'RH05', 'T05', 'T12'];
  const idSet = new Set(items.map((x) => x.id));
  for (const id of requiredIds) {
    assert.ok(idSet.has(id), `Required sticker ${id} missing from stickers.json`);
    assert.ok(
      fs.existsSync(path.join(ROOT, 'assets', 'stickers', '240', `${id}.png`)),
      `240/${id}.png should exist`,
    );
    assert.ok(
      fs.existsSync(path.join(ROOT, 'assets', 'stickers', '512', `${id}.png`)),
      `512/${id}.png should exist`,
    );
  }
});

test('Rust bridge_watcher.rs strictly contains zero write operations to bridge directory', () => {
  const watcherPath = path.join(ROOT, 'src-tauri', 'src', 'bridge_watcher.rs');
  const src = fs.readFileSync(watcherPath, 'utf8');

  const forbiddenWritePatterns = [
    'fs::write',
    'OpenOptions',
    'File::create',
    'remove_file',
    'create_dir',
    'fs::rename',
  ];
  for (const token of forbiddenWritePatterns) {
    assert.equal(
      src.includes(token),
      false,
      `bridge_watcher.rs must remain strictly read-only (found ${token})`,
    );
  }
  assert.ok(src.includes('fs::metadata'), 'bridge_watcher.rs should check file mtime via metadata');
});

test('Tauri configuration defines only the lightweight main pet window at startup', () => {
  const confPath = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
  const conf = JSON.parse(fs.readFileSync(confPath, 'utf8'));

  assert.equal(conf.app.windows.length, 1, 'Only main pet window should exist at startup');
  const mainWin = conf.app.windows[0];
  assert.equal(mainWin.label, 'main');
  assert.equal(mainWin.transparent, true);
  assert.equal(mainWin.decorations, false);
  assert.equal(mainWin.alwaysOnTop, true);
});

test('Generated Tauri icons exist for Windows build', () => {
  const iconsDir = path.join(ROOT, 'src-tauri', 'icons');
  for (const f of ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.ico']) {
    assert.ok(fs.existsSync(path.join(iconsDir, f)), `Missing generated icon: ${f}`);
  }
});

test('stickerSearch filters by Chinese, pinyin, English keywords, and group tabs', () => {
  const items = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'assets', 'stickers', 'stickers.json'), 'utf8'),
  );

  assert.equal(filterStickers(items, '', 'all').length, 72);
  assert.equal(filterStickers(items, '', 'hina').length, 16);
  assert.equal(filterStickers(items, '', 'luna').length, 16);
  assert.equal(filterStickers(items, '', 'hina_luna').length, 8);
  assert.equal(filterStickers(items, '', 'user_interact').length, 16);
  assert.equal(filterStickers(items, '', 'trio').length, 16);

  // Pinyin & English search
  const cpuHits = filterStickers(items, 'cpu', 'all');
  assert.ok(cpuHits.some((x) => x.id === 'H13'));
  const pinyinHits = filterStickers(items, 'tietie', 'hina');
  assert.ok(pinyinHits.some((x) => x.id === 'H04'));
  const cialloHits = filterStickers(items, 'ciallo', 'luna');
  assert.equal(cialloHits[0]?.id, 'L16');

  // WeChat Alt+S conflict guard
  assert.ok(getShortcutWarning('Alt+S')?.includes('微信'));
  assert.equal(getShortcutWarning('CommandOrControl+Shift+E'), null);
});

test('petStateMachine resolves bridge, cooldown, and pat priority accurately', () => {
  const now = 1_700_000_000_000;
  const base = {
    nowMs: now,
    idleStickerId: 'H01',
    patActiveUntilMs: 0,
    patStickerId: 'H04',
    bridge: null,
    lunaCooldownUntilMs: null,
    cooldownRecoveredUntilMs: 0,
  };

  assert.equal(resolvePetPresentation(base).stickerId, 'H01');

  // Active 3h cooldown -> L11
  const cooling = resolvePetPresentation({
    ...base,
    lunaCooldownUntilMs: now + 3_661_000,
  });
  assert.equal(cooling.mood, 'cooldown_sleepy');
  assert.equal(cooling.stickerId, 'L11');
  assert.equal(formatRemainingDuration(3_661_000), '01:01:01');

  // Cooldown finished -> L12
  const recovered = resolvePetPresentation({
    ...base,
    cooldownRecoveredUntilMs: now + 5000,
  });
  assert.equal(recovered.mood, 'cooldown_recovered');
  assert.equal(recovered.stickerId, 'L12');

  // Bridge running -> H13 overrides cooldown
  const running = resolvePetPresentation({
    ...base,
    lunaCooldownUntilMs: now + 100_000,
    bridge: {
      bridgeDir: './mock-bridge',
      available: true,
      stateStatus: 'running',
      taskId: 'T1',
      requestedBy: 'hina',
      stateUpdatedAt: null,
      justFinishedAtMs: null,
      lInboxUnread: false,
      lInboxUpdatedAtMs: null,
      lastCheckedAtMs: now,
    },
  });
  assert.equal(running.mood, 'running');
  assert.equal(running.stickerId, 'H13');

  // l-inbox unread -> H07 overrides running
  const inbox = resolvePetPresentation({
    ...base,
    bridge: {
      bridgeDir: './mock-bridge',
      available: true,
      stateStatus: 'running',
      taskId: 'T1',
      requestedBy: 'hina',
      stateUpdatedAt: null,
      justFinishedAtMs: null,
      lInboxUnread: true,
      lInboxUpdatedAtMs: now,
      lastCheckedAtMs: now,
    },
  });
  assert.equal(inbox.mood, 'inbox_alert');
  assert.equal(inbox.stickerId, 'H07');
  assert.equal(inbox.bubbleAction, 'dismiss_inbox');

  // Bridge just done -> H06
  const done = resolvePetPresentation({
    ...base,
    bridge: {
      bridgeDir: './mock-bridge',
      available: true,
      stateStatus: 'done',
      taskId: 'T1',
      requestedBy: 'hina',
      stateUpdatedAt: null,
      justFinishedAtMs: now - 1500,
      lInboxUnread: false,
      lInboxUpdatedAtMs: null,
      lastCheckedAtMs: now,
    },
  });
  assert.equal(done.mood, 'done_celebrate');
  assert.equal(done.stickerId, 'H06');
});

test('gameRules enforces casual vs challenge/endless L/R buttons and speed ramp', () => {
  // Casual mode: left click feeds good AND swats hazard without penalty
  assert.equal(evaluateItemClick('casual', false, 0).kind, 'feed');
  assert.equal(evaluateItemClick('casual', true, 0).kind, 'swat');

  // Challenge & Endless modes: left=feed good, right=swat hazard, wrong button hurts HP
  for (const mode of ['challenge', 'endless']) {
    assert.equal(evaluateItemClick(mode, false, 0).kind, 'feed');
    assert.equal(evaluateItemClick(mode, true, 2).kind, 'swat');
    assert.equal(evaluateItemClick(mode, true, 0).kind, 'wrong_button');
    assert.equal(evaluateItemClick(mode, false, 2).kind, 'wrong_button');
    assert.equal(evaluateItemClick(mode, false, 1).kind, 'ignore');
  }

  // Falling speed strictly increases over time in challenge & endless, and caps cleanly
  const ch0 = computeSpeedMultiplier('challenge', 0);
  const ch30 = computeSpeedMultiplier('challenge', 30);
  const ch60 = computeSpeedMultiplier('challenge', 60);
  assert.ok(ch0 < ch30 && ch30 < ch60);

  const end0 = computeSpeedMultiplier('endless', 0, 'normal');
  const end60 = computeSpeedMultiplier('endless', 60, 'normal');
  const end120 = computeSpeedMultiplier('endless', 120, 'normal');
  const end600 = computeSpeedMultiplier('endless', 600, 'normal');
  assert.ok(end0 < end60 && end60 < end120);
  assert.equal(end600, 2.65);

  // Difficulty ordering: easy < normal < hard
  assert.ok(
    computeSpeedMultiplier('challenge', 60, 'easy') <
      computeSpeedMultiplier('challenge', 60, 'normal'),
  );
  assert.ok(
    computeSpeedMultiplier('challenge', 60, 'normal') <
      computeSpeedMultiplier('challenge', 60, 'hard'),
  );

  // Spawn interval gets faster over time and stays above minimum safe floor
  assert.ok(computeSpawnIntervalSec('endless', 60, 'normal') < computeSpawnIntervalSec('endless', 0, 'normal'));
  assert.ok(computeSpawnIntervalSec('endless', 500, 'hard') >= 0.28);

  // Endless clock formatter
  assert.equal(formatElapsedClock(83.46), '01:23.4');
});

test('satiety bounds, hazard ramp, and Hina/Luna 5-tier moods match spec', () => {
  // Initial satiety clamped cleanly to 10% ~ 50%
  assert.equal(clampInitialSatiety(0), 10);
  assert.equal(clampInitialSatiety(10), 10);
  assert.equal(clampInitialSatiety(35), 35);
  assert.equal(clampInitialSatiety(80), 50);

  // Satiety strictly clamped to [0, 100] (no overflow above 100, no negative)
  assert.equal(applySatietyDelta(95, 10), 100);
  assert.equal(applySatietyDelta(100, 10), 100);
  assert.equal(applySatietyDelta(10, -18), 0);

  // Hazard chance increases over time in all modes
  assert.ok(computeHazardChance('casual', 60) > computeHazardChance('casual', 0));
  assert.ok(computeHazardChance('challenge', 60) > computeHazardChance('challenge', 0));
  assert.ok(computeHazardChance('endless', 90) > computeHazardChance('endless', 0));
  assert.ok(computeHazardChance('endless', 500) <= 0.78);

  // Verify all 5 satiety mood tiers for both Luna and Hina
  const lunaTiers = [
    [10, 'starving', 'L11', false],
    [20, 'expecting', 'L05', false],
    [50, 'happy', 'L03', false],
    [80, 'satisfied', 'L01', false],
    [100, 'full', 'L12', true],
  ];
  for (const [sat, tier, stickerId, isFull] of lunaTiers) {
    const mood = resolveCharacterSatietyMood('luna', sat);
    assert.equal(mood.tier, tier);
    assert.equal(mood.stickerId, stickerId);
    assert.equal(mood.isFull, isFull);
  }

  const hinaTiers = [
    [10, 'starving', 'H13', false],
    [25, 'expecting', 'H07', false],
    [60, 'happy', 'H02', false],
    [90, 'satisfied', 'H04', false],
    [100, 'full', 'H15', true],
  ];
  for (const [sat, tier, stickerId, isFull] of hinaTiers) {
    const mood = resolveCharacterSatietyMood('hina', sat);
    assert.equal(mood.tier, tier);
    assert.equal(mood.stickerId, stickerId);
    assert.equal(mood.isFull, isFull);
  }

  // Species diet differentiation: cat_can vs gem!
  assert.equal(isItemHazardForCharacter('hina', 'fish'), false);
  assert.equal(isItemHazardForCharacter('luna', 'fish'), false);
  assert.equal(isItemHazardForCharacter('hina', 'cat_can'), false);
  assert.equal(isItemHazardForCharacter('hina', 'gem'), true);
  assert.equal(isItemHazardForCharacter('luna', 'gem'), false);
  assert.equal(isItemHazardForCharacter('luna', 'cat_can'), true);
  assert.ok(getWrongButtonMessage('hina', 'gem', 0, 12).includes('猫猫啃不动宝石'));
  assert.ok(getWrongButtonMessage('luna', 'cat_can', 0, 12).includes('龙龙不吃猫罐头'));

  // Balanced defaults & 0.5s consecutive-mistake shield
  assert.equal(DEFAULT_INITIAL_SATIETY, 30);
  assert.equal(FEED_GAIN_FISH, 8);
  assert.equal(FEED_GAIN_SPECIAL, 12);
  assert.equal(getSatietyPenalty('easy'), 10);
  assert.equal(getSatietyPenalty('normal'), 12);
  assert.equal(getSatietyPenalty('hard'), 15);

  const hit1 = applyProtectedSatietyDamage(50, 12, 1000, 0);
  assert.equal(hit1.shielded, false);
  assert.equal(hit1.nextSatiety, 38);
  assert.equal(hit1.nextShieldUntilMs, 1500);

  // Second mistake within 500ms is shielded!
  const hit2 = applyProtectedSatietyDamage(hit1.nextSatiety, 12, 1300, hit1.nextShieldUntilMs);
  assert.equal(hit2.shielded, true);
  assert.equal(hit2.nextSatiety, 38);

  // Mistake after 500ms applies damage normally
  const hit3 = applyProtectedSatietyDamage(hit2.nextSatiety, 12, 1600, hit2.nextShieldUntilMs);
  assert.equal(hit3.shielded, false);
  assert.equal(hit3.nextSatiety, 26);
});

test('per-combo records, accuracy calculation, volume clamp, and resize hitbox sync', () => {
  // Record keying by mode x character x difficulty
  const keyHina = makeGameRecordKey('challenge', 'hina', 'normal');
  const keyLuna = makeGameRecordKey('challenge', 'luna', 'hard');
  assert.equal(keyHina, 'challenge:hina:normal');
  assert.equal(keyLuna, 'challenge:luna:hard');

  const records = {
    [keyHina]: { highScore: 1850, bestSec: 60, bestCombo: 19, bestAccuracy: 94 },
  };
  assert.equal(getGameRecord(records, 'challenge', 'hina', 'normal').highScore, 1850);
  assert.equal(getGameRecord(records, 'challenge', 'hina', 'normal').bestAccuracy, 94);
  assert.equal(getGameRecord(records, 'challenge', 'luna', 'hard').highScore, 0);

  // Accuracy calculation
  assert.equal(computeAccuracyPct(0, 0), 0);
  assert.equal(computeAccuracyPct(20, 0), 100);
  assert.equal(computeAccuracyPct(18, 2), 90);
  assert.equal(computeAccuracyPct(0, 5), 0);

  // Volume clamp
  assert.equal(clampGameVolume(Number.NaN), DEFAULT_GAME_VOLUME);
  assert.equal(clampGameVolume(-20), 0);
  assert.equal(clampGameVolume(150), 100);
  assert.equal(clampGameVolume(65.4), 65);

  // Proportional arena resize remapping keeps item coordinates & hit radius synchronized
  const item = { x: 270, y: 230, baseRadius: 26, radius: 26 };
  const grown = remapItemOnArenaResize(item, 540, 460, 1080, 920);
  assert.equal(Math.round(grown.x), 540);
  assert.equal(Math.round(grown.y), 460);
  assert.ok(grown.radius > item.radius);

  // Shrinking clamps safely inside edges
  const edgeItem = { x: 5, y: 450, baseRadius: 26, radius: 26 };
  const shrunk = remapItemOnArenaResize(edgeItem, 1080, 920, 360, 300);
  assert.ok(shrunk.x >= shrunk.radius + 12);
  assert.ok(shrunk.y <= 300 - 22);
});
