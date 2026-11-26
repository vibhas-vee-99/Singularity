import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Braces,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Database,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { latency, post, request } from '../lib/api';
import { algorithms, categories, categoryOf, embed } from '../lib/vectors';
import VectorMap from './VectorMap';
import Dialog from './Dialog';

const initialQuery = 'Binary search tree';
const pageSize = 6;

export default function Explorer({
  items,
  graph,
  loading,
  ready,
  refresh,
  search,
  setSearch,
  mapSearch,
}) {
  const [text, setText] = useState(initialQuery),
    [algo, setAlgo] = useState('hnsw');
  const [metric, setMetric] = useState('cosine'),
    [k, setK] = useState(5);
  const [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const [benchmark, setBenchmark] = useState(null),
    [benchBusy, setBenchBusy] = useState(false);
  const [benchError, setBenchError] = useState('');
  const [activeId, setActiveId] = useState(null),
    [dialog, setDialog] = useState(null);
  const [saving, setSaving] = useState(false),
    [formError, setFormError] = useState('');
  const [filter, setFilter] = useState(''),
    [page, setPage] = useState(0);
  const started = useRef(false),
    serial = useRef(0);
  const active = items.find((item) => item.id === activeId);
  const filtered = items.filter((item) =>
    item.metadata.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize)),
    currentPage = Math.min(page, pages - 1);
  const rows = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  function queryEmbedding(query) {
    const name = query.trim().toLowerCase();
    const record = items.find(
      (item) => item.metadata.split(':', 1)[0].trim().toLowerCase() === name,
    );
    return record?.embedding ?? embed(query);
  }

  async function runSearch(query, algorithm, distance, count) {
    if (!query.trim()) {
      setError('Enter a search query.');
      return;
    }
    const run = ++serial.current,
      embedding = queryEmbedding(query);
    setPending(true);
    setError('');
    try {
      const params = new URLSearchParams({
        v: embedding.join(','),
        k: count,
        metric: distance,
        algo: algorithm,
      });
      const data = await request('/search?' + params);
      if (run === serial.current)
        setSearch({ ...data, text: query, embedding, metric: distance, algo: algorithm, k: count });
    } catch (e) {
      if (run === serial.current) setError(e.message);
    } finally {
      if (run === serial.current) setPending(false);
    }
  }
  useEffect(() => {
    if (ready && !started.current) {
      started.current = true;
      runSearch(initialQuery, 'hnsw', 'cosine', 5);
    }
  }, [ready]);

  async function compare() {
    setBenchBusy(true);
    setBenchError('');
    try {
      const query = text.trim() || initialQuery;
      const params = new URLSearchParams({ v: queryEmbedding(query).join(','), k, metric });
      const data = await request('/benchmark?' + params);
      setBenchmark({ data, query, k, metric });
    } catch (e) {
      setBenchError(e.message);
    } finally {
      setBenchBusy(false);
    }
  }
  function open(kind, id = null) {
    setFormError('');
    setActiveId(id);
    setDialog(kind);
  }
  async function insert(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget),
      metadata = form.get('metadata').trim(),
      category = form.get('category');
    if (!metadata) {
      setFormError('Enter a description.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const { id } = await post('/insert', {
        metadata,
        category,
        embedding: embed(metadata + ' ' + category),
      });
      setDialog(null);
      setActiveId(id);
      setFilter('');
      await refresh();
      if (search) await runSearch(search.text, search.algo, search.metric, search.k);
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  }
  async function remove() {
    setSaving(true);
    setFormError('');
    try {
      await request('/delete/' + activeId, { method: 'DELETE' });
      setDialog(null);
      setActiveId(null);
      setSearch(
        (prev) => prev && { ...prev, results: prev.results.filter((r) => r.id !== activeId) },
      );
      await refresh();
    } catch (e) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="hero">
        <div>
          <h1>
            Vector explorer<span>.</span>
          </h1>
          <p>Explore the index and find the nearest neighbors to your query.</p>
        </div>
        <button className="button primary" onClick={() => open('add')}>
          <Plus size={17} />
          Add vector
        </button>
      </div>
      <div className="metrics">
        <Metric icon={Database} label="Indexed vectors" value={ready ? items.length : '—'} />
        <Metric
          icon={Braces}
          label="Embedding dimensions"
          value={items[0]?.embedding.length ?? (ready ? 16 : '—')}
        />
        <Metric
          icon={Boxes}
          label="Categories"
          value={ready ? new Set(items.map((i) => i.category)).size : '—'}
        />
      </div>
      <div className="explore-grid">
        <VectorMap
          items={items}
          graph={graph}
          search={mapSearch}
          selected={activeId}
          select={(id) => (id != null ? open('inspect', id) : setActiveId(null))}
          loading={loading}
        />
        <section className="panel search-panel">
          <div className="card-head">
            <h2>
              <Search />
              Vector search
            </h2>
          </div>
          <form
            className="query-form"
            onSubmit={(e) => {
              e.preventDefault();
              runSearch(text, algo, metric, k);
            }}
          >
            <label htmlFor="query">Search query</label>
            <div className="search-line">
              <input
                id="query"
                required
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Enter a concept…"
              />
              <button className="button accent" aria-label="Run search" disabled={pending}>
                <ArrowRight size={17} />
              </button>
            </div>
            <div className="settings">
              <label>
                Algorithm
                <select value={algo} onChange={(e) => setAlgo(e.target.value)}>
                  {Object.entries(algorithms).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Metric
                <select value={metric} onChange={(e) => setMetric(e.target.value)}>
                  {['cosine', 'euclidean', 'manhattan'].map((m) => (
                    <option key={m} value={m}>
                      {m[0].toUpperCase() + m.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Top K
                <select value={k} onChange={(e) => setK(Number(e.target.value))}>
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i}>{i + 1}</option>
                  ))}
                </select>
              </label>
            </div>
          </form>
          {error && (
            <p className="error inline" role="alert">
              {error}
            </p>
          )}
          <div className="matches-head">
            <h3>Nearest matches</h3>
            {search && (
              <span className="latency">
                <Clock3 size={12} />
                {latency(search.latencyUs)}
              </span>
            )}
          </div>
          <div className="match-list" aria-live="polite" aria-busy={pending}>
            {search?.results.length ? (
              search.results.map((r, i) => (
                <button
                  key={r.id}
                  className={'match ' + (r.id === activeId ? 'selected' : '')}
                  onClick={() => open('inspect', r.id)}
                >
                  <span className="rank">{String(i + 1).padStart(2, '0')}</span>
                  <span className="match-name">
                    <i style={{ background: categoryOf(r.category).color }} />
                    {r.metadata.split(':')[0]}
                  </span>
                  <span className="dist" title="Distance">
                    {r.distance.toFixed(4)}
                  </span>
                </button>
              ))
            ) : (
              <p className="empty">
                {pending
                  ? 'Searching…'
                  : search
                    ? 'No matches found.'
                    : 'Search for a concept to see ranked matches.'}
              </p>
            )}
          </div>
        </section>
      </div>
      <section className="panel collection">
        <div className="card-head">
          <h2>
            <Database />
            Vector collection
          </h2>
          <label className="filter">
            <Search size={14} />
            <input
              aria-label="Filter vectors"
              placeholder="Filter vectors…"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
            />
          </label>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Vector</th>
                <th>Category</th>
                <th aria-label="Open record" />
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id}>
                  <td className="mono muted">{String(item.id).padStart(3, '0')}</td>
                  <td>
                    <button className="record-link" onClick={() => open('inspect', item.id)}>
                      {item.metadata}
                    </button>
                  </td>
                  <td>
                    <Category item={item} />
                  </td>
                  <td>
                    <button
                      className="icon-btn"
                      aria-label={'Inspect vector ' + item.id}
                      onClick={() => open('inspect', item.id)}
                    >
                      <ArrowUpRight size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <p className="empty">
            {loading
              ? 'Loading vectors…'
              : filter
                ? 'No vectors match this filter.'
                : 'The collection is empty.'}
          </p>
        )}
        <div className="table-foot">
          <span>
            {filtered.length ? currentPage * pageSize + 1 : 0}–
            {Math.min((currentPage + 1) * pageSize, filtered.length)} of {filtered.length} vectors
          </span>
          <div>
            <button
              className="icon-btn"
              aria-label="Previous page"
              disabled={!currentPage}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon-btn"
              aria-label="Next page"
              disabled={currentPage + 1 >= pages}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      </section>
      <details className="panel diagnostics">
        <summary>
          <SlidersHorizontal size={18} />
          <h2>Index diagnostics</h2>
          <ChevronDown size={15} />
        </summary>
        <div className="diag-grid">
          <section>
            <h3>Algorithm benchmark</h3>
            <p className="hint">Compare all three algorithms using the current query settings.</p>
            <button className="button secondary" onClick={compare} disabled={benchBusy}>
              {benchBusy ? 'Benchmarking…' : 'Run benchmark'}
              <ArrowRight size={14} />
            </button>
            {benchError && (
              <p className="error" role="alert">
                {benchError}
              </p>
            )}
            {benchmark && (
              <div className="measurements">
                <p>
                  {benchmark.query} · {benchmark.metric} · k={benchmark.k}
                </p>
                {Object.entries(algorithms).map(([key, name]) => (
                  <div key={key}>
                    <span>{name}</span>
                    <b>{latency(benchmark.data[key + 'Us'])}</b>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section>
            <h3>HNSW layers</h3>
            <div className="measurements">
              {graph?.nodesPerLayer.map((n, i) => (
                <div key={i}>
                  <span>Layer {i}</span>
                  <b>
                    {n} nodes · {graph.edgesPerLayer[i]} edges
                  </b>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h3>Query embedding</h3>
            <p className="hint">{search?.text || 'Run a search to inspect its embedding.'}</p>
            {search && (
              <div className="bars">
                {search.embedding.map((v, i) => (
                  <i
                    key={i}
                    title={'Dimension ' + (i + 1) + ': ' + v.toFixed(3)}
                    style={{
                      height: v * 100 + '%',
                      background: Object.values(categories)[Math.floor(i / 4)].color,
                    }}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </details>
      {dialog === 'add' && (
        <Dialog title="Add vector" onClose={() => !saving && setDialog(null)}>
          <form className="form-stack" onSubmit={insert}>
            <label>
              Description
              <input name="metadata" required autoFocus placeholder="e.g. Graph traversal" />
            </label>
            <label>
              Category
              <select name="category">
                {Object.entries(categories)
                  .filter(([key]) => key !== 'doc')
                  .map(([key, c]) => (
                    <option key={key} value={key}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            {formError && <p className="error">{formError}</p>}
            <button className="button primary" disabled={saving}>
              <Plus size={16} />
              {saving ? 'Adding…' : 'Add vector'}
            </button>
          </form>
        </Dialog>
      )}
      {dialog === 'inspect' && active && (
        <Dialog
          title={'Vector ' + String(active.id).padStart(3, '0')}
          onClose={() => !saving && setDialog(null)}
        >
          <div className="form-stack">
            <Category item={active} />
            <p className="record-detail">{active.metadata}</p>
            <h3>Embedding</h3>
            <code className="coordinates">
              {active.embedding.map((n) => n.toFixed(3)).join('  ')}
            </code>
            {formError && <p className="error">{formError}</p>}
            <button className="button danger" disabled={saving} onClick={remove}>
              <Trash2 size={15} />
              {saving ? 'Deleting…' : 'Delete vector'}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Metric({ icon: Icon, label, value }) {
  return (
    <div className="metric">
      <div className="metric-icon">
        <Icon size={18} />
      </div>
      <div>
        <span>{label}</span>
        <strong>{typeof value === 'number' ? String(value).padStart(2, '0') : value}</strong>
      </div>
    </div>
  );
}
function Category({ item }) {
  const c = categoryOf(item.category);
  return (
    <span
      className="category"
      style={{ '--category-ink': c.ink, '--category-light': c.color, background: c.color + '2f' }}
    >
      <i style={{ background: 'currentColor' }} />
      {c.name}
    </span>
  );
}
