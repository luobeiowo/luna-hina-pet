import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SOURCE_ICON = path.join(ROOT, 'assets', 'stickers', '512', 'H01.png');
const FALLBACK_ICON = path.join(ROOT, 'assets', 'stickers', '240', 'H01.png');
const ICONS_DIR = path.join(ROOT, 'src-tauri', 'icons');

const iconInput = fs.existsSync(SOURCE_ICON)
  ? SOURCE_ICON
  : fs.existsSync(FALLBACK_ICON)
    ? FALLBACK_ICON
    : null;

if (!iconInput) {
  console.warn(
    `[icons] 未找到源图标 (${SOURCE_ICON})，跳过自动生成。请解压贴图包后运行 npm run icons。`,
  );
  process.exit(0);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });

const tauriJs = path.join(ROOT, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const res = fs.existsSync(tauriJs)
  ? spawnSync(process.execPath, [tauriJs, 'icon', iconInput, '-o', ICONS_DIR], {
      cwd: ROOT,
      stdio: 'inherit',
    })
  : spawnSync('npx', ['tauri', 'icon', iconInput, '-o', ICONS_DIR], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: true,
    });

if (res.status !== 0) {
  console.error(`[icons] 生成图标失败，退出码: ${res.status}`);
  process.exit(res.status ?? 1);
}

console.log(`[icons] 已从 ${path.relative(ROOT, iconInput)} 生成 Tauri 图标至 src-tauri/icons/`);
