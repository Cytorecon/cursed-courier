import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const target = process.argv[2];
const validTargets = new Set(['gh', 'poki', 'cg']);

if (!target || !validTargets.has(target)) {
  console.error('Usage: node scripts/build-target.mjs <gh|poki|cg>');
  process.exit(1);
}

const env = {
  ...process.env,
  VITE_TARGET: target
};

const viteBin = join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
const result = spawnSync(process.execPath, [viteBin, 'build'], {
  stdio: 'inherit',
  env
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const outDir = target === 'gh' ? 'dist' : `dist-${target}`;
function getDirSize(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    total += entry.isDirectory() ? getDirSize(full) : statSync(full).size;
  }
  return total;
}

const bytes = getDirSize(join(process.cwd(), outDir));
const kb = (bytes / 1024).toFixed(1);
console.log(`[build:${target}] Bundle output "${outDir}" size: ${kb} KB (${bytes} bytes)`);
if (bytes > 5 * 1024 * 1024) {
  console.error(`[build:${target}] ERROR: Bundle exceeds 5 MB QA ceiling.`);
  process.exit(1);
}

// Portal hard limits (our 5 MB ceiling is stricter, but report headroom explicitly)
const portalLimits = { poki: 8 * 1024 * 1024, cg: 20 * 1024 * 1024 };
if (portalLimits[target]) {
  const pct = ((bytes / portalLimits[target]) * 100).toFixed(2);
  console.log(`[build:${target}] ${pct}% of the ${portalLimits[target] / 1024 / 1024} MB portal limit.`);
}

// Zero external runtime requests: the only absolute URL allowed in the output is the target's own
// portal SDK <script> (injected by vite.config.ts). Anything else (fonts, CDNs, images) fails the build.
const allowedUrls = {
  gh: [],
  poki: ['https://game-cdn.poki.com/scripts/v2/poki-sdk.js'],
  cg: ['https://sdk.crazygames.com/crazygames-sdk-v3.js']
}[target];
const textExts = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg']);
const urlPattern = /(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)<>]*/gi;
const violations = [];
function scanDir(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDir(full);
      continue;
    }
    if (!textExts.has(extname(entry.name).toLowerCase())) continue;
    const text = readFileSync(full, 'utf8');
    for (const match of text.matchAll(urlPattern)) {
      if (!allowedUrls.includes(match[0])) {
        violations.push(`${relative(process.cwd(), full)}: ${match[0]}`);
      }
    }
  }
}
scanDir(join(process.cwd(), outDir));
if (violations.length > 0) {
  console.error(`[build:${target}] ERROR: external runtime URLs found in build output:`);
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}
console.log(`[build:${target}] External URL scan passed (allowed: ${allowedUrls.length ? allowedUrls.join(', ') : 'none'}).`);
