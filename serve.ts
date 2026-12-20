// serve.ts — play FROSTLINE locally: `node serve.ts`, then open
// http://localhost:8080. A static file server for game/ and nothing else;
// the game itself makes no network requests once loaded.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'game');
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const server = createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const path = normalize(join(root, urlPath === '/' ? 'index.html' : urlPath));
  if (!path.startsWith(root)) {
    res.writeHead(403); res.end('forbidden');
    return;
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end('not found');
  }
});

server.listen(8080, () => {
  console.log('FROSTLINE — Aurora Glider Post at http://localhost:8080');
});
