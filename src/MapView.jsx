import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { VB_H, VB_W, pointAlong, projectNorm, unprojectNorm } from "./geo.js";

function computeFit(vw, vh) {
  const aspect = VB_W / VB_H;
  if (vw / vh > aspect) {
    const fitH = vh;
    const fitW = fitH * aspect;
    return { fitW, fitH, tx: (vw - fitW) / 2, ty: 0 };
  }
  const fitW = vw;
  const fitH = fitW / aspect;
  return { fitW, fitH, tx: 0, ty: (vh - fitH) / 2 };
}

function clampView(v) {
  const mw = v.fitW * v.z;
  const mh = v.fitH * v.z;
  const margin = 40;
  let tx = v.tx;
  let ty = v.ty;
  if (mw <= v.vw) tx = (v.vw - mw) / 2;
  else tx = Math.min(margin, Math.max(v.vw - mw - margin, tx));
  if (mh <= v.vh) ty = (v.vh - mh) / 2;
  else ty = Math.min(margin, Math.max(v.vh - mh - margin, ty));
  return { ...v, tx, ty };
}

function ringPath(ring, close) {
  const d = ring
    .map((pair, i) => {
      const [nx, ny] = projectNorm(pair[0], pair[1]);
      return `${i === 0 ? "M" : "L"}${nx * VB_W} ${ny * VB_H}`;
    })
    .join(" ");
  return close ? `${d} Z` : d;
}

