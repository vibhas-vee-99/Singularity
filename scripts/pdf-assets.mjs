import { copyFile, cp, mkdir } from 'node:fs/promises';

// Serve the matching worker and character maps locally, including in the static export.
const source = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const dest = new URL('../public/pdfjs/', import.meta.url);
await mkdir(dest, { recursive: true });
await copyFile(new URL('build/pdf.worker.min.mjs', source), new URL('pdf.worker.min.mjs', dest));
await cp(new URL('cmaps/', source), new URL('cmaps/', dest), { recursive: true });
