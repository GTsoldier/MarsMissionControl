import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// Dev-only endpoint: POST /__shot?name=<file> with a PNG body writes shots/<file>.png.
// Used by ?save=<name> in main.js to capture full-HD stills for review (never part of the build).
function shotWriter() {
  return {
    name: 'shot-writer',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        const name = new URL(req.url, 'http://x').searchParams.get('name')?.replace(/[^\w-]/g, '') || 'shot';
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const dir = path.resolve('shots');
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, `${name}.png`), Buffer.concat(chunks));
          res.end('ok');
        });
      });
    },
  };
}

export default defineConfig({ plugins: [shotWriter()], esbuild: { jsx: 'automatic' } });
