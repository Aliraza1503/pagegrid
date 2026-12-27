import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const distDir = join(process.cwd(), 'dist');
const assetsDir = join(distDir, 'assets');
const indexPath = join(distDir, 'index.html');

if (!existsSync(indexPath) || !existsSync(assetsDir)) {
  console.error('[check-bundle] dist/ output missing. Run `npm run build` first.');
  process.exit(1);
}

const indexHtml = readFileSync(indexPath, 'utf8');
const assetFiles = readdirSync(assetsDir);

const MAX_ENTRY_BYTES = 280 * 1024; // 280 KB raw app entry budget
const MAX_CHUNK_BYTES = 1600 * 1024; // Guard against accidental giant monoliths (allows pdf.worker.min)

let failed = false;

console.log('[check-bundle] Inspecting dist/assets:');
for (const file of assetFiles) {
  if (file.endsWith('.map')) continue;
  const full = join(assetsDir, file);
  const size = statSync(full).size;
  const kb = (size / 1024).toFixed(1);
  console.log(`  - ${file}: ${kb} kB`);

  if (size > MAX_CHUNK_BYTES) {
    console.error(`[check-bundle] FAIL: ${file} (${kb} kB) exceeds max chunk limit.`);
    failed = true;
  }

  // Verify the initial entry index-*.js stays under budget.
  if (file.startsWith('index-') && file.endsWith('.js') && size > MAX_ENTRY_BYTES) {
    console.error(
      `[check-bundle] FAIL: entry chunk ${file} (${kb} kB) exceeds ${MAX_ENTRY_BYTES / 1024} kB budget.`,
    );
    failed = true;
  }
}

// Ensure pdf-lib is NOT statically referenced as a modulepreload/entry script in index.html.
const pdfLibChunk = assetFiles.find(
  (name) => name.endsWith('.js') && !name.endsWith('.map') && /pdf-lib|^es-/.test(name),
);
if (pdfLibChunk) {
  if (indexHtml.includes(pdfLibChunk)) {
    console.error(
      `[check-bundle] FAIL: pdf-lib chunk (${pdfLibChunk}) must stay lazy-loaded and NOT appear in index.html.`,
    );
    failed = true;
  } else {
    console.log(`[check-bundle] OK: pdf-lib chunk (${pdfLibChunk}) is lazy-loaded.`);
  }
} else {
  console.error('[check-bundle] FAIL: expected separate lazy pdf-lib chunk in dist/assets.');
  failed = true;
}

// Ensure both local workers exist offline.
const hasPdfWorker = assetFiles.some((f) => f.startsWith('pdf.worker.min-') && f.endsWith('.mjs'));
const hasSearchWorker = assetFiles.some(
  (f) => f.startsWith('pdfSearch.worker-') && f.endsWith('.js'),
);
if (!hasPdfWorker || !hasSearchWorker) {
  console.error('[check-bundle] FAIL: missing bundled offline worker asset(s).');
  failed = true;
} else {
  console.log('[check-bundle] OK: local PDF.js and search workers bundled offline.');
}

// Ensure zero external CDN links appear in index.html.
if (/https?:\/\//i.test(indexHtml)) {
  console.error('[check-bundle] FAIL: unexpected external URL found in dist/index.html.');
  failed = true;
}

if (failed) {
  process.exit(1);
}
console.log('[check-bundle] All bundle & chunk checks passed.');
