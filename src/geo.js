/**
 * Map math for the land of Israel.
 * Web Mercator. Bounds live in src/data/frame.js, written by scripts/build_terrain.py
 * so the relief image and the overlays stay locked together.
 */

import { frame } from "./data/frame.js";
import { clipRing } from "./regionShape.js";

const DEG = Math.PI / 180;
export const LON_MIN = frame.lonMin;
export const LON_MAX = frame.lonMax;
export const LAT_MAX = frame.latMax;
export const LAT_MIN = frame.latMin;
export const VB_W = frame.vbW;
export const VB_H = frame.vbH;

export function mercator(latDeg) {
  const phi = latDeg * DEG;
  return Math.log(Math.tan(Math.PI / 4 + phi / 2));
}

const M_TOP = mercator(LAT_MAX);
const M_BOT = mercator(LAT_MIN);
const M_SPAN = M_TOP - M_BOT;

export function projectNorm(lon, lat) {
  return [(lon - LON_MIN) / (LON_MAX - LON_MIN), (M_TOP - mercator(lat)) / M_SPAN];
}

export function unprojectNorm(x, y) {
  const lon = LON_MIN + x * (LON_MAX - LON_MIN);
  const m = M_TOP - y * M_SPAN;
  const lat = (2 * Math.atan(Math.exp(m)) - Math.PI / 2) / DEG;
  return [lon, lat];
}

export function distKm(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * DEG;
  const dLon = (lon2 - lon1) * DEG;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function feetOf(meters) {
  return meters * 3.28084;
}

export function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distPointToSegKm(lon, lat, a, b) {
  const lat0 = ((a[1] + b[1]) / 2) * DEG;
  const kx = 111.32 * Math.cos(lat0);
  const ky = 110.57;
  const ax = a[0] * kx;
  const ay = a[1] * ky;
  const bx = b[0] * kx;
  const by = b[1] * ky;
  const px = lon * kx;
  const py = lat * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function distToLineKm(lon, lat, line) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) best = Math.min(best, distPointToSegKm(lon, lat, line[i - 1], line[i]));
  return best;
}

export function distToRingKm(lon, lat, ring) {
  if (pointInRing(lon, lat, ring)) return 0;
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    best = Math.min(best, distPointToSegKm(lon, lat, ring[j], ring[i]));
  }
  return best;
}

function polygonHit(item, lon, lat) {
  if (!item.polygons?.length) return false;
  const rings = item.unit === "regions" ? item.polygons.map((ring) => clipRing(ring)) : item.polygons;
  if (rings.some((ring) => pointInRing(lon, lat, ring))) return true;
  if (item.bufferKm) return rings.some((ring) => distToRingKm(lon, lat, ring) <= item.bufferKm);
  return false;
}

export function geoMatch(item, lon, lat, byId) {
  let hit = false;
  if (polygonHit(item, lon, lat)) hit = true;
  if (!hit && item.lines?.length) {
    const corridor = item.corridorKm ?? 14;
    const d = Math.min(...item.lines.map((line) => distToLineKm(lon, lat, line)));
    if (d <= corridor) hit = true;
  }
  if (!hit && item.point) {
    const d = distKm(item.point[0], item.point[1], lon, lat);
    if (d <= (item.radiusKm ?? 16)) hit = true;
  }
  if (!hit) return false;
  if (item.loseTo && byId) {
    for (const id of item.loseTo) {
      const other = byId[id];
      if (other && polygonHit(other, lon, lat)) return false;
    }
  }
  return true;
}

export function gradeTap(target, lon, lat, pool, byId) {
  if (!geoMatch(target, lon, lat, byId)) return false;
  if (target.point) {
    const d = distKm(target.point[0], target.point[1], lon, lat);
    for (const other of pool) {
      if (!other.point || other.id === target.id) continue;
      if (distKm(other.point[0], other.point[1], lon, lat) + 0.4 < d) return false;
    }
  }
  if (target.lines?.length && !target.polygons?.length) {
    const d = Math.min(...target.lines.map((line) => distToLineKm(lon, lat, line)));
    for (const other of pool) {
      if (other.id === target.id || !other.lines?.length) continue;
      const od = Math.min(...other.lines.map((line) => distToLineKm(lon, lat, line)));
      if (od + 0.4 < d) return false;
    }
  }
  return true;
}

function distToSegPx(px, py, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - a.x) * dx + (py - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

export function screenDistance(item, lon, lat, sx, sy, toScreen) {
  if (item.polygons?.some((ring) => pointInRing(lon, lat, ring))) return 0;
  let best = Infinity;
  const lines = [...(item.lines || []), ...(item.polygons || [])];
  for (const line of lines) {
    const pts = line.map(([lo, la]) => toScreen(lo, la));
    for (let i = 0; i < pts.length; i++) {
      best = Math.min(best, Math.hypot(pts[i].x - sx, pts[i].y - sy));
      if (i > 0) best = Math.min(best, distToSegPx(sx, sy, pts[i - 1], pts[i]));
    }
  }
  if (item.point) {
    const p = toScreen(item.point[0], item.point[1]);
    best = Math.min(best, Math.hypot(p.x - sx, p.y - sy));
  }
  const anchor = item.anchor || item.point;
  if (anchor) {
    const p = toScreen(anchor[0], anchor[1]);
    best = Math.min(best, Math.hypot(p.x - sx, p.y - sy));
  }
  return best;
}

export function nearestOnScreen(pool, lon, lat, sx, sy, toScreen) {
  let best = null;
  for (const item of pool) {
    const d = screenDistance(item, lon, lat, sx, sy, toScreen);
    if (!best || d < best.d) best = { item, d };
  }
  return best;
}

export function isCorrectTap(target, lon, lat, pool, byId, sx, sy, toScreen) {
  if (gradeTap(target, lon, lat, pool, byId)) return true;
  const nearest = nearestOnScreen(pool, lon, lat, sx, sy, toScreen);
  return Boolean(nearest && nearest.item.id === target.id && nearest.d <= 22);
}

export function shuffle(list, rng = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function choicesFor(item, pool) {
  const sameName = new Set([item.name]);
  const distractors = [];
  const mates = pool.filter((other) => other.unit === item.unit && other.id !== item.id);
  for (const candidate of shuffle(mates.length >= 3 ? mates : pool.filter((other) => other.id !== item.id))) {
    if (sameName.has(candidate.name)) continue;
    sameName.add(candidate.name);
    distractors.push(candidate);
    if (distractors.length === 3) break;
  }
  return shuffle([item, ...distractors]);
}

/** Point t (0–1) along a polyline of [lon, lat], by distance. */
export function pointAlong(line, t) {
  const seg = [];
  let total = 0;
  for (let i = 1; i < line.length; i++) {
    const d = distKm(line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]);
    seg.push(d);
    total += d;
  }
  let remain = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < seg.length; i++) {
    if (remain <= seg[i] || i === seg.length - 1) {
      const u = seg[i] ? remain / seg[i] : 0;
      const a = line[i];
      const b = line[i + 1];
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    }
    remain -= seg[i];
  }
  return line[line.length - 1];
}
