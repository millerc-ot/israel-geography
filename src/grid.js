import { feetOf, mercator } from "./geo.js";

let pending;

export function loadGrid() {
  if (!pending) {
    const base = import.meta.env.BASE_URL;
    pending = fetch(`${base}basemap/elev.bin`)
      .then((response) => {
        if (!response.ok) throw new Error("Elevation grid failed to load");
        return response.arrayBuffer();
      })
      .then(parseGrid);
  }
  return pending;
}

function parseGrid(buf) {
  const view = new DataView(buf);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== "ILV1") throw new Error("Unexpected elevation file");
  const w = view.getUint16(4, true);
  const h = view.getUint16(6, true);
  const lonMin = view.getFloat64(8, true);
  const lonMax = view.getFloat64(16, true);
  const latMax = view.getFloat64(24, true);
  const latMin = view.getFloat64(32, true);
  const n = w * h;
  const elev = new Int16Array(buf, 40, n);
  const kind = new Uint8Array(buf, 40 + n * 2, n);
  return { w, h, lonMin, lonMax, latMax, latMin, elev, kind };
}

export function sampleGrid(grid, lon, lat) {
  const { w, h, lonMin, lonMax, latMax, latMin, elev, kind } = grid;
  const x = (lon - lonMin) / (lonMax - lonMin);
  const y = (mercator(latMax) - mercator(lat)) / (mercator(latMax) - mercator(latMin));
  if (x < 0 || y < 0 || x > 1 || y > 1) return null;
  const fx = x * (w - 1);
  const fy = y * (h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (ix, iy) => elev[iy * w + ix];
  const meters =
    at(x0, y0) * (1 - tx) * (1 - ty) +
    at(x1, y0) * tx * (1 - ty) +
    at(x0, y1) * (1 - tx) * ty +
    at(x1, y1) * tx * ty;
  const k = kind[y0 * w + x0];
  return { meters, kind: k };
}

/** Miles walked and feet of climbing along a lon/lat line, from the terrain grid. */
export function measureLine(grid, line, steps = 96) {
  const pts = [];
  for (let i = 1; i < line.length; i++) {
    const slices = Math.max(2, Math.round(steps / (line.length - 1)));
    for (let s = 0; s < slices; s++) {
      if (i > 1 && s === 0) continue;
      const u = s / (slices - 1);
      pts.push([
        line[i - 1][0] + (line[i][0] - line[i - 1][0]) * u,
        line[i - 1][1] + (line[i][1] - line[i - 1][1]) * u,
      ]);
    }
  }
  let miles = 0;
  let climbed = 0;
  let prev = null;
  const samples = [];
  for (const [lon, lat] of pts) {
    const hit = sampleGrid(grid, lon, lat);
    const meters = hit ? hit.meters : prev ? prev.meters : 0;
    if (prev) {
      const km = haversine(prev.lon, prev.lat, lon, lat);
      miles += km * 0.621371;
      const gain = meters - prev.meters;
      if (gain > 0) climbed += feetOf(gain);
    }
    prev = { lon, lat, meters };
    samples.push({ lon, lat, meters, miles, climbed });
  }
  return {
    miles,
    climbed,
    netFt: prev && samples[0] ? feetOf(prev.meters - samples[0].meters) : 0,
    samples,
  };
}

function haversine(lon1, lat1, lon2, lat2) {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
