import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { VB_H, VB_W, pointAlong, projectNorm, unprojectNorm } from "./geo.js";
import { waterGeometry } from "./data/waters.js";

const COAST = waterGeometry.mediterranean
  .filter(([lon]) => lon > 33.9)
  .map(([lon, lat]) => ({ lon, lat }))
  .sort((a, b) => b.lat - a.lat);

function coastLonAt(lat) {
  if (!COAST.length || lat > COAST[0].lat + 0.02 || lat < COAST[COAST.length - 1].lat - 0.01) return null;
  if (lat >= COAST[0].lat) return COAST[0].lon;
  for (let i = 1; i < COAST.length; i++) {
    const a = COAST[i - 1];
    const b = COAST[i];
    if (lat <= a.lat && lat >= b.lat) {
      const t = (a.lat - lat) / (a.lat - b.lat || 1);
      return a.lon + (b.lon - a.lon) * t;
    }
  }
  return COAST[COAST.length - 1].lon;
}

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

const MAJOR = new Set(["dan", "capernaum", "megiddo", "jerusalem", "jericho", "hebron", "beersheba", "gaza", "nazareth", "bethlehem"]);

function wantsLabel(pin, z) {
  if (pin.state === "selected" || pin.state === "target") return true;
  if (pin.label) return true;
  if (z >= 2.45) return true;
  if (z >= 1.55 && (pin.item.rank === 1 || pin.item.quiz)) return true;
  if (z < 1.2 && MAJOR.has(pin.item.id) && pin.item.rank === 1) return false;
  return false;
}

function labelWidth(name) {
  return Math.min(148, Math.max(52, name.length * 7.1 + 14));
}

function labelHalfHeight(view) {
  return view.vw < 860 ? 9 : 11;
}

function sideFor(pin) {
  const lon = pin.item.anchor?.[0] ?? pin.item.point?.[0] ?? 35;
  return lon >= 35.42 ? "east" : "west";
}

function stackSide(items, top, bottom, gap, reset = true) {
  const sorted = items.slice().sort((a, b) => a.pinY - b.pinY || a.name.localeCompare(b.name));
  if (!sorted.length) return sorted;
  const room = Math.max(0, bottom - top);
  const step = sorted.length > 1 ? Math.min(gap, Math.max(18, room / (sorted.length - 1))) : gap;
  for (const item of sorted) {
    const anchor = reset || item.y == null ? item.pinY : item.y;
    item.y = Math.min(bottom, Math.max(top, anchor));
  }
  for (let iter = 0; iter < 18; iter++) {
    for (let i = 1; i < sorted.length; i++) {
      const overlap = sorted[i - 1].y + step - sorted[i].y;
      if (overlap > 0.4) {
        sorted[i - 1].y -= overlap / 2;
        sorted[i].y += overlap / 2;
      }
    }
    if (sorted[0].y < top) {
      const shift = top - sorted[0].y;
      for (const item of sorted) item.y += shift;
    }
    const last = sorted[sorted.length - 1];
    if (last.y > bottom) {
      const shift = last.y - bottom;
      for (const item of sorted) item.y -= shift;
    }
    if (sorted[0].y < top) sorted[0].y = top;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].y < sorted[i - 1].y + step) sorted[i].y = sorted[i - 1].y + step;
    }
    if (sorted[sorted.length - 1].y > bottom) {
      sorted[sorted.length - 1].y = bottom;
      for (let i = sorted.length - 2; i >= 0; i--) {
        if (sorted[i].y > sorted[i + 1].y - step) sorted[i].y = sorted[i + 1].y - step;
      }
      if (sorted[0].y < top) {
        sorted[0].y = top;
        for (let i = 1; i < sorted.length; i++) sorted[i].y = sorted[i - 1].y + step;
      }
    }
  }
  return sorted;
}

function latAtScreenY(view, sy) {
  const ny = (sy - view.ty) / (view.fitH * view.z);
  return unprojectNorm(0.5, ny)[1];
}

function shoreXAt(view, sy, toScreen) {
  const lat = latAtScreenY(view, sy);
  const lon = coastLonAt(lat);
  if (lon == null) return null;
  return toScreen(lon, lat).x;
}

function shoreNear(view, sy, toScreen) {
  const direct = shoreXAt(view, sy, toScreen);
  if (direct != null) return direct;
  for (let dy = 8; dy <= 140; dy += 8) {
    const north = shoreXAt(view, sy - dy, toScreen);
    if (north != null) return north;
    const south = shoreXAt(view, sy + dy, toScreen);
    if (south != null) return south;
  }
  return null;
}

function labelBox(item, halfH) {
  return {
    left: item.side === "west" ? item.x - item.width : item.x,
    right: item.side === "west" ? item.x : item.x + item.width,
    top: item.y - halfH,
    bottom: item.y + halfH,
  };
}

function pinGap(item, pos, halfH) {
  const box = labelBox(item, halfH);
  const dx = pos.x < box.left ? box.left - pos.x : pos.x > box.right ? pos.x - box.right : 0;
  const dy = pos.y < box.top ? box.top - pos.y : pos.y > box.bottom ? pos.y - box.bottom : 0;
  if (dx === 0 && dy === 0) return 0;
  return Math.hypot(dx, dy);
}

