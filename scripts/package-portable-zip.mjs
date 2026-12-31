import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version || '0.1.0';
const bundleName = `HinaLuna-Companion-v${version}-win-x64`;
const zipFileName = `${bundleName}.zip`;

const exePath = path.join(ROOT, 'HinaLuna桌面伴侣.exe');
const stickersSrc = path.join(ROOT, 'assets', 'stickers');
const releaseDir = path.join(ROOT, 'release');
const stagingRoot = path.join(releaseDir, '_staging');
const stageBundleDir = path.join(stagingRoot, bundleName);
const zipPath = path.join(releaseDir, zipFileName);
const shaPath = path.join(releaseDir, 'SHA256SUMS.txt');

if (!fs.existsSync(exePath)) {
  console.error(`[release:zip] 未找到可执行文件：${exePath}，请先运行 npm run tauri:build:nobundle`);
  process.exit(1);
}

const stickersJson = path.join(stickersSrc, 'stickers.json');
const dir240 = path.join(stickersSrc, '240');
const dir512 = path.join(stickersSrc, '512');
if (!fs.existsSync(stickersJson) || !fs.existsSync(dir240) || !fs.existsSync(dir512)) {
  console.error(`[release:zip] 贴图资源不完整，请检查 ${stickersSrc}`);
  process.exit(1);
}

const count240 = fs.readdirSync(dir240).filter((f) => f.toLowerCase().endsWith('.png')).length;
const count512 = fs.readdirSync(dir512).filter((f) => f.toLowerCase().endsWith('.png')).length;
if (count240 < 72 || count512 < 72) {
  console.error(`[release:zip] 贴图数量不足：240=${count240}, 512=${count512}`);
  process.exit(1);
}

fs.rmSync(stagingRoot, { recursive: true, force: true });
fs.mkdirSync(stageBundleDir, { recursive: true });
fs.mkdirSync(releaseDir, { recursive: true });

// Copy standalone GUI executable
fs.copyFileSync(exePath, path.join(stageBundleDir, 'HinaLuna桌面伴侣.exe'));

// Copy complete stickers directory (stickers.json + 240/ + 512/)
const destStickers = path.join(stageBundleDir, 'assets', 'stickers');
fs.cpSync(stickersSrc, destStickers, { recursive: true });

// Write concise end-user quick start guide
const guideText = [
  `Hina & Luna 桌面伴侣 v${version}（Windows x64 绿色免安装版）`,
  '==========================================================',
  '',
  '【如何开始】',
  '1. 请先将整个压缩包解压到本地文件夹（不要在压缩包预览窗口里直接双击运行）。',
  '2. 保持 HinaLuna桌面伴侣.exe 与 assets 文件夹在同一目录下。',
  '3. 双击 HinaLuna桌面伴侣.exe 即可零黑框启动！',
  '',
  '【首次运行提示】',
  '- 支持 Windows 10 / 11（64位），无需安装 Node.js 或任何开发环境。',
  '- 依赖系统自带的 Microsoft Edge WebView2 Runtime（Win11 与常见 Win10 已预装）。',
  '- 如 Windows SmartScreen 弹出未签名提醒，点击「更多信息 -> 仍要运行」即可。',
  '',
  '【基础操作】',
  '- 桌面右下角会出现桌宠：左键摸头互动、按住拖动换位置、右键打开菜单。',
  '- 全局快捷键 Ctrl+Shift+E 打开「表情包速发」，点一下自动复制到剪贴板，微信/QQ 直接 Ctrl+V。',
  '- 从桌宠右键菜单或右下角系统托盘图标可打开「投喂 Hina & 露娜 · 饱腹大作战」小游戏。',
  '- 小游戏内按 Esc 可暂停/继续，切窗口或最小化会自动暂停；支持自由拖拽放大窗口并记住尺寸。',
  '',
  '【存档位置】',
  '- 个人配置与高分存档保存在：%APPDATA%\\io.github.luobeiowo.hina-luna-companion\\config.json',
  '',
].join('\r\n');
fs.writeFileSync(path.join(stageBundleDir, '使用说明.txt'), guideText, 'utf8');

if (fs.existsSync(zipPath)) {
  fs.rmSync(zipPath, { force: true });
}

// Create UTF-8 encoded ZIP archive (prevents mojibake on non-Chinese Windows CI runners)
const psCmd = [
  'Add-Type -AssemblyName System.IO.Compression',
  'Add-Type -AssemblyName System.IO.Compression.FileSystem',
  `$src = '${stageBundleDir.replace(/'/g, "''")}'`,
  `$dst = '${zipPath.replace(/'/g, "''")}'`,
  '$utf8 = New-Object System.Text.UTF8Encoding($false)',
  '[System.IO.Compression.ZipFile]::CreateFromDirectory($src, $dst, [System.IO.Compression.CompressionLevel]::Optimal, $true, $utf8)',
].join('; ');
execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd], {
  stdio: 'inherit',
});

fs.rmSync(stagingRoot, { recursive: true, force: true });

const buf = fs.readFileSync(zipPath);
const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
const sizeMb = (buf.length / (1024 * 1024)).toFixed(2);
fs.writeFileSync(shaPath, `${sha256}  ${zipFileName}\n`, 'utf8');

console.log(`[release:zip] 打包完成：${zipPath}`);
console.log(`[release:zip] 体积：${sizeMb} MB | 贴图：240=${count240}, 512=${count512}`);
console.log(`[release:zip] SHA-256：${sha256}`);
