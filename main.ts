// FROSTLINE — Aurora Glider Post, entered in make.fun's "Make the best flight game".
//
// The game is the game/ folder beside this file: plain static files (index.html
// plus one ES module, no library, no network request) that a desktop browser
// plays offline. This program is the hand-in step the grader runs (Node 22):
// it copies game/ and screenshots/ to /output and writes /output/dossier.json
// with the vendored make.fun library, so the judge sees the screenshots and an
// outline of the source.
//
// Run it the way the grader does, with MAKEFUN_OUTPUT_DIR standing in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it with `node serve.ts`, then open http://localhost:8080.

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this bounty: at most 4 screenshots of 256 KiB, game/
// within 993 entries and 48 MiB, no path under game/ longer than 1000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).sort();
  if (shots.length < 3) {
    console.error(`main.ts: only ${shots.length} screenshot(s) in screenshots/ — the bounty wants 3 or 4 real renders`);
    process.exitCode = 1;
  } else {
    console.log(`FROSTLINE handed in: game/, ${shots.length} screenshots (${shots.join(', ')}) and dossier.json written to`, out);
  }
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('main.ts: no dossier.json written:', err.message);
  process.exitCode = 1;
}
