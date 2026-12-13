import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import JSZip from 'jszip';

function runBuild(target) {
  const res = spawnSync(process.execPath, ['scripts/build-target.mjs', target], {
    stdio: 'inherit'
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function collectFiles(dir, rootDir = dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath, rootDir));
    } else {
      files.push({
        fullPath,
        relPath: relative(rootDir, fullPath).replace(/\\/g, '/')
      });
    }
  }
  return files;
}

async function zipDirectory(sourceDir, outZipPath) {
  const zip = new JSZip();
  for (const file of collectFiles(sourceDir)) {
    zip.file(file.relPath, readFileSync(file.fullPath));
  }
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 }
  });
  writeFileSync(outZipPath, buffer);
  console.log(`[zip:portals] Created ${outZipPath} (${(buffer.length / 1024).toFixed(1)} KB)`);
}

runBuild('poki');
runBuild('cg');

mkdirSync(join(process.cwd(), 'release'), { recursive: true });
await zipDirectory(join(process.cwd(), 'dist-poki'), join(process.cwd(), 'release', 'cursed-courier-poki.zip'));
await zipDirectory(join(process.cwd(), 'dist-cg'), join(process.cwd(), 'release', 'cursed-courier-cg.zip'));