export default function MapView({
  shapes = [],
  waters = [],
  pins = [],
  hiRes,
  tapEnabled,
  onTap,
  onPin,
  focus,
  focusKey,
  journey,
}) {
  const vpRef = useRef(null);
  const viewRef = useRef(null);
  const [view, setView] = useState(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);

  const commit = (next) => {
    const clamped = clampView(next);
    viewRef.current = clamped;
    setView(clamped);
  };

  useLayoutEffect(() => {
    const el = vpRef.current;
    const apply = () => {
      const rect = el.getBoundingClientRect();
      const prev = viewRef.current;
      const fit = computeFit(rect.width, rect.height);
      if (!prev) {
        commit({ ...fit, z: 1, vw: rect.width, vh: rect.height });
        return;
      }
      if (Math.abs(prev.vw - rect.width) + Math.abs(prev.vh - rect.height) < 1) return;
      if (prev.z === 1) {
        commit({ ...fit, z: 1, vw: rect.width, vh: rect.height });
        return;
      }
      const cx = (prev.vw / 2 - prev.tx) / (prev.fitW * prev.z);
      const cy = (prev.vh / 2 - prev.ty) / (prev.fitH * prev.z);
      commit({
        ...fit,
        vw: rect.width,
        vh: rect.height,
        z: prev.z,
        tx: rect.width / 2 - cx * fit.fitW * prev.z,
        ty: rect.height / 2 - cy * fit.fitH * prev.z,
      });
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const toScreen = (lon, lat) => {
    const v = viewRef.current;
    const [nx, ny] = projectNorm(lon, lat);
    return { x: v.tx + nx * v.fitW * v.z, y: v.ty + ny * v.fitH * v.z };
  };

  const zoomAt = (sx, sy, newZ) => {
    const v = viewRef.current;
    if (!v) return;
    const z = Math.max(1, Math.min(10, newZ));
    const nx = (sx - v.tx) / (v.fitW * v.z);
    const ny = (sy - v.ty) / (v.fitH * v.z);
    commit({ ...v, z, tx: sx - nx * v.fitW * z, ty: sy - ny * v.fitH * z });
  };

  const fit = () => {
    const v = viewRef.current;
    if (!v) return;
    const next = computeFit(v.vw, v.vh);
    commit({ ...next, z: 1, vw: v.vw, vh: v.vh });
  };

  useEffect(() => {
    if (!focus) return;
    let frame = 0;
    let id = 0;
    const aim = () => {
      const v = viewRef.current;
      if (!v) {
        if (frame++ < 30) id = requestAnimationFrame(aim);
        return;
      }
      const z = Math.max(1, Math.min(10, focus[2] || 2));
      const [nx, ny] = projectNorm(focus[0], focus[1]);
      commit({ ...v, z, tx: v.vw / 2 - nx * v.fitW * z, ty: v.vh / 2 - ny * v.fitH * z });
    };
    aim();
    return () => cancelAnimationFrame(id);
  }, [focusKey]);

  useEffect(() => {
    const el = vpRef.current;
    const onWheel = (event) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const dy = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const v = viewRef.current;
      if (!v) return;
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, v.z * Math.exp(-dy * 0.0014));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const localPoint = (event) => {
    const rect = vpRef.current.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event) => {
    if (event.target.closest("button")) return;
    vpRef.current.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, localPoint(event));
    const pts = [...pointers.current.values()];
    const v = viewRef.current;
    if (pts.length === 2) {
      gesture.current = {
        pinch: true,
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        z: v.z,
        tx: v.tx,
        ty: v.ty,
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
      };
    } else {
      const p = pts[0];
      gesture.current = { pinch: false, x: p.x, y: p.y, tx: v.tx, ty: v.ty, moved: false };
    }
  };

  const onPointerMove = (event) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, localPoint(event));
    const g = gesture.current;
    const v = viewRef.current;
    if (!g || !v) return;
    const pts = [...pointers.current.values()];
    if (g.pinch && pts.length >= 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const z = Math.max(1, Math.min(10, g.z * (dist / g.dist)));
      const nx = (g.mid.x - g.tx) / (v.fitW * g.z);
      const ny = (g.mid.y - g.ty) / (v.fitH * g.z);
      commit({ ...v, z, tx: mid.x - nx * v.fitW * z, ty: mid.y - ny * v.fitH * z });
      return;
    }
    if (!g.pinch) {
      const p = pointers.current.get(event.pointerId);
      const dx = p.x - g.x;
      const dy = p.y - g.y;
      if (dx * dx + dy * dy > 36) g.moved = true;
      commit({ ...v, tx: g.tx + dx, ty: g.ty + dy });
    }
  };

  const finishTap = (sx, sy) => {
    if (!tapEnabled || !onTap || !viewRef.current) return;
    const v = viewRef.current;
    const nx = (sx - v.tx) / (v.fitW * v.z);
    const ny = (sy - v.ty) / (v.fitH * v.z);
    if (nx < -0.02 || ny < -0.02 || nx > 1.02 || ny > 1.02) return;
    const [lon, lat] = unprojectNorm(nx, ny);
    onTap({ lon, lat, sx, sy, toScreen });
  };

  const onPointerUp = (event) => {
    const g = gesture.current;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size === 0) {
      if (g && !g.pinch && !g.moved) finishTap(g.x, g.y);
      gesture.current = null;
    }
  };

  const base = import.meta.env.BASE_URL;
  const res = hiRes ? "1600" : "900";
  const px = (n) => (view ? (n * VB_W) / (view.fitW * view.z) : n);

  const labels = [];
  if (view) {
    const near = 54;
    const consider = (entry) => {
      const crowded = labels.findIndex(
        (other) => Math.abs(other.pos.x - entry.pos.x) < near && Math.abs(other.pos.y - entry.pos.y) < near * 0.7,
      );
      if (crowded >= 0 && !entry.emphasis) return;
      if (crowded >= 0 && entry.emphasis && !labels[crowded].emphasis) labels.splice(crowded, 1);
      else if (crowded >= 0) return;
      labels.push(entry);
    };
    for (const shape of shapes) {
      if (!shape.labeled) continue;
      const at = shape.item.labelAt || shape.item.anchor;
      if (!at) continue;
      consider({
        key: shape.item.id,
        item: shape.item,
        pos: toScreen(at[0], at[1]),
        emphasis: shape.role === "emphasis",
      });
    }
    for (const pin of pins) {
      if (!pin.label) continue;
      consider({
        key: `p-${pin.item.id}`,
        item: pin.item,
        pos: toScreen(pin.item.anchor[0], pin.item.anchor[1]),
        emphasis: true,
      });
    }
  }

  let scalePx = 80;
  if (view) {
    const midLat = 31.7;
    const midLon = 35.1;
    const a = toScreen(midLon, midLat);
    const b = toScreen(midLon + 25 / (69 * Math.cos((midLat * Math.PI) / 180)), midLat);
    scalePx = Math.max(36, Math.min(140, Math.hypot(b.x - a.x, b.y - a.y)));
  }

  const walker = view && journey?.line ? toScreen(...pointAlong(journey.line, journey.t || 0)) : null;

  const drawShape = (shape, keyPrefix) => {
    const item = shape.item;
    const opacity = shape.role === "ghost" ? 0.28 : shape.role === "dim" ? 0.45 : 1;
    return (
      <g key={`${keyPrefix}-${item.id}`} className="fade-in" opacity={opacity}>
        {item.polygons?.map((ring, index) => (
          <path
            key={index}
            d={ringPath(ring, true)}
            fill={item.fill || "rgba(255,255,255,0.2)"}
            stroke={item.stroke || "rgba(255,255,255,0.75)"}
            strokeWidth={px(shape.role === "emphasis" ? 2.6 : 1.2)}
            strokeLinejoin="round"
          />
        ))}
        {item.lines?.map((line, index) => {
          const width = item.prominent ? (shape.role === "emphasis" ? 7 : 5) : shape.role === "emphasis" ? 4.5 : 3;
          const d = ringPath(line, false);
          return (
            <g key={`ln${index}`}>
              <path d={d} fill="none" stroke={item.halo || "rgba(0,0,0,0.65)"} strokeWidth={px(width + 3.5)} strokeLinecap="round" strokeLinejoin="round" />
              <path d={d} fill="none" stroke={item.stroke || "#8fd4c4"} strokeWidth={px(width)} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <div
      className="map-vp"
      ref={vpRef}
      tabIndex={0}
      role="application"
      aria-label="Map of Israel. Drag to move. Plus and minus zoom."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {view && (
        <div
          className="map-world"
          style={{ width: view.fitW, height: view.fitH, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.z})` }}
        >
          <img
            className="map-base"
            src={`${base}basemap/relief-${res}.jpg`}
            alt="Relief map of Israel, from the Mediterranean to Transjordan and from Mount Hermon to the Gulf of Aqaba. No place names."
            draggable="false"
          />
          <svg className="map-svg" viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="none">
            {waters.map((shape) => drawShape(shape, "w"))}
            {shapes.map((shape) => drawShape(shape, "s"))}
            {journey?.line && (
              <path
                d={ringPath(journey.line, false)}
                fill="none"
                stroke="#f3ddb6"
                strokeWidth={px(4)}
                strokeDasharray={`${px(10)} ${px(8)}`}
                strokeLinecap="round"
              />
            )}
          </svg>
        </div>
      )}

      {view &&
        labels.map((label) => (
          <div key={label.key} className={label.emphasis ? "map-label is-emphasis" : "map-label"} style={{ left: label.pos.x, top: label.pos.y }}>
            <span className="map-name">{label.item.short || label.item.name}</span>
            {label.item.biblical && <span className="map-bib">{label.item.biblical}</span>}
          </div>
        ))}

      {view &&
        pins.map((pin) => {
          const pos = toScreen(pin.item.anchor[0], pin.item.anchor[1]);
          return (
            <button
              key={pin.item.id}
              type="button"
              className={`pin pin-${pin.state || "idle"}`}
              style={{ left: pos.x, top: pos.y }}
              aria-label={pin.item.name}
              aria-pressed={pin.state === "selected"}
              onClick={() => onPin?.(pin.item.id)}
            >
              <span className="pin-dot" />
            </button>
          );
        })}

      {walker && <div className="walker" style={{ left: walker.x, top: walker.y }} />}

      <div className="zoom-controls">
        <button type="button" aria-label="Zoom in" onClick={() => view && zoomAt(view.vw / 2, view.vh / 2, view.z * 1.35)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => view && zoomAt(view.vw / 2, view.vh / 2, view.z / 1.35)}>−</button>
        <button type="button" aria-label="Fit the whole land" onClick={fit}>Fit</button>
      </div>
      <div className="scale-bar" aria-hidden="true">
        <i style={{ width: scalePx }} />
        25 miles
      </div>
    </div>
  );
}

