import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// Dev-only endpoint: POST /__shot?name=<file> with a PNG body writes shots/<file>.png.
// (?type=mp4: a clip of src/debug/film.js.) Used by ?save=<name> in main.js to capture full-HD stills for review (never part of the build).
function shotWriter() {
  return {
    name: 'shot-writer',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        const query = new URL(req.url, 'http://x').searchParams, type = ['mp4', 'shelter'].find((t) => t === query.get('type')) ?? 'png';
        const name = query.get('name')?.replace(/[^\w-]/g, '') || 'shot';
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const dir = path.resolve('shots');
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, `${name}.${type}`), Buffer.concat(chunks));
          res.end('ok');
        });
      });
    },
  };
}

// Address of the published site, for the preview of shared links (index.html): given by Vercel or Netlify, or by hand.
const { VERCEL_PROJECT_PRODUCTION_URL: vercel, URL: netlify } = process.env;
process.env.VITE_SITE_URL ??= vercel ? `https://${vercel}` : netlify ?? '';

export default defineConfig({ plugins: [shotWriter()], esbuild: { jsx: 'automatic' } });
