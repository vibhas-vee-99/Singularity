import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FilePlus2,
  Files,
  Layers3,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { post, request } from '../lib/api';
import { documentTypes, importDocument, previewDocument } from '../lib/document-import';

function ModelStatus({ status }) {
  return (
    <p className={'model-status ' + (status?.ollamaAvailable ? 'online' : '')}>
      <i />
      {status?.ollamaAvailable
        ? status.embedModel + ' / ' + status.genModel
        : status
          ? 'Ollama is offline. Start Ollama to embed text or generate answers.'
          : 'Model status unavailable.'}
    </p>
  );
}

export function Documents({ visible, status, refreshIndex }) {
  const [docs, setDocs] = useState(null),
    [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(''),
    [listError, setListError] = useState('');
  const [deleting, setDeleting] = useState(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [previewing, setPreviewing] = useState(false);
  async function showPreview() {
    setPreviewing(true);
    setMessage('');
    try {
      setPreview(await previewDocument(file));
    } catch (error) {
      setMessage(error.message);
    } finally {
      setPreviewing(false);
    }
  }
  const [cursors, setCursors] = useState([0]);
  const cursor = cursors[cursors.length - 1];
  const [hasNext, setHasNext] = useState(false);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const list = await request('/doc/list?limit=51' + (cursor ? '&before=' + cursor : ''));
      if (id === sequence.current) {
        setDocs(list.slice(0, 50));
        setHasNext(list.length > 50);
        setListError('');
      }
    } catch (e) {
      if (id === sequence.current) setListError(e.message);
    }
  }, [cursor]);
  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  async function insert(event) {
    event.preventDefault();
    const form = event.currentTarget,
      values = new FormData(form);
    const title = values.get('title').trim() || file?.name,
      text = values.get('text') || '';
    if (!title || (!file && !text.trim())) {
      setMessage('Enter a title and paste text, or choose a document.');
      return;
    }
    setBusy(true);
    setMessage('Preparing document…');
    try {
      const data = await importDocument(file, text, title, setMessage);
      let message =
        'Indexed ' + data.chunks.toLocaleString() + ' chunks with ' + data.dims + ' dimensions.';
      try {
        await refreshIndex();
      } catch {
        message += ' Refresh the explorer to see its preview.';
      }
      form.reset();
      setFile(null);
      setPreview('');
      setCursors([0]);
      setMessage(message);
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
      load();
    }
  }
  async function remove(id) {
    setDeleting(id);
    try {
      await request('/doc/delete/' + id, { method: 'DELETE' });
      await Promise.all([load(), refreshIndex()]);
    } catch (e) {
      setListError(e.message);
    } finally {
      setDeleting(null);
    }
  }
  return (
    <>
      <div className="hero">
        <div>
          <h1>
            Document library<span>.</span>
          </h1>
          <p>Index your notes and inspect the chunks available for retrieval.</p>
        </div>
      </div>
      <div className="knowledge-grid">
        <section className="panel">
          <div className="card-head">
            <h2>
              <FilePlus2 />
              Add document
            </h2>
          </div>
          <form className="form-stack" onSubmit={insert}>
            <label>
              Document title
              <input
                name="title"
                disabled={busy}
                required={!file}
                placeholder={file?.name || 'Operating systems notes'}
              />
            </label>
            <label>
              Choose a document
              <input
                type="file"
                accept={documentTypes}
                disabled={busy || previewing}
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setPreview('');
                  setMessage('');
                }}
              />
            </label>
            <p className="hint">
              Word (.docx) and PDF up to 128 MiB, or UTF-8 TXT, Markdown, CSV and TSV. Scanned pages
              need OCR first.
            </p>
            {file && (
              <button
                type="button"
                className="button"
                disabled={busy || previewing}
                onClick={showPreview}
              >
                {previewing ? 'Extracting…' : 'Preview extracted text'}
              </button>
            )}
            {preview && (
              <label>
                Extracted text preview
                <textarea rows={5} value={preview} readOnly />
              </label>
            )}
            {!file && (
              <label>
                Document text
                <textarea
                  name="text"
                  disabled={busy}
                  required
                  rows={9}
                  placeholder="Paste the text you want to index…"
                />
              </label>
            )}
            <ModelStatus status={status} />
            <button disabled={busy || previewing} className="button primary">
              {busy ? 'Indexing…' : 'Add document'}
              <ArrowRight size={16} />
            </button>
            {message && (
              <p role="status" className="hint">
                {message}
              </p>
            )}
          </form>
        </section>
        <section className="panel">
          <div className="card-head">
            <h2>
              <Files />
              Stored chunks
            </h2>
            <button className="icon-btn" onClick={load} aria-label="Reload stored chunks">
              <RefreshCw size={15} />
            </button>
          </div>
          {listError && (
            <p className="error inline" role="alert">
              {listError}
            </p>
          )}
          {docs?.length ? (
            <div className="chunk-list">
              {docs.map((doc) => (
                <article className="chunk" key={doc.id}>
                  <div>
                    <h3>{doc.title}</h3>
                    <span className="mono muted">{doc.words} words</span>
                  </div>
                  <p>{doc.preview}</p>
                  <button
                    className="icon-btn"
                    aria-label={'Delete chunk ' + doc.id}
                    disabled={deleting !== null}
                    onClick={() => remove(doc.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <div className="blank">
              <BookOpen />
              <h3>{docs ? 'Your library is empty' : 'Loading library…'}</h3>
              <p>Add a document to see its indexed chunks here.</p>
            </div>
          )}
          {(cursors.length > 1 || hasNext) && (
            <nav className="card-head" aria-label="Stored chunk pages">
              <button
                className="button"
                disabled={cursors.length === 1}
                onClick={() => setCursors((previous) => previous.slice(0, -1))}
              >
                Previous
              </button>
              <span>Page {cursors.length}</span>
              <button
                className="button"
                disabled={!hasNext || !docs?.length}
                onClick={() => setCursors((previous) => [...previous, docs[docs.length - 1].id])}
              >
                Next
              </button>
            </nav>
          )}
        </section>
      </div>
    </>
  );
}

export function Assistant({ status, onAnswer }) {
  const [answer, setAnswer] = useState(null),
    [question, setQuestion] = useState('');
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function ask(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget,
      values = new FormData(form);
    const text = values.get('question').trim();
    if (!text) {
      setError('Enter a question.');
      return;
    }
    setBusy(true);
    setError('');
    setAnswer(null);
    setQuestion(text);
    try {
      const data = await post('/doc/ask', {
        question: text,
        k: Number(values.get('k')),
        ...(values.get('window') && { contextWindow: Number(values.get('window')) }),
      });
      setAnswer(data);
      onAnswer(text, data.contexts);
      form.elements.question.value = '';
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="hero">
        <div>
          <h1>
            Ask AI<span>.</span>
          </h1>
          <p>Ask the local model a question and trace its answer back to retrieved documents.</p>
        </div>
      </div>
      <div className="knowledge-grid">
        <section className="panel">
          <div className="card-head">
            <h2>
              <MessageSquare />
              Ask a question
            </h2>
          </div>
          <form className="form-stack" onSubmit={ask}>
            <label>
              Question
              <textarea
                name="question"
                required
                rows={5}
                placeholder="What do my notes say about…"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    e.currentTarget.form.requestSubmit();
                  }
                }}
              />
            </label>
            <label>
              Context chunks
              <select
                name="k"
                key={status?.defaultSources ?? 3}
                defaultValue={status?.defaultSources ?? 3}
              >
                {(status?.maxSources ? [2, 3, 5, 8, 16, 32] : [2, 3, 5]).map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            {status?.contextWindow && (
              <label>
                Context window
                <select
                  name="window"
                  key={status.contextWindow}
                  defaultValue={status.contextWindow}
                >
                  {[...new Set([2048, 4096, 8192, 16384, 32768, 65536, status.contextWindow])]
                    .filter((n) => n <= status.contextWindow)
                    .sort((a, b) => a - b)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n.toLocaleString('en-US')} tokens
                      </option>
                    ))}
                </select>
              </label>
            )}
            <ModelStatus status={status} />
            <button className="button primary" disabled={busy}>
              {busy ? 'Generating…' : 'Ask AI'}
              <ArrowRight size={16} />
            </button>
          </form>
        </section>
        <section className="panel">
          <div className="card-head">
            <h2>
              <Sparkles />
              Answer & sources
            </h2>
          </div>
          <div aria-live="polite">
            {question && <p className="asked">{question}</p>}
            {error && <p className="error inline">{error}</p>}
            {busy && <p className="empty">Retrieving context and generating an answer…</p>}
            {answer ? (
              <div className="answer">
                <span className="tag">{answer.model}</span>
                {answer.contextWindow && (
                  <span className="usage">
                    {answer.promptTokens} prompt tokens · {answer.answerTokens} answer tokens
                  </span>
                )}
                <p>{answer.answer}</p>
                <a
                  className="source-map-link"
                  href="#explorer"
                  onClick={() => onAnswer(question, answer.contexts)}
                >
                  View query and sources on the map
                </a>
                <h3>
                  <Layers3 size={16} />
                  Retrieved sources ({answer.contexts.length})
                </h3>
                {answer.contexts.map((c, index) => (
                  <details key={c.id}>
                    <summary>
                      [{index + 1}] {c.title} · {c.distance.toFixed(3)}
                    </summary>
                    <p>{c.text}</p>
                  </details>
                ))}
              </div>
            ) : (
              !question && (
                <div className="blank">
                  <MessageSquare />
                  <h3>No answer yet</h3>
                  <p>Ask a question to see the answer and its sources here.</p>
                </div>
              )
            )}
          </div>
        </section>
      </div>
    </>
  );
}
