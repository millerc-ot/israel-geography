import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { VB_H, VB_W, pointAlong, projectNorm, unprojectNorm } from "./geo.js";
import { waterGeometry } from "./data/waters.js";
import { layoutDistances, layoutElevationBoxes, leaderEnd } from "./measure.js";
import { eastLimit, landPath, regionPath } from "./regionShape.js";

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

function wantsLabel(pin, z, distancesOn = false) {
  if (pin.state === "selected" || pin.state === "target") return true;
  if (pin.label) return true;
  if (distancesOn && pin.item.id === "jericho") return true;
  if (z >= 2.45) return true;
  if (z >= 1.55 && (pin.item.rank === 1 || pin.item.quiz)) return true;
  if (z < 1.2 && MAJOR.has(pin.item.id) && pin.item.rank === 1) return false;
  return false;
}

function labelWidth(name) {
  return Math.min(148, Math.max(52, name.length * 7.1 + 14));
}

function labelHalfHeight(view, elevated = false) {
  const base = view.vw < 860 ? 9 : 11;
  return elevated ? base + 5 : base;
}

function zoomFloor(view, halfH, side) {
  const clear = view.vh - 14 - halfH;
  if (side !== "west") return clear;
  return Math.min(clear, view.vh - 12 - 44 - 10 - halfH);
}

function formatFeet(feet) {
  const sign = feet < 0 ? "−" : "+";
  return `${sign}${Math.abs(feet).toLocaleString("en-US")} ft`;
}

const RIDGE = [
  [35.10, 31.532],
  [35.18, 31.62],
  [35.207, 31.705],
  [35.235, 31.778],
];

function lonAtLat(samples, lat) {
  const ordered = samples.slice().sort((a, b) => a[1] - b[1]);
  if (lat <= ordered[0][1]) return ordered[0][0];
  if (lat >= ordered[ordered.length - 1][1]) return ordered[ordered.length - 1][0];
  for (let i = 1; i < ordered.length; i++) {
    const a = ordered[i - 1];
    const b = ordered[i];
    if (lat >= a[1] && lat <= b[1]) {
      const t = (lat - a[1]) / (b[1] - a[1] || 1);
      return a[0] + (b[0] - a[0]) * t;
    }
  }
  return ordered[ordered.length - 1][0];
}

const DEAD_WEST = (() => {
  const byLat = new Map();
  for (const [lon, lat] of waterGeometry.deadSea) {
    const key = lat.toFixed(3);
    const prev = byLat.get(key);
    if (prev == null || lon < prev) byLat.set(key, lon);
  }
  return [...byLat.entries()].map(([lat, lon]) => [lon, Number(lat)]).sort((a, b) => a[1] - b[1]);
})();

function deadWestLon(lat) {
  return lonAtLat(DEAD_WEST, lat);
}

function wildernessPose(lat = 31.60) {
  const ridge = lonAtLat(RIDGE, lat);
  const shore = deadWestLon(lat);
  return [(ridge + shore) / 2, lat];
}

function sideFor(pin) {
  const lon = pin.item.anchor?.[0] ?? pin.item.point?.[0] ?? 35;
  return lon >= 35.42 ? "east" : "west";
}

function pairGap(a, b, gap) {
  return Math.max(gap, (a.halfH || 9) + (b.halfH || 9) + 3);
}

