import { post, request } from './api';
import { embed } from './vectors';

const pdfLimit = 128 * 1024 * 1024;
const encoder = new TextEncoder();
export const documentTypes = '.docx,.pdf,.txt,.md,.csv,.tsv';

async function* readDocument(file, text, progress) {
  if (!file) {
    for (let i = 0; i < text.length;) {
      let end = Math.min(i + 65536, text.length);
      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) --end;
      yield text.slice(i, end);
      i = end;
    }
    return;
  }
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!documentTypes.split(',').includes(extension))
    throw new Error('Choose a DOCX, PDF, TXT, Markdown, CSV, or TSV file.');
  if (extension === '.docx') {
    if (file.size > pdfLimit) throw new Error('Choose a DOCX of 128 MiB or smaller.');
    progress('Extracting Word text…');
    const { readWordDocument } = await import('./word-document');
    yield* readWordDocument(file);
    return;
  }
  if (extension !== '.pdf') {
    const reader = file
      .stream()
      .pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))
      .getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        yield value;
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    return;
  }
  if (file.size > pdfLimit) throw new Error('Choose a PDF of 128 MiB or smaller.');
  progress('Opening PDF…');
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
  GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    useSystemFonts: true,
    stopAtErrors: true,
  });
  try {
    const pdf = await task.promise;
    for (let i = 1; i <= pdf.numPages; ++i) {
      progress('Reading PDF page ' + i + ' of ' + pdf.numPages + '…');
      const page = await pdf.getPage(i);
      try {
        const reader = page.streamTextContent().getReader();
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            yield value.items.map((item) => item.str || '').join(' ') + ' ';
          }
        } finally {
          reader.releaseLock();
        }
      } finally {
        page.cleanup();
      }
    }
  } finally {
    await task.destroy();
  }
}

export async function previewDocument(file) {
  let preview = '';
  for await (const block of readDocument(file, '', () => {})) {
    preview += (preview ? block : block.trimStart()).slice(0, 2001 - preview.length);
    if (preview.length > 2000) return preview.slice(0, 2000) + '…';
  }
  if (!preview.trim()) throw new Error('No readable text found. Scanned documents need OCR first.');
  return preview.trim();
}

// Keep at most one partial word between reads. Split unusually long unspaced
// strings without cutting a surrogate pair or exceeding the model input budget.
async function* words(blocks) {
  let carry = '';
  for await (const block of blocks) {
    const runs = (carry + block).split(/\s+/u);
    carry = runs.pop();
    for (const run of runs) yield* pieces(run);
    while (carry.length > 384) {
      const end = wordBoundary(carry);
      yield carry.slice(0, end);
      carry = carry.slice(end);
    }
  }
  yield* pieces(carry);
}

function wordBoundary(word) {
  return /[\uD800-\uDBFF]/.test(word[383]) ? 383 : 384;
}

function* pieces(word) {
  while (word.length > 384) {
    const end = wordBoundary(word);
    yield word.slice(0, end);
    word = word.slice(end);
  }
  if (word) yield word;
}

export async function* documentChunks(blocks) {
  let terms = [],
    bytes = 0;
  for await (const word of words(blocks)) {
    const size = encoder.encode(word).length;
    if (terms.length === 250 || bytes + 1 + size > 1800) {
      yield terms.join(' ');
      terms = terms.slice(-30);
      bytes = encoder.encode(terms.join(' ')).length;
      while (terms.length && bytes + 1 + size > 1800) {
        terms.shift();
        bytes = encoder.encode(terms.join(' ')).length;
      }
    }
    bytes += size + Number(terms.length > 0);
    terms.push(word);
  }
  if (terms.length) yield terms.join(' ');
}

export async function importDocument(file, text, title, progress) {
  if (encoder.encode(title).length > 1024)
    throw new Error('Shorten the document title to 1024 UTF-8 bytes.');
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  const path = '/doc/import/' + token;
  let count = 0,
    batch = [],
    sample = '';
  async function sendBatch() {
    const result = await post(path + '/batch', { offset: count, texts: batch });
    count = result.chunks;
    batch = [];
    progress('Embedded ' + count.toLocaleString() + ' chunks…');
  }
  await post(path + '/begin', {});
  try {
    for await (const chunk of documentChunks(readDocument(file, text, progress))) {
      if (sample.length < 8192) sample += ' ' + chunk;
      batch.push(chunk);
      if (batch.length === 4) await sendBatch();
    }
    if (batch.length) await sendBatch();
    if (!count) throw new Error('No readable text found. Scanned PDFs need OCR first.');
    const payload = { chunks: count, title, previewEmbedding: embed(title + sample) };
    // A response can be lost after the atomic commit. Reusing the token returns its receipt.
    try {
      return await post(path + '/finish', payload);
    } catch {
      return await post(path + '/finish', payload);
    }
  } catch (error) {
    await request(path, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
}
