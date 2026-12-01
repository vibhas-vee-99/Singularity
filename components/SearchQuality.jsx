import { useState } from 'react';
import { ArrowRight, ChartNoAxesColumn } from 'lucide-react';
import { request, post, latency } from '../lib/api';
import { algorithms } from '../lib/vectors';

function percent(n) {
  return n == null ? '—' : new Intl.NumberFormat('en', {style:'percent', maximumFractionDigits:1}).format(n);
}

// Deterministic off-record probes make repeated runs at different ef comparable.
function probes(items) {
  const count = Math.min(16, items.length);
  return Array.from({length:count}, (_,i) => {
    const start = Math.floor(i * items.length / count);
    const a = items[start].embedding;
    const b = items[(start + Math.max(1, Math.floor(items.length * .37))) % items.length].embedding;
    return a.map((v,d) => .72 * v + .28 * b[d]);
  });
}

function Rankings({name, rows, other, baseline}) {
  const otherIds = new Set(other.map(r=>r.id));
  return <section className="quality-ranks"><h3>{name}</h3>
    <ol>{rows.map(row => {
      const difference = !otherIds.has(row.id);
      return <li key={row.id} className={difference ? 'rank-difference' : ''}>
        <span title={row.metadata}>{row.metadata.split(':')[0]}</span>
        {difference && <strong>{baseline ? 'Missed' : 'Extra'}</strong>}
        <small>{row.distance.toFixed(4)}</small>
      </li>;
    })}</ol></section>;
}

export default function SearchQuality({items, query, embedding, metric, k, ef, ready}) {
  const [scope,setScope] = useState('single');
  const [result,setResult] = useState(null), [busy,setBusy] = useState(false), [error,setError] = useState('');
  const sampleSize = Math.min(items.length,16);

  async function run() {
    setBusy(true); setError('');
    try {
      const data = scope === 'single'
        ? await request('/benchmark?' + new URLSearchParams({v:embedding().join(','), metric,k,ef}))
        : await post('/benchmark/suite',{queries:probes(items),k,ef});
      if (scope === 'single' && !data.runs) throw new Error('Restart with the updated engine to measure recall.');
      setResult({data,scope,query,metric,k});
    } catch(e) { setResult(null);setError(e.message); }
    finally { setBusy(false); }
  }
  return <section className="panel quality">
    <div className="card-head"><h2><ChartNoAxesColumn/>Search quality</h2>
      <div className="quality-switch" role="group" aria-label="Benchmark scope">
        {[['single','Current query'],['suite','Query suite']].map(([key,name])=>
          <button key={key} disabled={busy} aria-pressed={key===scope} onClick={()=>{setScope(key);setError('');}}>{name}</button>)}
      </div>
    </div>
    <div className="quality-control"><div>
      <p>{scope==='single' ? 'Compare HNSW neighbors with exact search.' : 'Compare average recall and search time across all three metrics.'}</p>
      <small>{scope==='single' ? (query || 'Enter a search query above')+' · '+metric : sampleSize+' reproducible probes blended from indexed vectors'} · k {k} · ef {Math.max(k,ef)}</small>
    </div><button className="button secondary" onClick={run} disabled={busy || !ready || !items.length || (scope==='single' && !query)}>
      {busy?'Measuring…':'Run benchmark'}<ArrowRight size={14}/></button></div>
    {error && <p className="error inline" role="alert">{error}</p>}
    {result?.scope===scope && <div aria-live="polite" className="quality-report">
      <div className="report-caption">Measured · {scope==='single'?result.query+' · '+result.metric:result.data.queries+' probes'} · k {result.k} · ef {result.data.ef}</div>
      {scope==='single' ? <>
        <div className="score-line"><div><span>HNSW recall@{result.k}</span><b>{percent(result.data.runs.hnsw.recall)}</b><small>{result.data.runs.hnsw.matched} of {result.data.runs.bruteforce.matches.length} exact neighbors</small></div>
          {Object.entries(algorithms).map(([key,name])=><div key={key}><span>{name}</span><b>{latency(result.data[key+'Us'])}</b></div>)}</div>
        <div className="ranking-pair">
          <Rankings name="Brute force · exact" rows={result.data.runs.bruteforce.matches} other={result.data.runs.hnsw.matches} baseline/>
          <Rankings name="HNSW · approximate" rows={result.data.runs.hnsw.matches} other={result.data.runs.bruteforce.matches}/>
        </div>
      </> : <div className="table-wrap"><table><caption className="suite-caption">Mean recall and latency per query</caption><thead><tr><th>Distance</th>{Object.values(algorithms).map(name=><th key={name}>{name}</th>)}</tr></thead>
      <tbody>{Object.entries(result.data.metrics).map(([m,stats])=><tr key={m}><th>{m}</th>
        {Object.keys(algorithms).map(key=><td key={key}>{percent(stats[key].recall)} <small>{latency(Number(stats[key].meanUs.toFixed(1)))}</small></td>)}</tr>)}</tbody></table></div>}
    </div>}
  </section>;
}
