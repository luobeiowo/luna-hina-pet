import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const SRC_EXE = path.join(ROOT, 'src-tauri', 'target', 'release', 'hina-luna-companion.exe');
const DEST_EXE = path.join(ROOT, 'HinaLuna桌面伴侣.exe');

if (!fs.existsSync(SRC_EXE)) {
  console.error(`[sync-exe] 未找到编译产物：${SRC_EXE}`);
  process.exit(1);
}

fs.copyFileSync(SRC_EXE, DEST_EXE);
const sizeMb = (fs.statSync(DEST_EXE).size / (1024 * 1024)).toFixed(2);
console.log(`[sync-exe] 已生成零黑框独立启动程序：${DEST_EXE} (${sizeMb} MB)`);
