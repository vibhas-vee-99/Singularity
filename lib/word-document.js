import { BlobReader, ZipReader } from '@zip.js/zip.js';
import { SaxesParser } from 'saxes';

const wordNamespaces = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]);

export async function* readWordDocument(file) {
  const archive = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    const entries = await archive.getEntries();
    const part = entries.find((entry) => entry.filename === 'word/document.xml');
    if (!part || part.directory) throw new Error('Missing Word document body');
    const stream = new TransformStream();
    const controller = new AbortController();
    const reader = stream.readable.getReader();
    // Observing the writer immediately also handles errors if a preview stops early.
    const writing = part
      .getData(stream.writable, { signal: controller.signal })
      .catch(async (error) => {
        await reader.cancel().catch(() => {});
        return error;
      });
    const parser = new SaxesParser({ xmlns: true });
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let output = '',
      inText = false;
    parser.on('opentag', (tag) => {
      if (!wordNamespaces.has(tag.uri)) return;
      if (tag.local === 't') inText = true;
      if (['tab', 'br', 'cr'].includes(tag.local)) output += ' ';
    });
    parser.on('text', (value) => {
      if (inText) output += value;
    });
    parser.on('closetag', (tag) => {
      if (!wordNamespaces.has(tag.uri)) return;
      if (tag.local === 't') inText = false;
      if (tag.local === 'p') output += '\n';
    });
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.write(decoder.decode(value, { stream: true }));
        if (output) {
          yield output;
          output = '';
        }
      }
      const result = await writing;
      if (result instanceof Error) throw result;
      parser.write(decoder.decode()).close();
      if (output) yield output;
    } finally {
      controller.abort();
      await reader.cancel().catch(() => {});
      await writing;
      reader.releaseLock();
    }
  } catch {
    throw new Error(
      'Could not read this Word file. Save it as an unencrypted .docx and try again.',
    );
  } finally {
    await archive.close();
  }
}
