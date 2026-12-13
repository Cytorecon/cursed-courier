import { spawnSync } from 'node:child_process';
import { statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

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
