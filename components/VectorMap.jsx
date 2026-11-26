import { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, GitFork, Minus, Plus, Scan, ScatterChart } from 'lucide-react';
import { categoryOf, fitProjection } from '../lib/vectors';

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

export default function VectorMap({ items, graph, search, selected, select, loading }) {
  const frame = useRef(null),
    canvas = useRef(null),
    drag = useRef(null);
  const [size, setSize] = useState({ w: 600, h: 380 });
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [links, setLinks] = useState(true);
  const [hover, setHover] = useState(null);
  const project = useMemo(() => fitProjection(items), [items]);
  const points = useMemo(
    () => items.map((item) => ({ item, coords: project(item.embedding) })),
    [items, project],
  );
  const query = useMemo(() => search?.embedding && project(search.embedding), [search, project]);
  const hits = useMemo(() => new Set(search?.results.map((r) => r.id)), [search]);
  const layout = useMemo(() => {
    const coords = points.map((p) => p.coords);
    if (query) coords.push(query);
    function range(dim) {
      let min = Infinity,
        max = -Infinity;
      for (const xy of coords) {
        min = Math.min(min, xy[dim]);
        max = Math.max(max, xy[dim]);
      }
      return coords.length ? [(min + max) / 2, Math.max(0.1, max - min)] : [0, 1];
    }
    const [mx, dx] = range(0),
      [my, dy] = range(1);
    const left = 38,
      right = size.w - 25,
      top = 36,
      bottom = size.h - 33;
    const pixel = ([x, y]) => [
      (left + right) / 2 + view.x + ((x - mx) / dx) * (right - left) * 0.76 * view.zoom,
      (top + bottom) / 2 + view.y - ((y - my) / dy) * (bottom - top) * 0.72 * view.zoom,
    ];
    const nodes = points.map((p) => ({ ...p.item, xy: pixel(p.coords) }));
    return { nodes, origin: pixel([0, 0]), query: query && pixel(query), left, right, top, bottom };
  }, [points, query, size, view]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ w: width, h: height });
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = canvas.current,
      ctx = el.getContext('2d');
    const { w, h } = size,
      ratio = window.devicePixelRatio || 1;
    el.width = Math.round(w * ratio);
    el.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const { nodes, origin, query: q, left, right, top, bottom } = layout;
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const line = (a, b, color) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.stroke();
    };
    const circle = (x, y, r, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.setLineDash([3, 6]);
    line([left, origin[1]], [right, origin[1]], '#62728b80');
    line([origin[0], top], [origin[0], bottom], '#62728b80');
    ctx.setLineDash([]);
    if (links) {
      const drawn = new Set();
      for (const { src, dst, lyr } of graph?.edges || []) {
        const key = Math.min(src, dst) + '/' + Math.max(src, dst);
        const a = byId.get(src),
          b = byId.get(dst);
        if (lyr !== 0 || !a || !b || drawn.has(key)) continue;
        drawn.add(key);
        line(
          a.xy,
          b.xy,
          a.category === b.category ? categoryOf(a.category).color + '88' : '#8697b02e',
        );
      }
    }
    if (q) {
      ctx.setLineDash([3, 5]);
      for (const id of hits) if (byId.has(id)) line(q, byId.get(id).xy, '#e1e7f869');
      ctx.setLineDash([]);
    }
    const groups = new Map();
    for (const node of nodes) {
      const group = groups.get(node.category) || [];
      group.push(node);
      groups.set(node.category, group);
      const [x, y] = node.xy,
        col = categoryOf(node.category).color;
      const focus = node.id === hover || node.id === selected;
      circle(x, y, focus ? 12 : 8, col + '20');
      circle(x, y, focus ? 5.5 : 4, col);
      if (hits.has(node.id) || focus) {
        ctx.strokeStyle = focus ? '#fff' : col + '99';
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, 2 * Math.PI);
        ctx.stroke();
      }
    }
    if (q) {
      ctx.save();
      ctx.translate(...q);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#fff';
      ctx.fillRect(-3.5, -3.5, 7, 7);
      ctx.restore();
    }
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    for (const [category, group] of groups) {
      let x = 0,
        low = -Infinity;
      for (const n of group) {
        x += n.xy[0];
        low = Math.max(low, n.xy[1]);
      }
      x /= group.length;
      if (x < left || x > right || low < 0 || low > bottom + 5) continue;
      const text = categoryOf(category).name.toUpperCase();
      const y = Math.min(bottom + 8, low + 23),
        width = ctx.measureText(text).width;
      ctx.fillStyle = '#171e29db';
      ctx.fillRect(x - width / 2 - 3, y - 10, width + 6, 14);
      ctx.fillStyle = categoryOf(category).color;
      ctx.fillText(text, x, y);
    }
    ctx.restore();
  }, [layout, size, links, hits, selected, hover, graph]);

  const reset = () => setView({ zoom: 1, x: 0, y: 0 });
  const zoom = (delta) => setView((v) => ({ ...v, zoom: clamp(v.zoom + delta, 0.5, 3) }));
  function nearest(e) {
    const rect = frame.current.getBoundingClientRect();
    let id = null,
      distance = 13;
    for (const node of layout.nodes) {
      const d = Math.hypot(e.clientX - rect.left - node.xy[0], e.clientY - rect.top - node.xy[1]);
      if (d < distance) {
        distance = d;
        id = node.id;
      }
    }
    return id;
  }
  const hovered = layout.nodes.find((n) => n.id === hover);
  const legend = [...new Set(items.map((i) => i.category))];
  return (
    <section className="panel map-panel">
      <div className="card-head">
        <h2>
          <ScatterChart />
          Vector space
        </h2>
        <span className="tag">2D PCA</span>
      </div>
      <div className="plot" ref={frame}>
        <canvas
          ref={canvas}
          aria-label="Two-dimensional PCA map of the indexed vectors"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, view };
          }}
          onPointerMove={(e) => {
            if (drag.current) {
              const start = drag.current;
              setView({
                ...start.view,
                x: start.view.x + e.clientX - start.x,
                y: start.view.y + e.clientY - start.y,
              });
              setHover(null);
            } else setHover(nearest(e));
          }}
          onPointerUp={(e) => {
            const start = drag.current;
            drag.current = null;
            if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4)
              select(nearest(e));
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onPointerLeave={() => setHover(null)}
        />
        <span className="axis axis-y">PC 2 ↑</span>
        <span className="axis axis-x">PC 1 →</span>
        <button
          className={'graph-toggle ' + (links ? 'enabled' : '')}
          aria-pressed={links}
          onClick={() => setLinks(!links)}
        >
          <GitFork size={13} /> Graph links
        </button>
        {!items.length && (
          <div className="map-empty">
            {loading ? 'Loading the index…' : 'No vectors to display'}
          </div>
        )}
        {hovered && <div className="point-tip">{hovered.metadata}</div>}
        <div className="map-tools">
          <button aria-label="Zoom out" disabled={view.zoom <= 0.5} onClick={() => zoom(-0.25)}>
            <Minus />
          </button>
          <button aria-label="Zoom in" disabled={view.zoom >= 3} onClick={() => zoom(0.25)}>
            <Plus />
          </button>
          <button aria-label="Fit to view" onClick={reset}>
            <Scan />
          </button>
        </div>
      </div>
      <div className="legend">
        {legend.map((key) => (
          <span key={key}>
            <i style={{ background: categoryOf(key).color }} />
            {categoryOf(key).name}
          </span>
        ))}
        {search && (
          <span className="query-key">
            <Crosshair size={13} />
            Query
          </span>
        )}
      </div>
    </section>
  );
}
