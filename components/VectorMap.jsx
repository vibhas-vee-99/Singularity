import { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, GitFork, Minus, Pause, Play, Plus, Scan } from 'lucide-react';
import { categoryOf, fitProjection, vectorColor } from '../lib/vectors';

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

// Paint traveling pulses separately so the static graph only redraws on interaction.
function EdgeMotion({paths, size, enabled}) {
  const overlay = useRef(null);
  useEffect(() => {
    const el = overlay.current;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.round(size.w * ratio);
    el.height = Math.round(size.h * ratio);
    if (!enabled || !paths.length) return;
    const ctx = el.getContext('2d');
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible=false, frame=0, last=-100;
    function paint(time) {
      if (time-last >= 16) {
        last=time;
        ctx.clearRect(0,0,size.w,size.h);
        ctx.lineCap='round';
        for (const {a,b,length,phase} of paths) {
          const travel = Math.max(1800, length * 11);
          const position = (time / travel + phase) % 1;
          const tail = Math.max(0, position - Math.min(.32, 42 / length));
          const dx = b[0] - a[0], dy = b[1] - a[1];
          const x = a[0] + dx * position, y = a[1] + dy * position;
          const tx = a[0] + dx * tail, ty = a[1] + dy * tail;
          if (position === 0) continue;
          const trail = ctx.createLinearGradient(tx, ty, x, y);
          trail.addColorStop(0, '#f4f1fa00');
          trail.addColorStop(.72, '#e6e3ed');
          trail.addColorStop(1, '#fff');
          ctx.globalAlpha = Math.min(1, position * 16, (1 - position) * 16);
          ctx.strokeStyle = trail;
          ctx.lineWidth = 3;
          ctx.setLineDash([0.1, 7]);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(x, y);
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(x, y, 1.75, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
      frame=requestAnimationFrame(paint);
    }
    function sync() {
      cancelAnimationFrame(frame);
      ctx.clearRect(0,0,size.w,size.h);
      if (visible && !document.hidden && !reduced.matches) frame=requestAnimationFrame(paint);
    }
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
    observer.observe(el);
    reduced.addEventListener('change',sync);
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      observer.disconnect(); cancelAnimationFrame(frame);
      reduced.removeEventListener('change',sync);
      document.removeEventListener('visibilitychange',sync);
    };
  },[paths,size,enabled]);
  return <canvas ref={overlay} className="edge-motion" aria-hidden="true"/>;
}

export default function VectorMap({ items, graph, search, selected, select, loading }) {
  const frame = useRef(null),
    canvas = useRef(null),
    drag = useRef(null);
  const [size, setSize] = useState({ w: 600, h: 380 });
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [links, setLinks] = useState(true);
  const [moving,setMoving] = useState(true);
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
    const left = 40, right = size.w - 40, top = 48, bottom = size.h - 48;
    const scale = Math.min((right-left)/dx, (bottom-top)/dy) * .96 * view.zoom;
    const pixel = ([x, y]) => [
      (left + right) / 2 + view.x + (x - mx) * scale,
      (top + bottom) / 2 + view.y - (y - my) * scale,
    ];
    const nodes = points.map((p) => ({ ...p.item, xy: pixel(p.coords) }));
    return { nodes, origin: pixel([0, 0]), query: query && pixel(query), left, right, top, bottom };
  }, [points, query, size, view]);
  const edges = useMemo(() => {
    const byId = new Map(layout.nodes.map(node=>[node.id,node]));
    const paths=[];
    for (const {src,dst,lyr} of graph?.edges ?? []) {
      const from=byId.get(src), to=byId.get(dst);
      if (lyr!==0 || !from || !to) continue;
      const a=from.xy,b=to.xy;
      const phase=((Math.imul(src,2654435761)^Math.imul(dst,1597334677))>>>0)/4294967296;
      paths.push({a,b,phase, length:Math.hypot(a[0]-b[0],a[1]-b[1])});
    }
    return paths;
  },[graph,layout]);
  const trails=useMemo(()=>edges.filter(edge=>edge.length>20).sort((a,b)=>a.phase-b.phase)
    .filter((_,i,all)=>i % Math.max(1,Math.ceil(all.length/28))===0),[edges]);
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
    if (!nodes.length) return;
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
    line([left, origin[1]], [right, origin[1]], '#8f869f70');
    line([origin[0], top], [origin[0], bottom], '#8f869f70');
    ctx.setLineDash([]);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([0.1, 7]);
    if (links) {
      for (const edge of edges) line(edge.a,edge.b,'#c9c6cfc4');
    }
    if (q) {
      ctx.lineWidth = 3;
      for (const id of hits) if (byId.has(id)) line(q, byId.get(id).xy, '#f4f2f7');
    }
    ctx.restore();
    const groups = new Map();
    for (const node of nodes) {
      const group = groups.get(node.category) || [];
      group.push(node);
      groups.set(node.category, group);
      const [x, y] = node.xy,
        col = vectorColor(node.id);
      const focus = node.id === hover || node.id === selected;
      circle(x, y, focus ? 12 : 8, col + '25');
      circle(x, y, focus ? 6 : 4.5, col);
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
    ctx.font = 'bold 11px ' + getComputedStyle(el).getPropertyValue('--mono').trim();
    ctx.textAlign = 'center';
    const labels=[];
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
      const width = ctx.measureText(text).width;
      x=clamp(x,width/2+8,w-width/2-8);
      let y=Math.min(bottom+12,low+22);
      while (labels.some(label=>Math.abs(label.x-x)<(label.width+width)/2+8 && Math.abs(label.y-y)<15)) y-=16;
      labels.push({x,y,width});
      ctx.fillStyle = '#000';
      ctx.fillRect(x - width / 2 - 3, y - 10, width + 6, 14);
      ctx.fillStyle = '#d6d2dc';
      ctx.fillText(text, x, y);
    }
    ctx.restore();
  }, [layout, size, links, hits, selected, hover, edges]);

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
  return (
    <section className="panel map-panel">
      <div className="card-head">
        <h2>
          Vector space
        </h2>
        <span className="map-projection">Your vectors · PCA 2D</span>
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
        <EdgeMotion paths={trails} size={size} enabled={links && moving}/>
        {items.length > 0 && <>
        <span className="axis axis-y">PC 2 ↑</span>
        <span className="axis axis-x">PC 1 →</span>
        <button
          className={'graph-toggle ' + (links ? 'enabled' : '')}
          aria-pressed={links}
          onClick={() => setLinks(!links)}
        >
          <GitFork size={13} /> Graph links
        </button>
        </>}
        {!items.length && (
          <div className="map-empty">
            <span className="eclipse-mark map-eclipse" aria-hidden="true">
              <img className="brand-mark" src="/eclipse-logo.png" alt="" />
            </span>
            {loading ? 'Loading your vectors…' : 'Your vector map is empty'}
            {!loading && <a href="#documents">Add a document</a>}
          </div>
        )}
        {hovered && <div className="point-tip">{hovered.metadata}</div>}
        {items.length > 0 && <div className="map-tools">
          <button aria-label="Zoom out" disabled={view.zoom <= 0.5} onClick={() => zoom(-0.25)}>
            <Minus />
          </button>
          <button aria-label="Zoom in" disabled={view.zoom >= 3} onClick={() => zoom(0.25)}>
            <Plus />
          </button>
          <button aria-label="Fit to view" onClick={reset}>
            <Scan />
          </button>
          <button className="motion-control" aria-label={moving?'Pause edge motion':'Resume edge motion'} disabled={!links} onClick={()=>setMoving(v=>!v)}>
            {moving?<Pause/>:<Play/>}
          </button>
        </div>}
      </div>
      {items.length > 0 && <div className="legend">
        <span>{items.length} {items.length === 1 ? 'vector' : 'vectors'}</span>
        {search && (
          <span className="query-key">
            <Crosshair size={13} />
            Query
          </span>
        )}
      </div>}
    </section>
  );
}