function labelHitsPin(item, pos, halfH, pad) {
  return pinGap(item, pos, halfH) < pad;
}

function placeLabel(item, side, view, toScreen) {
  if (side === "west") {
    const margin = item.width + 10;
    const shore = shoreNear(view, item.y, toScreen);
    let right = item.pinX - 22;
    if (shore != null && shore >= margin + 6) right = Math.min(right, shore - 12);
    else right = Math.min(right, margin);
    if (item.pinX - 16 >= margin) right = Math.min(right, item.pinX - 16);
    right = Math.max(right, margin);
    item.x = Math.min(right, view.vw - 8);
  } else {
    item.x = item.pinX + 20;
    if (item.x + item.width > view.vw - 8) item.x = Math.max(8, view.vw - 8 - item.width);
    item.x = Math.max(item.pinX + 16, item.x);
    if (item.x + item.width > view.vw - 8) item.x = Math.max(8, view.vw - 8 - item.width);
  }
}

const PIN_CLEAR = 12;

function clearPins(item, pinScreen, side, view, halfH) {
  const minX = item.width + 8;
  const maxX = view.vw - 8;
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (const { pos } of pinScreen) {
      if (!labelHitsPin(item, pos, halfH, PIN_CLEAR)) continue;
      const box = labelBox(item, halfH);
      if (side === "west" && pos.x >= box.left - 2) {
        const next = Math.min(item.x, pos.x - PIN_CLEAR);
        if (next >= minX && next < item.x - 0.5) {
          item.x = next;
          moved = true;
        }
      } else if (side === "east" && pos.x <= box.right + 2) {
        const next = Math.max(item.x, pos.x + PIN_CLEAR);
        if (next + item.width <= maxX && next > item.x + 0.5) {
          item.x = next;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return pinScreen.some(({ pos }) => labelHitsPin(item, pos, halfH, PIN_CLEAR));
}

function nudgeOffPins(item, pinScreen, halfH, top, bottom) {
  for (let pass = 0; pass < 6; pass++) {
    const hit = pinScreen.find(({ pos }) => labelHitsPin(item, pos, halfH, PIN_CLEAR));
    if (!hit) return;
    const clear = halfH + PIN_CLEAR + 2;
    const up = hit.pos.y - clear;
    const down = hit.pos.y + clear;
    const preferUp = Math.abs(item.pinY - hit.pos.y) < 1 ? item.y <= hit.pos.y : Math.abs(up - item.pinY) <= Math.abs(down - item.pinY);
    const first = preferUp ? up : down;
    const second = preferUp ? down : up;
    if (first >= top && first <= bottom) item.y = first;
    else if (second >= top && second <= bottom) item.y = second;
    else item.y = Math.min(bottom, Math.max(top, first));
  }
}

function aimLeader(item) {
  const dx = item.pinX - item.x;
  const dy = item.pinY - item.y;
  const len = Math.hypot(dx, dy) || 1;
  const stop = Math.min(8, Math.max(5, len * 0.18));
  item.x1 = item.pinX - (dx / len) * stop;
  item.y1 = item.pinY - (dy / len) * stop;
  item.x2 = item.x;
  item.y2 = item.y;
}

function layoutCallouts(pinScreen, view, toScreen) {
  const halfH = labelHalfHeight(view);
  const gap = halfH * 2 + (view.vw < 520 ? 14 : 16);
  const top = 12;
  const bottom = view.vh - 62;
  const chosen = pinScreen.filter(({ pin, pos }) => {
    if (!pin.item.anchor) return false;
    if (pos.x < -8 || pos.y < -8 || pos.x > view.vw + 8 || pos.y > view.vh + 8) return false;
    return wantsLabel(pin, view.z);
  });
  const sides = { west: [], east: [] };
  for (const { pin, pos } of chosen) {
    const name = pin.item.short || pin.item.name;
    sides[sideFor(pin)].push({
      key: pin.item.id,
      name,
      pinX: pos.x,
      pinY: pos.y,
      width: labelWidth(name),
      active: pin.state === "selected" || pin.state === "target",
      side: sideFor(pin),
    });
  }
  const out = [];
  for (const side of ["west", "east"]) {
    const stacked = stackSide(sides[side], top, bottom, gap);
    for (let pass = 0; pass < 8; pass++) {
      let blockedAny = false;
      for (const item of stacked) {
        placeLabel(item, side, view, toScreen);
        clearPins(item, pinScreen, side, view, halfH);
      }
      for (const item of stacked) {
        if (!pinScreen.some(({ pos }) => labelHitsPin(item, pos, halfH, PIN_CLEAR))) continue;
        nudgeOffPins(item, pinScreen, halfH, top, bottom);
        blockedAny = true;
      }
      if (!blockedAny) break;
      for (let i = stacked.length - 2; i >= 0; i--) {
        if (stacked[i].y > stacked[i + 1].y - gap) stacked[i].y = stacked[i + 1].y - gap;
      }
      for (let i = 1; i < stacked.length; i++) {
        if (stacked[i].y < stacked[i - 1].y + gap) stacked[i].y = stacked[i - 1].y + gap;
      }
      if (stacked.length && stacked[stacked.length - 1].y > bottom) {
        stacked[stacked.length - 1].y = bottom;
        for (let i = stacked.length - 2; i >= 0; i--) {
          if (stacked[i].y > stacked[i + 1].y - gap) stacked[i].y = stacked[i + 1].y - gap;
        }
      }
      if (stacked.length && stacked[0].y < top) {
        const shift = top - stacked[0].y;
        for (const item of stacked) item.y += shift;
      }
    }
    for (const item of stacked) {
      placeLabel(item, side, view, toScreen);
      clearPins(item, pinScreen, side, view, halfH);
      if (side === "west") item.x = Math.max(item.width + 8, Math.min(item.x, view.vw - 8));
      else item.x = Math.max(8, Math.min(item.x, view.vw - 8 - item.width));
      aimLeader(item);
      out.push(item);
    }
  }
  return out;
}

function layoutShapeLabels(shapes, pinScreen, callouts, view, toScreen) {
  const labels = [];
  for (const shape of shapes) {
    if (!shape.labeled) continue;
    const at = shape.item.labelAt || shape.item.anchor;
    if (!at) continue;
    const pos = toScreen(at[0], at[1]);
    let y = pos.y;
    const blocked = () =>
      pinScreen.some(({ pos: pin }) => Math.hypot(pin.x - pos.x, pin.y - y) < 16) ||
      labels.some((other) => Math.abs(other.x - pos.x) < 70 && Math.abs(other.y - y) < 16) ||
      callouts.some((callout) => {
        const left = callout.side === "west" ? callout.x - callout.width : callout.x;
        const right = callout.side === "west" ? callout.x : callout.x + callout.width;
        return Math.abs(callout.y - y) < 14 && pos.x > left - 8 && pos.x < right + 8;
      });
    let guard = 0;
    while (blocked() && guard < 8) {
      y += 16;
      guard += 1;
    }
    labels.push({
      key: shape.item.id,
      item: shape.item,
      x: pos.x,
      y,
      emphasis: shape.role === "emphasis",
    });
  }
  return labels;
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
    if (!viewRef.current) return;
    if (!tapEnabled) {
      if (!onPin) return;
      let best = null;
      for (const pin of pins) {
        if (!pin.item.anchor) continue;
        const pos = toScreen(pin.item.anchor[0], pin.item.anchor[1]);
        const d = Math.hypot(pos.x - sx, pos.y - sy);
        if (d <= 28 && (!best || d < best.d)) best = { id: pin.item.id, d };
      }
      if (best) onPin(best.id);
      return;
    }
    if (!onTap) return;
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

  const pinScreen = view
    ? pins.map((pin) => ({ pin, pos: toScreen(pin.item.anchor[0], pin.item.anchor[1]) }))
    : [];

  const callouts = view ? layoutCallouts(pinScreen, view, toScreen) : [];
  const shapeLabels = view ? layoutShapeLabels(shapes, pinScreen, callouts, view, toScreen) : [];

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

      {view && (
        <svg className="leaders" aria-hidden="true">
          {callouts.map((callout) => (
            <line key={callout.key} x1={callout.x1} y1={callout.y1} x2={callout.x2} y2={callout.y2} />
          ))}
        </svg>
      )}

      {view &&
        shapeLabels.map((label) => (
          <div key={label.key} className={label.emphasis ? "map-label is-emphasis" : "map-label"} style={{ left: label.x, top: label.y }}>
            <span className="map-name">{label.item.short || label.item.name}</span>
            {label.item.biblical && <span className="map-bib">{label.item.biblical}</span>}
          </div>
        ))}

      {view &&
        callouts.map((callout) => (
          <div
            key={callout.key}
            className={`callout${callout.side === "west" ? " is-west" : ""}${callout.active ? " is-active" : ""}`}
            style={{ left: callout.x, top: callout.y }}
          >
            {callout.name}
          </div>
        ))}

      {view &&
        pinScreen.map(({ pin, pos }) => (
          <button
            key={pin.item.id}
            type="button"
            className={`pin pin-${pin.state || "idle"}`}
            style={{ left: pos.x, top: pos.y }}
            aria-label={pin.item.name}
            aria-pressed={pin.state === "selected"}
            onClick={(event) => {
              const rect = vpRef.current.getBoundingClientRect();
              const sx = event.clientX - rect.left;
              const sy = event.clientY - rect.top;
              let best = null;
              for (const other of pinScreen) {
                const d = Math.hypot(other.pos.x - sx, other.pos.y - sy);
                if (d <= 28 && (!best || d < best.d)) best = { id: other.pin.item.id, d };
              }
              onPin?.(best ? best.id : pin.item.id);
            }}
          >
            <span className="pin-dot" />
          </button>
        ))}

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

