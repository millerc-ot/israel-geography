/**
 * Region washes stay on the cisjordan land: east of the Mediterranean shore
 * and west of the Jordan, the lakes, and the Dead Sea.
 */

import { VB_H, VB_W, projectNorm } from "./geo.js";
import { waterGeometry } from "./data/waters.js";

const COAST = waterGeometry.mediterranean
  .filter(([lon]) => lon > 33.9)
  .map(([lon, lat]) => ({ lon, lat }))
  .sort((a, b) => b.lat - a.lat);

function lerpLon(samples, lat) {
  if (!samples.length) return null;
  if (lat >= samples[0].lat) return samples[0].lon;
  if (lat <= samples[samples.length - 1].lat) return samples[samples.length - 1].lon;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (lat <= a.lat && lat >= b.lat) {
      const t = (a.lat - lat) / (a.lat - b.lat || 1);
      return a.lon + (b.lon - a.lon) * t;
    }
  }
  return samples[samples.length - 1].lon;
}

function shoreLonAt(lat) {
  if (!COAST.length || lat > COAST[0].lat + 0.02) return null;
  if (lat < COAST[COAST.length - 1].lat - 0.02) return null;
  return lerpLon(COAST, lat);
}

function westShore(ring) {
  const byLat = new Map();
  for (const [lon, lat] of ring) {
    const key = lat.toFixed(3);
    const prev = byLat.get(key);
    if (prev == null || lon < prev.lon) byLat.set(key, { lon, lat });
  }
  return [...byLat.values()].sort((a, b) => b.lat - a.lat);
}

const GALILEE_WEST = westShore(waterGeometry.galilee);
const DEAD_WEST = westShore(waterGeometry.deadSea);

function riverLonAt(line, lat) {
  const samples = line.map(([lon, lat]) => ({ lon, lat })).sort((a, b) => b.lat - a.lat);
  if (lat > samples[0].lat + 0.03 || lat < samples[samples.length - 1].lat - 0.03) return null;
  return lerpLon(samples, Math.min(samples[0].lat, Math.max(samples[samples.length - 1].lat, lat)));
}

export function westLimit(lat) {
  const shore = shoreLonAt(lat);
  if (shore == null) return 33.78;
  return shore + 0.012;
}

export function eastLimit(lat) {
  const inset = 0.018;
  if (lat >= 33.18) return 35.68;
  if (lat >= 32.905) {
    const river = riverLonAt(waterGeometry.jordanUpper, lat);
    return Math.min(35.64, (river ?? 35.62) - inset);
  }
  if (lat >= 32.715) {
    const lake = lerpLon(GALILEE_WEST, lat);
    return (lake ?? 35.51) - inset;
  }
  if (lat >= 31.775) {
    const river = riverLonAt(waterGeometry.jordanLower, lat);
    return (river ?? 35.54) - inset;
  }
  if (lat >= 31.22) {
    const lake = lerpLon(DEAD_WEST, lat);
    return (lake ?? 35.42) - inset;
  }
  if (lat >= 30.6) return 35.34;
  if (lat >= 30.0) return 35.22;
  return 35.02;
}

function clampPoint(lon, lat) {
  const west = westLimit(lat);
  const east = Math.max(west + 0.02, eastLimit(lat));
  return [Math.min(east, Math.max(west, lon)), lat];
}

function densify(ring, step = 0.035) {
  const out = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const parts = Math.max(1, Math.ceil(dist / step));
    for (let s = 0; s < parts; s++) {
      const t = s / parts;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function dedupe(ring) {
  const out = [];
  for (const point of ring) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev[0] - point[0], prev[1] - point[1]) < 0.004) continue;
    out.push(point);
  }
  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.004) out.pop();
  }
  return out;
}

export function clipRing(ring) {
  return dedupe(densify(ring).map(([lon, lat]) => clampPoint(lon, lat)));
}

function projectRing(ring) {
  return ring.map(([lon, lat]) => {
    const [nx, ny] = projectNorm(lon, lat);
    return [nx * VB_W, ny * VB_H];
  });
}

export function smoothPath(ring) {
  const pts = projectRing(ring);
  const n = pts.length;
  if (n < 3) return "";
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 7;
    const c1y = p1[1] + (p2[1] - p0[1]) / 7;
    const c2x = p2[0] - (p3[0] - p1[0]) / 7;
    const c2y = p2[1] - (p3[1] - p1[1]) / 7;
    d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return `${d} Z`;
}

export function regionPath(ring) {
  return smoothPath(clipRing(ring));
}

export function landPath() {
  const north = 33.42;
  const south = 29.52;
  const ring = [];
  for (let lat = north; lat >= south; lat -= 0.04) ring.push([westLimit(lat), lat]);
  ring.push([westLimit(south), south]);
  for (let lat = south; lat <= north; lat += 0.04) ring.push([eastLimit(lat), lat]);
  return smoothPath(ring);
}
