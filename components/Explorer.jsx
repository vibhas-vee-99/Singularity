import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Clock3,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { latency, post, request } from '../lib/api';
import { algorithms, categories, categoryOf, embed, vectorColor } from '../lib/vectors';
import VectorMap from './VectorMap';
import Dialog from './Dialog';
import SearchQuality from './SearchQuality';

const initialQuery = 'Binary search tree';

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
  const [ef,setEf] = useState(64);
  const [activeId, setActiveId] = useState(null),
    [dialog, setDialog] = useState(null);
  const [saving, setSaving] = useState(false),
    [formError, setFormError] = useState('');
  const started = useRef(false),
    serial = useRef(0);
  const active = items.find((item) => item.id === activeId);
  const mapItems = useMemo(() => items.filter(item => item.isDemo === false), [items]);
  const visibleSearch = mapSearch?.results.some(row => row.isDemo === false) ? mapSearch : null;
  function queryEmbedding(query) {
    const name = query.trim().toLowerCase();
    const record = items.find(
      (item) => item.metadata.split(':', 1)[0].trim().toLowerCase() === name,
    );
    return record?.embedding ?? embed(query);
  }

  async function runSearch(query, algorithm, distance, count, breadth = ef) {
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
        ef: breadth,
        metric: distance,
        algo: algorithm,
      });
      const data = await request('/search?' + params);
      if (run === serial.current)
        setSearch({ ...data, text: query, embedding, metric: distance, algo: algorithm, k: count, ef: breadth });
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
      await refresh();
      if (search) await runSearch(search.text, search.algo, search.metric, search.k, search.ef);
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
      <div className="hero explorer-heading">
        <div><h1>Vector explorer</h1>
          <div className="index-meta"><span><b>{ready ? mapItems.length : '—'}</b> on map</span>
          <span><b>{items[0]?.embedding.length ?? (ready ? 16 : '—')}</b> dimensions</span>
          <span><b>{ready ? items.length : '—'}</b> in index</span></div>
        </div>
        <button className="button primary" onClick={() => open('add')}><Plus size={16}/>Add vector</button>
      </div>
      <div className="explore-grid">
        <VectorMap
          items={mapItems}
          graph={graph}
          search={visibleSearch}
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
                placeholder="Enter a conceptâ€¦"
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
                <select value={k} onChange={(e) => { const count=Number(e.target.value); setK(count); setEf(v=>Math.max(v,count)); }}>
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i}>{i + 1}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="breadth">HNSW search breadth <span>ef</span>
              <select value={ef} onChange={e=>setEf(Number(e.target.value))}>
                {Array.from(new Set([k,8,16,32,64,128,256,ef])).filter(n=>n>=k).sort((a,b)=>a-b).map(n=><option key={n}>{n}</option>)}
              </select>
            </label>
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
                    <i style={{ background: vectorColor(r.id) }} />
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
                  ? 'Searchingâ€¦'
                  : search
                    ? 'No matches found.'
                    : 'Search for a concept to see ranked matches.'}
              </p>
            )}
          </div>
        </section>
      </div>
      <SearchQuality items={items} query={text.trim()} embedding={()=>queryEmbedding(text.trim())} metric={metric} k={k} ef={ef} ready={ready}/>
      <details className="panel diagnostics">
        <summary>
          <SlidersHorizontal size={18} />
          <h2>Index diagnostics</h2>
          <ChevronDown size={15} />
        </summary>
        <div className="diag-grid">
          <section>
            <h3>HNSW layers</h3>
            <div className="measurements">
              {graph?.nodesPerLayer.map((n, i) => (
                <div key={i}>
                  <span>Layer {i}</span>
                  <b>
                    {n} nodes Â· {graph.edgesPerLayer[i]} edges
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
              {saving ? 'Addingâ€¦' : 'Add vector'}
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
              {saving ? 'Deletingâ€¦' : 'Delete vector'}
            </button>
          </div>
        </Dialog>
      )}
    </>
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
