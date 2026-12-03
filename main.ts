// main.ts — the hand-in program (Node 22, standard library only).
// It copies game/ and screenshots/ from beside this file to /output and
// writes /output/dossier.json with the kit's buildDossier, so the sealed
// scorer can check the entry and the judge can read its outline.
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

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
  console.log('dossier written to', join(out, 'dossier.json'));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  console.error(listRefusals(out));
  process.exitCode = 1;
}

// Every cap the entry breaks, one line each — a plain re-check of the
// scorer's own limits, so a local run shows what the grader would refuse.
function listRefusals(dir: string): string {
  const lines: string[] = [];
  const gameDir = join(dir, 'game');
  let entries = 0;
  let bytes = 0;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      entries += 1;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) bytes += lstatSync(p).size;
      else lines.push(`dossier: game/${p.slice(gameDir.length + 1)} is not a plain file`);
    }
  };
  try {
    walk(gameDir);
  } catch {
    lines.push('dossier: game/ is missing or not a directory');
  }
  if (entries > 993) lines.push(`dossier cap: game/ has ${entries} files and directories (max 993)`);
  if (bytes > 50331648) lines.push(`dossier cap: game/ files come to ${bytes} bytes (max 50331648)`);
  const shotsDir = join(dir, 'screenshots');
  try {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.'));
    if (shots.length === 0) lines.push('dossier: screenshots/ holds no image');
    if (shots.length > 4) lines.push(`dossier cap: screenshots/ has ${shots.length} files (max 4)`);
    for (const name of shots) {
      if (lstatSync(join(shotsDir, name)).size > 262144) {
        lines.push(`dossier cap: screenshots/${name} is over 256 KiB`);
      }
    }
  } catch {
    lines.push('dossier: screenshots/ is missing or not a directory');
  }
  return lines.length > 0 ? lines.join('\n') : '(buildDossier stopped at the first refusal it met)';
}
