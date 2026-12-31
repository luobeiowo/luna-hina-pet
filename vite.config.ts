import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STICKERS_ROOT = path.resolve(__dirname, 'assets', 'stickers');

/**
 * Serves `assets/stickers/*` at `/stickers/*` during Vite dev & preview
 * without copying 144 PNGs into `public/` or duplicating them into `dist/`.
 * In Tauri desktop runtime, Rust serves the same directory via `sticker://` protocol.
 */
function serveLocalStickersPlugin(): Plugin {
  const middleware = (
    req: { url?: string },
    res: {
      statusCode: number;
      setHeader: (name: string, value: string) => void;
      end: (chunk?: Buffer | string) => void;
    },
    next: () => void,
  ) => {
    const rawUrl = req.url ?? '';
    if (!rawUrl.startsWith('/stickers/')) {
      next();
      return;
    }

    const cleanRel = decodeURIComponent(rawUrl.slice('/stickers/'.length).split('?')[0] ?? '');
    const normalized = path.normalize(cleanRel).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.resolve(STICKERS_ROOT, normalized);

    if (!fullPath.startsWith(STICKERS_ROOT + path.sep) && fullPath !== STICKERS_ROOT) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      res.statusCode = 404;
      res.end('Sticker not found');
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.json'
          ? 'application/json; charset=utf-8'
          : 'application/octet-stream';
    res.statusCode = 200;
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'no-cache');
    res.end(fs.readFileSync(fullPath));
  };

  return {
    name: 'serve-local-stickers',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  clearScreen: false,
  plugins: [react(), serveLocalStickersPlugin()],
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
  },
  build: {
    target: 'es2022',
    minify: 'esbuild',
    sourcemap: false,
  },
});