function stackSide(items, top, bottom, gap, reset = true) {
  const sorted = items.slice().sort((a, b) => a.pinY - b.pinY || a.name.localeCompare(b.name));
  if (!sorted.length) return sorted;
  for (const item of sorted) {
    const anchor = reset || item.y == null ? item.pinY : item.y;
    const floor = typeof bottom === "function" ? bottom(item) : bottom;
    item.y = Math.min(floor, Math.max(top + (item.halfH || 9), anchor));
  }
  for (let iter = 0; iter < 18; iter++) {
    for (let i = 1; i < sorted.length; i++) {
      const need = pairGap(sorted[i - 1], sorted[i], gap);
      const overlap = sorted[i - 1].y + need - sorted[i].y;
      if (overlap > 0.4) {
        sorted[i - 1].y -= overlap / 2;
        sorted[i].y += overlap / 2;
      }
    }
    if (sorted[0].y < top + (sorted[0].halfH || 9)) {
      const shift = top + (sorted[0].halfH || 9) - sorted[0].y;
      for (const item of sorted) item.y += shift;
    }
    const last = sorted[sorted.length - 1];
    const lastFloor = typeof bottom === "function" ? bottom(last) : bottom;
    if (last.y > lastFloor) {
      const shift = last.y - lastFloor;
      for (const item of sorted) item.y -= shift;
    }
    if (sorted[0].y < top + (sorted[0].halfH || 9)) sorted[0].y = top + (sorted[0].halfH || 9);
    for (let i = 1; i < sorted.length; i++) {
      const need = pairGap(sorted[i - 1], sorted[i], gap);
      if (sorted[i].y < sorted[i - 1].y + need) sorted[i].y = sorted[i - 1].y + need;
    }
    const end = sorted[sorted.length - 1];
    const endFloor = typeof bottom === "function" ? bottom(end) : bottom;
    if (end.y > endFloor) {
      end.y = endFloor;
      for (let i = sorted.length - 2; i >= 0; i--) {
        const need = pairGap(sorted[i], sorted[i + 1], gap);
        if (sorted[i].y > sorted[i + 1].y - need) sorted[i].y = sorted[i + 1].y - need;
      }
      if (sorted[0].y < top + (sorted[0].halfH || 9)) {
        sorted[0].y = top + (sorted[0].halfH || 9);
        for (let i = 1; i < sorted.length; i++) {
          const need = pairGap(sorted[i - 1], sorted[i], gap);
          sorted[i].y = sorted[i - 1].y + need;
        }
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

function layoutCallouts(pinScreen, view, toScreen, elevationsOn = false, distancesOn = false) {
  const gap = view.vw < 520 ? 16 : 18;
  const top = 12;
  const bottomFor = (item) => zoomFloor(view, item.halfH || 9, item.side);
  const chosen = pinScreen.filter(({ pin, pos }) => {
    if (!pin.item.anchor) return false;
    if (pos.x < -8 || pos.y < -8 || pos.x > view.vw + 8 || pos.y > view.vh + 8) return false;
    return wantsLabel(pin, view.z, distancesOn);
  });
  const sides = { west: [], east: [] };
  for (const { pin, pos } of chosen) {
    const name = pin.item.short || pin.item.name;
    const elev = elevationsOn && pin.item.elevFt != null ? formatFeet(pin.item.elevFt) : "";
    sides[sideFor(pin)].push({
      key: pin.item.id,
      name,
      elev,
      pinX: pos.x,
      pinY: pos.y,
      halfH: labelHalfHeight(view, Boolean(elev)),
      width: Math.max(labelWidth(name), elev ? labelWidth(elev) : 0),
      active: pin.state === "selected" || pin.state === "target" || (distancesOn && pin.item.id === "jericho"),
      side: sideFor(pin),
    });
  }
  const out = [];
  for (const side of ["west", "east"]) {
    const stacked = stackSide(sides[side], top, bottomFor, gap);
    for (let pass = 0; pass < 8; pass++) {
      let blockedAny = false;
      for (const item of stacked) {
        placeLabel(item, side, view, toScreen);
        clearPins(item, pinScreen, side, view, item.halfH);
      }
      for (const item of stacked) {
        if (!pinScreen.some(({ pos }) => labelHitsPin(item, pos, item.halfH, PIN_CLEAR))) continue;
        nudgeOffPins(item, pinScreen, item.halfH, top + item.halfH, bottomFor(item));
        blockedAny = true;
      }
      if (!blockedAny) break;
      for (let i = 1; i < stacked.length; i++) {
        const need = pairGap(stacked[i - 1], stacked[i], gap);
        const overlap = stacked[i - 1].y + need - stacked[i].y;
        if (overlap > 0.4) {
          stacked[i - 1].y -= overlap / 2;
          stacked[i].y += overlap / 2;
        }
      }
      if (stacked.length && stacked[stacked.length - 1].y > bottomFor(stacked[stacked.length - 1])) {
        const last = stacked[stacked.length - 1];
        last.y = bottomFor(last);
        for (let i = stacked.length - 2; i >= 0; i--) {
          const need = pairGap(stacked[i], stacked[i + 1], gap);
          if (stacked[i].y > stacked[i + 1].y - need) stacked[i].y = stacked[i + 1].y - need;
        }
      }
      if (stacked.length && stacked[0].y < top + stacked[0].halfH) {
        const shift = top + stacked[0].halfH - stacked[0].y;
        for (const item of stacked) item.y += shift;
      }
    }
    for (const item of stacked) {
      placeLabel(item, side, view, toScreen);
      clearPins(item, pinScreen, side, view, item.halfH);
      if (side === "west") item.x = Math.max(item.width + 8, Math.min(item.x, view.vw - 8));
      else item.x = Math.max(8, Math.min(item.x, view.vw - 8 - item.width));
      item.y = Math.min(bottomFor(item), Math.max(top + item.halfH, item.y));
      aimLeader(item);
      out.push(item);
    }
  }
  return out;
}

function wildernessSafeHalf(item, stacked, view) {
  if (item.id === "wilderness") return Math.round(atlasWidth(item, view || { vw: 800 }) / 2);
  if (stacked) return 18;
  return item.unit === "regions" ? 11 : 9;
}

function atlasLines(item) {
  if (item.id === "upper-galilee") return ["Upper", "Galilee"];
  if (item.id === "lower-galilee") return ["Lower", "Galilee"];
  if (item.id === "jezreel") return ["Jezreel", "Valley"];
  return null;
}

function atlasWidth(item, view) {
  const name = item.short || item.name;
  if (item.id === "wilderness") return Math.max(view.vw < 520 ? 78 : 108, name.length * (view.vw < 520 ? 7.4 : 9.2) + 10);
  if (item.unit === "regions") {
    const lines = atlasLines(item);
    const text = lines ? lines.reduce((best, line) => (line.length > best.length ? line : best), "") : name;
    const per = view.vw < 520 ? 8.2 : lines ? 13.4 : 16.4;
    return Math.max(64, text.length * per + 8);
  }
  return Math.max(88, name.length * 7.2 + 14);
}

function layoutShapeLabels(shapes, pinScreen, callouts, view, toScreen) {
  const labels = [];
  for (const shape of shapes) {
    if (!shape.labeled) continue;
    const wilderness = shape.item.id === "wilderness";
    const at = wilderness ? wildernessPose(shape.item.labelAt?.[1] || 31.60) : (shape.item.labelAt || shape.item.anchor);
    if (!at) continue;
    const pos = toScreen(at[0], at[1]);
    if (pos.x < -36 || pos.y < -28 || pos.x > view.vw + 36 || pos.y > view.vh + 28) continue;
    const width = atlasWidth(shape.item, view);
    const stacked = Boolean(atlasLines(shape.item));
    const halfH = wildernessSafeHalf(shape.item, stacked, view);
    if (wilderness) {
      const north = toScreen(deadWestLon(31.70), 31.70);
      const south = toScreen(deadWestLon(31.40), 31.40);
      const angle = (Math.atan2(south.y - north.y, south.x - north.x) * 180) / Math.PI + 180;
      let x = pos.x;
      let y = pos.y;
      const span = Math.max(18, halfH);
      for (const dy of [0, -16, 16, -28, 28]) {
        const ny = pos.y + dy;
        if (ny < span || ny > view.vh - span) continue;
        const blocked = pinScreen.some(({ pos: pin }) => Math.abs(pin.x - x) < 16 && Math.abs(pin.y - ny) < span)
          || callouts.some((callout) => Math.abs(callout.y - ny) < span && Math.abs(callout.x - x) < 28);
        if (!blocked) {
          y = ny;
          break;
        }
      }
      labels.push({
        key: shape.item.id,
        item: shape.item,
        x,
        y,
        width: 18,
        halfH: span,
        angle,
        emphasis: shape.role === "emphasis",
      });
      continue;
    }
    const blockedAt = (x, y) =>
      pinScreen.some(({ pos: pin }) => pin.x > x - width / 2 - 10 && pin.x < x + width / 2 + 10 && pin.y > y - halfH - 10 && pin.y < y + halfH + 10) ||
      labels.some((other) => Math.abs(other.x - x) < (other.width + width) / 2 + 4 && Math.abs(other.y - y) < (other.halfH || 11) + halfH + 2) ||
      callouts.some((callout) => {
        const left = callout.side === "west" ? callout.x - callout.width : callout.x;
        const right = callout.side === "west" ? callout.x : callout.x + callout.width;
        return Math.abs(callout.y - y) < 16 && x + width / 2 > left - 6 && x - width / 2 < right + 6;
      });
    const offsets = wilderness
      ? [[0, 0], [0, -14], [0, 14], [6, 0], [0, -24], [0, 24], [8, -12], [8, 12], [0, -32], [0, 32]]
      : shape.item.id === "jezreel"
        ? [[0, 0], [8, 0], [-8, 0], [0, -8], [12, -6], [-10, -6], [0, 6]]
        : [[0, 0], [-24, 0], [24, 0], [0, -18], [0, 18], [-36, -8], [36, -8], [-36, 10], [36, 10], [0, -30], [0, 30], [-48, 0], [48, 0]];
    let x = pos.x;
    let y = pos.y;
    let best = null;
    const onLand = (nx, ny) => {
      if (shape.item.unit !== "regions") return nx;
      const lat = latAtScreenY(view, ny);
      const shore = shoreXAt(view, ny, toScreen);
      const rift = toScreen(eastLimit(lat), lat).x;
      const half = width / 2;
      let x = nx;
      if (shore != null) x = Math.max(x, shore + half + 6);
      x = Math.min(x, rift - half - (wilderness ? 4 : 8));
      if (wilderness) {
        const slope = toScreen(35.33, lat).x;
        x = Math.max(x, Math.min(slope, rift - half - 4));
        x = Math.min(x, rift - half - 4);
      }
      if (shore != null && x - half < shore + 4) x = Math.min(rift - half - 6, shore + half + 4);
      return x;
    };
    for (const [dx, dy] of offsets) {
      const ny = pos.y + dy;
      const nx = onLand(pos.x + dx, ny);
      if (nx < width / 2 + 4 || nx > view.vw - width / 2 - 4 || ny < 14 || ny > view.vh - 16) continue;
      if (!blockedAt(nx, ny)) {
        x = nx;
        y = ny;
        best = { clear: true };
        break;
      }
      const gap = Math.min(...pinScreen.map(({ pos: pin }) => Math.hypot(pin.x - nx, pin.y - ny)), 999);
      const crowd = labels.some((other) => Math.abs(other.x - nx) < (other.width + width) / 2 + 4 && Math.abs(other.y - ny) < (other.halfH || 11) + halfH + 2) ? 0 : 40;
      const score = crowd + gap;
      if (!best || score > best.score) best = { clear: false, score, x: nx, y: ny };
    }
    if (best && !best.clear) {
      x = best.x;
      y = best.y;
    }
    x = onLand(x, y);
    if (labels.some((other) => Math.abs(other.x - x) < (other.width + width) / 2 + 4 && Math.abs(other.y - y) < (other.halfH || 11) + halfH + 2)) {
      for (const dy of [18, -18, 28, -28, 40, -40]) {
        const ny = y + dy;
        const nx = onLand(x, ny);
        if (ny < 16 || ny > view.vh - 18) continue;
        if (!labels.some((other) => Math.abs(other.x - nx) < (other.width + width) / 2 + 4 && Math.abs(other.y - ny) < (other.halfH || 11) + halfH + 2)) {
          x = nx;
          y = ny;
          break;
        }
      }
    }
    x = Math.min(view.vw - width / 2 - 6, Math.max(width / 2 + 6, x));
    y = Math.min(view.vh - 18, Math.max(16, y));
    x = onLand(x, y);
    labels.push({
      key: shape.item.id,
      item: shape.item,
      x,
      y,
      width,
      halfH,
      lines: atlasLines(shape.item),
      emphasis: shape.role === "emphasis",
    });
  }
  return labels;
}

function arrowHead(x, y, ux, uy) {
  const px = -uy;
  const py = ux;
  const tipX = x;
  const tipY = y;
  const baseX = x - ux * 8;
  const baseY = y - uy * 8;
  return `${tipX},${tipY} ${baseX + px * 3.6},${baseY + py * 3.6} ${baseX - px * 3.6},${baseY - py * 3.6}`;
}

function DoubleArrow({ x1, y1, x2, y2 }) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  return (
    <g>
      <line
        x1={x1 + ux * 7}
        y1={y1 + uy * 7}
        x2={x2 - ux * 7}
        y2={y2 - uy * 7}
        stroke="#ffffff"
        strokeWidth="1.85"
        strokeLinecap="butt"
      />
      <polygon points={arrowHead(x1, y1, -ux, -uy)} fill="#ffffff" />
      <polygon points={arrowHead(x2, y2, ux, uy)} fill="#ffffff" />
    </g>
  );
}

export default function MapView({
  shapes = [],
  waters = [],
  pins = [],
  hiRes,
  tapEnabled,
  elevations: elevationsOn = false,
  distances: distancesOn = false,
  showMeasures = false,
  onToggleElevations,
  onToggleDistances,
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

  const callouts = view ? layoutCallouts(pinScreen, view, toScreen, false, distancesOn) : [];
  const shapeLabels = view ? layoutShapeLabels(shapes, pinScreen, callouts, view, toScreen) : [];
  const distanceLayer = view && distancesOn ? layoutDistances(view, toScreen, coastLonAt) : null;
  const elevBoxes = view && elevationsOn ? layoutElevationBoxes(view, toScreen, distanceLayer?.labels || [], distancesOn) : [];
  const measuring = elevationsOn || distancesOn;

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
    const regionWash = item.unit === "regions" && !item.labelOnly;
    return (
      <g key={`${keyPrefix}-${item.id}`} className="fade-in" opacity={opacity}>
        {item.polygons?.map((ring, index) => (
          regionWash ? (
            <path
              key={index}
              d={regionPath(ring)}
              fill={item.fill || "rgba(255,255,255,0.2)"}
              stroke="none"
              clipPath="url(#cisjordan-land)"
              filter="url(#region-feather)"
              opacity={shape.role === "emphasis" ? 1 : 0.94}
            />
          ) : item.labelOnly ? null : (
          <path
            key={index}
            d={ringPath(ring, true)}
            fill={item.fill || "rgba(255,255,255,0.2)"}
            stroke={item.stroke || "rgba(255,255,255,0.75)"}
            strokeWidth={px(shape.role === "emphasis" ? 2.6 : 1.2)}
            strokeLinejoin="round"
          />
          )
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
      className={`map-vp${measuring ? " is-measuring" : ""}`}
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
            <defs>
              <clipPath id="cisjordan-land">
                <path d={landPath()} />
              </clipPath>
              <filter id="region-feather" x="-12%" y="-12%" width="124%" height="124%">
                <feGaussianBlur stdDeviation="5.5" />
              </filter>
            </defs>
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

      {view && measuring && <div className="map-veil" aria-hidden="true" />}

      {view && showMeasures && (
        <div className="measure-toggles" onPointerDown={(event) => event.stopPropagation()}>
          <button type="button" aria-pressed={elevationsOn} onClick={() => onToggleElevations?.()}>Elevations</button>
          <button type="button" aria-pressed={distancesOn} onClick={() => onToggleDistances?.()}>Distances</button>
        </div>
      )}

      {view && (elevationsOn || distancesOn) && (
        <svg className="measure-layer" aria-hidden="true" shapeRendering="geometricPrecision">
          {distanceLayer?.arrows.map((arrow) => (
            <g key={arrow.id}>
              {arrow.ticks?.map((tick, index) => (
                <line key={index} x1={tick.x1} y1={tick.y1} x2={tick.x2} y2={tick.y2} stroke="#ffffff" strokeWidth="1.15" strokeDasharray="3 3" />
              ))}
              <DoubleArrow x1={arrow.x1} y1={arrow.y1} x2={arrow.x2} y2={arrow.y2} />
            </g>
          ))}
          {elevBoxes.map((box) => {
            const end = leaderEnd(box);
            return (
            <g key={box.id}>
              <line x1={end.x} y1={end.y} x2={box.px} y2={box.py} stroke="#ffffff" strokeWidth="1" />
              <circle cx={box.px} cy={box.py} r="2.4" fill="#ffffff" stroke="#1a222d" strokeWidth="1" />
              <rect x={box.x - box.w / 2} y={box.y - box.h / 2} width={box.w} height={box.h} rx="3" fill="#ffffff" stroke="#1a222d" strokeWidth="1" />
              {box.lines.map((line, index) => (
                <text
                  key={line}
                  x={box.x}
                  y={box.y + (index - (box.lines.length - 1) / 2) * (box.font + 2) + box.font * 0.35}
                  textAnchor="middle"
                  fill="#0b0d10"
                  fontFamily="Avenir Next, Segoe UI, sans-serif"
                  fontSize={box.font}
                  fontWeight={index === box.lines.length - 1 ? 700 : 600}
                  textRendering="geometricPrecision"
                >
                  {line}
                </text>
              ))}
            </g>
            );
          })}
          {distanceLayer?.labels.map((box) => (
            <g key={box.id} transform={box.angle ? `rotate(${box.angle} ${box.x} ${box.y})` : undefined}>
              <rect x={box.x - box.w / 2} y={box.y - box.h / 2} width={box.w} height={box.h} rx="3" fill="#ffffff" stroke="#1a222d" strokeWidth="1" />
              <text
                x={box.x}
                y={box.y + box.font * 0.35}
                textAnchor="middle"
                fill="#0b0d10"
                fontFamily="Avenir Next, Segoe UI, sans-serif"
                fontSize={box.font}
                fontWeight="700"
                textRendering="geometricPrecision"
              >
                {box.lines[0]}
              </text>
            </g>
          ))}
          {distanceLayer?.lakes?.length > 0 && (
            <g className="lake-measures">
              {distanceLayer.lakes.map((arrow) => (
                <DoubleArrow key={arrow.id} x1={arrow.x1} y1={arrow.y1} x2={arrow.x2} y2={arrow.y2} />
              ))}
              {distanceLayer.lakeLabels.map((box) => (
                <g key={box.id} transform={box.angle ? `rotate(${box.angle} ${box.x} ${box.y})` : undefined}>
                  <rect x={box.x - box.w / 2} y={box.y - box.h / 2} width={box.w} height={box.h} rx="3" fill="#ffffff" stroke="#1a222d" strokeWidth="1" />
                  <text
                    x={box.x}
                    y={box.y + box.font * 0.35}
                    textAnchor="middle"
                    fill="#0b0d10"
                    fontFamily="Avenir Next, Segoe UI, sans-serif"
                    fontSize={box.font}
                    fontWeight="700"
                    textRendering="geometricPrecision"
                  >
                    {box.lines[0]}
                  </text>
                </g>
              ))}
            </g>
          )}
        </svg>
      )}

      {view && (
        <svg className="leaders" aria-hidden="true">
          {callouts.map((callout) => (
            <line key={callout.key} x1={callout.x1} y1={callout.y1} x2={callout.x2} y2={callout.y2} />
          ))}
        </svg>
      )}

      {view &&
        shapeLabels.map((label) => {
          const region = label.item.unit === "regions";
          const wilderness = label.item.id === "wilderness";
          const className = wilderness
            ? "region-label is-wilderness"
            : region
              ? `region-label${label.emphasis ? " is-emphasis" : ""}${label.lines ? " is-stacked" : ""}${label.item.id === "jezreel" ? " is-jezreel" : ""}`
              : label.emphasis ? "map-label is-emphasis" : "map-label";
          const text = wilderness ? "Wilderness" : (label.item.short || label.item.name);
          if (wilderness) {
            return (
              <button
                key={label.key}
                type="button"
                className={className}
                style={{ left: label.x, top: label.y, transform: `translate(-50%, -50%) rotate(${label.angle || 0}deg)` }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => onPin?.(label.item.id)}
              >
                {text}
              </button>
            );
          }
          return (
            <div key={label.key} className={className} style={{ left: label.x, top: label.y }}>
              {label.lines ? label.lines.map((line) => <span key={line}>{line}</span>) : region ? text : <span className="map-name">{text}</span>}
              {!region && label.item.biblical && <span className="map-bib">{label.item.biblical}</span>}
            </div>
          );
        })}

      {view &&
        callouts.map((callout) => (
          <div
            key={callout.key}
            className={`callout${callout.side === "west" ? " is-west" : ""}${callout.active ? " is-active" : ""}`}
            style={{ left: callout.x, top: callout.y }}
          >
            <span>{callout.name}</span>
            {callout.elev && <span className="callout-elev">{callout.elev}</span>}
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

