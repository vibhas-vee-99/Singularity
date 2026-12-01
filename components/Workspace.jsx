'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, BookOpen, Orbit, RefreshCw, ScanLine, Sparkles } from 'lucide-react';
import { post, request } from '../lib/api';
import Explorer from './Explorer';
import DocumentMap from './DocumentMap';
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
    [answerMap, setAnswerMap] = useState(null);
  const [startingOllama, setStartingOllama] = useState(false);
  const [ollamaError, setOllamaError] = useState('');
  const [mapMode, setMapMode] = useState('documents');
  const [answerVersion, setAnswerVersion] = useState(0);
  const version = useRef(0),
    statusId = useRef(0);
  const masthead = useRef(null);
  useEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      root.style.setProperty('--mast-height', masthead.current.offsetHeight + 'px');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(masthead.current);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--mast-height');
    };
  }, []);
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
  async function startOllama() {
    setStartingOllama(true);
    setOllamaError('');
    try {
      await post('/ollama/start', {});
    } catch (e) {
      setOllamaError(e.message);
    } finally {
      await refreshStatus();
      setStartingOllama(false);
    }
  }
  function onAnswer(question, contexts) {
    setAnswerMap({ question, contexts });
    setAnswerVersion((v) => v + 1);
    setMapMode('documents');
  }
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="masthead" ref={masthead}>
        <div className="mast-inner">
          <a className="brand" href="#explorer" aria-label="Singularity home">
            <span className="black-hole-logo" aria-hidden="true">
              <span className="black-hole-light">
                <span className="black-hole-art">
                  <span className="black-hole-accretion" />
                </span>
                <span className="black-hole-rays" />
              </span>
            </span>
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
        <div className="explorer-page" hidden={tab !== 'explorer'}>
          <div className="map-toolbar">
            <div className="map-mode" role="group" aria-label="Explorer view">
              <button
                aria-pressed={mapMode === 'documents'}
                onClick={() => setMapMode('documents')}
              >
                Document search
              </button>
              <button aria-pressed={mapMode === 'vectors'} onClick={() => setMapMode('vectors')}>
                Vector index
              </button>
            </div>
          </div>
          <div hidden={mapMode !== 'documents'}>
            <DocumentMap
              key={answerVersion}
              items={items}
              ready={ready}
              initialResult={answerMap}
            />
          </div>
          {mapMode === 'vectors' && (
            <Explorer
              items={items}
              graph={graph}
              loading={loading}
              ready={ready}
              refresh={refreshIndex}
              search={search}
              setSearch={setSearch}
              mapSearch={search}
            />
          )}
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
        <div className="ollama-controls">
          {ollamaError && !status?.ollamaAvailable && <span role="alert">{ollamaError}</span>}
          <span role="status">
            {startingOllama ? 'Starting Ollama…'
              : status?.ollamaAvailable ? 'Ollama online'
              : status ? 'Ollama offline' : 'Model status unavailable'}
          </span>
          {status?.canStartOllama && !status.ollamaAvailable && (
            <button type="button" className="button ollama-start" onClick={startOllama} disabled={startingOllama}>
              Start Ollama
            </button>
          )}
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
        </div>
      </footer>
    </>
  );
}
