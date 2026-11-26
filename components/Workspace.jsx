'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, BookOpen, Orbit, RefreshCw, ScanLine, Sparkles } from 'lucide-react';
import { request } from '../lib/api';
import { embed } from '../lib/vectors';
import Explorer from './Explorer';
import ThemeToggle from './ThemeToggle';
import { Assistant, Documents } from './Knowledge';

const tabs = [
  ['explorer', 'Explorer', Orbit],
  ['documents', 'Documents', BookOpen],
  ['ask', 'Ask AI', Sparkles],
];

export default function Workspace() {
  const [tab, setTab] = useState('explorer'),
    [items, setItems] = useState([]),
    [graph, setGraph] = useState(null);
  const [loading, setLoading] = useState(true),
    [ready, setReady] = useState(false),
    [error, setError] = useState('');
  const [status, setStatus] = useState(null),
    [search, setSearch] = useState(null),
    [ragMap, setRagMap] = useState(null);
  const version = useRef(0),
    statusId = useRef(0);
  const refreshIndex = useCallback(async () => {
    const id = ++version.current;
    setLoading(true);
    try {
      const [vectors, structure] = await Promise.all([request('/items'), request('/hnsw-info')]);
      if (id === version.current) {
        setItems(vectors);
        setGraph(structure);
        setReady(true);
        setError('');
      }
    } catch (e) {
      if (id === version.current) {
        setReady(false);
        setError(e.message);
      }
    } finally {
      if (id === version.current) setLoading(false);
    }
  }, []);
  const refreshStatus = useCallback(async () => {
    const id = ++statusId.current;
    try {
      const data = await request('/status');
      if (id === statusId.current) setStatus(data);
    } catch {
      if (id === statusId.current) setStatus(null);
    }
  }, []);
  useEffect(() => {
    const readHash = () => {
      const key = window.location.hash.slice(1);
      if (key === 'main') return;
      setTab(tabs.some((t) => t[0] === key) ? key : 'explorer');
    };
    readHash();
    window.addEventListener('hashchange', readHash);
    refreshIndex();
    return () => window.removeEventListener('hashchange', readHash);
  }, [refreshIndex]);
  useEffect(() => {
    refreshStatus();
  }, [tab, refreshStatus]);
  function onAnswer(question, contexts) {
    const records = items.filter(
      (item) =>
        item.category === 'doc' &&
        contexts.some((c) => c.title === item.metadata || c.title.startsWith(item.metadata + ' [')),
    );
    setRagMap({ embedding: embed(question), results: records });
  }
  function updateSearch(value) {
    setRagMap(null);
    setSearch(value);
  }
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="masthead">
        <div className="mast-inner">
          <a className="brand" href="#explorer" aria-label="Singularity home">
            <img className="brand-mark" src="/eclipse-logo.png" width="38" height="38" alt="" />
            Singularity
          </a>
          <nav aria-label="Workspace navigation">
            {tabs.map(([key, label, Icon]) => (
              <a
                key={key}
                className={tab === key ? 'current' : ''}
                aria-current={tab === key ? 'page' : undefined}
                href={'#' + key}
              >
                <Icon size={16} />
                {label}
              </a>
            ))}
          </nav>
          <div className="mast-actions">
            <ThemeToggle />
            <div className="engine">
              <i className={ready ? 'up' : ''} />
              {loading ? 'Connecting' : ready ? 'Engine online' : 'Engine offline'}
            </div>
          </div>
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        <div className="breadcrumb">
          <span className="workspace-symbol">
            <ScanLine size={14} />
          </span>
          Workspace<span>/</span>
          <b>{tabs.find((t) => t[0] === tab)[1]}</b>
        </div>
        {error && (
          <div className="offline" role="alert">
            <span>{error}</span>
            <button
              onClick={() => {
                refreshIndex();
                refreshStatus();
              }}
            >
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        )}
        <div hidden={tab !== 'explorer'}>
          <Explorer
            items={items}
            graph={graph}
            loading={loading}
            ready={ready}
            refresh={refreshIndex}
            search={search}
            setSearch={updateSearch}
            mapSearch={ragMap || search}
          />
        </div>
        <div hidden={tab !== 'documents'}>
          <Documents visible={tab === 'documents'} status={status} refreshIndex={refreshIndex} />
        </div>
        <div hidden={tab !== 'ask'}>
          <Assistant status={status} onAnswer={onAnswer} />
        </div>
      </main>
      <footer>
        <span>
          <Activity size={14} />
          Local vector engine
        </span>
        <span>
          {status
            ? status.ollamaAvailable
              ? 'Ollama online'
              : 'Ollama offline'
            : 'Model status unavailable'}
          <button
            className="icon-btn"
            aria-label="Refresh engine status"
            onClick={() => {
              refreshIndex();
              refreshStatus();
            }}
          >
            <RefreshCw size={13} />
          </button>
        </span>
      </footer>
    </>
  );
}
