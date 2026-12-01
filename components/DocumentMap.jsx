import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { request } from '../lib/api';
import { vectorColor } from '../lib/vectors';

function groupSources(contexts) {
  const groups = new Map();
  for (const source of contexts) {
    const key = source.previewId ? 'doc-' + source.previewId : 'chunk-' + source.id;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        color: vectorColor(source.previewId || source.id),
        title: source.documentTitle || source.title,
        sources: [],
      });
    }
    groups.get(key).sources.push(source);
  }
  return [...groups.values()];
}

export default function DocumentMap({ items, ready, initialResult }) {
  const [query, setQuery] = useState(initialResult?.question || '');
  const [result, setResult] = useState(initialResult);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [moving, setMoving] = useState(true);
  const controller = useRef(null);
  const field = useId();
  useEffect(() => () => controller.current?.abort(), []);

  const documents = useMemo(
    () =>
      result
        ? groupSources(result.contexts)
        : items
            .filter((item) => item.category === 'doc' && !item.isDemo)
            .map((item) => ({
              key: 'doc-' + item.id,
              color: vectorColor(item.id),
              title: item.metadata,
              sources: [],
            })),
    [items, result],
  );
  const active = documents.find((doc) => doc.key === selected) || documents[0];

  async function search(event) {
    event.preventDefault();
    const question = query.trim();
    if (!question) return;
    controller.current?.abort();
    const run = new AbortController();
    controller.current = run;
    setBusy(true);
    setError('');
    setResult(null);
    setSelected(null);
    try {
      const { contexts } = await request('/doc/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, k: 8 }),
        signal: run.signal,
      });
      if (!run.signal.aborted) setResult({ question, contexts });
    } catch (e) {
      if (!run.signal.aborted) setError(e.message);
    } finally {
      if (!run.signal.aborted) setBusy(false);
    }
  }

  return (
    <section className="document-map panel" aria-label="Document search map">
      <div className="card-head">
        <h2>Document map</h2>
        {result && documents.length > 0 && (
          <button type="button" className="assoc-motion" onClick={() => setMoving((v) => !v)}>
            {moving ? 'Pause motion' : 'Resume motion'}
          </button>
        )}
      </div>
      <form className="doc-search-bar" onSubmit={search}>
        <label htmlFor={field}>Search your documents</label>
        <div className="search-line">
          <input
            id={field}
            value={query}
            required
            placeholder="Ask about something in your documents"
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="button primary" disabled={!ready || busy}>
            <Search size={16} />
            Search
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="error inline">
          {error}
        </p>
      )}
      <div className="association-viewport" aria-busy={busy}>
        <div
          className={'association-stage' + (moving ? ' flowing' : '')}
          style={{ minHeight: Math.max(340, documents.length * 76 + 40) }}
        >
          {result && (
            <div className="query-node" title={result.question}>
              <i aria-hidden="true" />
              <small>QUERY</small>
              <strong>{result.question}</strong>
            </div>
          )}
          {result && documents.length > 0 && (
            <svg
              className="association-lines"
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              {documents.map((doc, i) => {
                const y = ((i + 0.5) / documents.length) * 100;
                const path = 'M 24 50 C 40 50, 48 ' + y + ', 64 ' + y;
                return (
                  <g
                    key={doc.key}
                    style={{ '--vector-color': doc.color }}
                    className={doc.key === active?.key ? 'active' : ''}
                  >
                    <path d={path} />
                    <path className="travel" d={path} pathLength="100" />
                  </g>
                );
              })}
            </svg>
          )}
          <div className={'document-nodes' + (result ? '' : ' idle')}>
            {documents.map((doc) => (
              <div
                key={doc.key}
                className="document-node-row"
                style={{ '--vector-color': doc.color }}
              >
                {result ? (
                  <button
                    type="button"
                    className="document-node"
                    aria-pressed={doc.key === active?.key}
                    onClick={() => setSelected(doc.key)}
                    title={doc.title}
                  >
                    <i aria-hidden="true" />
                    <span>{doc.title}</span>
                  </button>
                ) : (
                  <span className="document-node" title={doc.title}>
                    <i aria-hidden="true" />
                    <span>{doc.title}</span>
                  </span>
                )}
              </div>
            ))}
          </div>
          {!documents.length && (
            <p className={'association-empty' + (result ? ' no-match' : '')}>
              {result
                ? 'No matching passages'
                : ready
                  ? 'Add a document to start your map.'
                  : 'Loading documents…'}
              {!result && ready && <a href="#documents">Add document</a>}
            </p>
          )}
        </div>
      </div>
      <div className="association-report" aria-live="polite">
        {busy ? (
          'Searching stored passages…'
        ) : result ? (
          <>
            <p>
              {documents.length} matched {documents.length === 1 ? 'document' : 'documents'} ·{' '}
              {result.contexts.length} retrieved{' '}
              {result.contexts.length === 1 ? 'passage' : 'passages'}
            </p>
            {active && (
              <div className="source-passages">
                <h3>{active.title}</h3>
                {active.sources.map((source) => (
                  <details key={source.id} open={source.id === active.sources[0].id}>
                    <summary>
                      Passage {source.id} · cosine distance {source.distance.toFixed(3)}
                    </summary>
                    <p>{source.text}</p>
                  </details>
                ))}
              </div>
            )}
          </>
        ) : (
          'Run a search to connect your query to matching passages.'
        )}
      </div>
    </section>
  );
}
