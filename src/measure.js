import { waterGeometry } from "./data/waters.js";

const DAN = [35.653, 33.249];
const BEERSHEBA = [34.841, 31.245];
const JERUSALEM = [35.235, 31.778];
const JERICHO = [35.444, 31.871];
const GALILEE = [35.58, 32.82];
const DEAD = [35.49, 31.5];
const NEBO = [35.725, 31.768];

function westLon(ring, lat) {
  let best = null;
  for (const [lon, pointLat] of ring) {
    if (Math.abs(pointLat - lat) > 0.08) continue;
    if (best == null || lon < best) best = lon;
  }
  if (best != null) return best;
  return ring.reduce((lowest, point) => (point[0] < lowest ? point[0] : lowest), ring[0][0]);
}

function eastLon(ring) {
  return ring.reduce((best, point) => (point[0] > best ? point[0] : best), ring[0][0]);
}

function southTip(ring) {
  return ring.reduce((best, point) => (point[1] < best[1] ? point : best), ring[0]);
}

function northTip(ring) {
  return ring.reduce((best, point) => (point[1] > best[1] ? point : best), ring[0]);
}

function ringBounds(ring) {
  return ring.reduce((box, [lon, lat]) => ({
    minLon: Math.min(box.minLon, lon),
    maxLon: Math.max(box.maxLon, lon),
    minLat: Math.min(box.minLat, lat),
    maxLat: Math.max(box.maxLat, lat),
  }), { minLon: Infinity, maxLon: -Infinity, minLat: Infinity, maxLat: -Infinity });
}

function widestSpan(ring) {
  const { minLat, maxLat } = ringBounds(ring);
  let best = null;
  for (let i = 0; i <= 28; i++) {
    const lat = minLat + ((maxLat - minLat) * i) / 28;
    let west = Infinity;
    let east = -Infinity;
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j];
      const b = ring[(j + 1) % ring.length];
      if ((a[1] <= lat && b[1] >= lat) || (b[1] <= lat && a[1] >= lat)) {
        const t = (lat - a[1]) / ((b[1] - a[1]) || 1);
        const lon = a[0] + (b[0] - a[0]) * t;
        west = Math.min(west, lon);
        east = Math.max(east, lon);
      }
    }
    if (east > west && (!best || east - west > best.east - best.west)) best = { lat, west, east };
  }
  return best;
}

export function formatFeet(feet) {
  const sign = feet < 0 ? "−" : "+";
  return `${sign}${Math.abs(feet).toLocaleString("en-US")} ft`;
}

function boxSize(lines, phone) {
  const width = Math.max(...lines.map((line) => line.length)) * (phone ? 5.7 : 6.7) + 10;
  const height = lines.length * (phone ? 11.5 : 13.5) + 7;
  return { width, height, font: phone ? 10 : 12 };
}

function hits(a, b, pad = 5) {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 + pad && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + pad;
}

function clampBox(box, view) {
  const top = 28;
  const bottom = view.vh - 62;
  const halfW = box.angle ? Math.max(box.w, box.h) / 2 : box.w / 2;
  const halfH = box.angle ? Math.max(box.w, box.h) / 2 : box.h / 2;
  box.x = Math.min(view.vw - halfW - 6, Math.max(halfW + 6, box.x));
  box.y = Math.min(bottom - halfH, Math.max(top + halfH, box.y));
  return box;
}

function separate(boxes, view, locked = []) {
  for (let pass = 0; pass < 16; pass++) {
    let moved = false;
    const all = [...locked, ...boxes];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = 0; j < all.length; j++) {
        const other = all[j];
        if (other === boxes[i] || !hits(boxes[i], other)) continue;
        const dy = (boxes[i].h + other.h) / 2 + 6;
        if (boxes[i].y <= other.y) boxes[i].y -= dy / (locked.includes(other) ? 1 : 2);
        else boxes[i].y += dy / (locked.includes(other) ? 1 : 2);
        if (!locked.includes(other) && boxes.includes(other)) {
          if (boxes[i].y <= other.y) other.y += dy / 2;
          else other.y -= dy / 2;
          clampBox(other, view);
        }
        clampBox(boxes[i], view);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return boxes;
}

export function readableAngle(x1, y1, x2, y2) {
  let angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  if (angle > 80) angle -= 180;
  return angle;
}

function offsetPoint(a, b, along, normal) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const x = a.x + dx * along;
  const y = a.y + dy * along;
  return { x: x + (-dy / len) * normal, y: y + (dx / len) * normal };
}

function lakeFocused(view, toScreen, ring) {
  if (!view || view.z < 1.8) return false;
  const bounds = ringBounds(ring);
  const nw = toScreen(bounds.minLon, bounds.maxLat);
  const se = toScreen(bounds.maxLon, bounds.minLat);
  const cx = (nw.x + se.x) / 2;
  const cy = (nw.y + se.y) / 2;
  if (cx < -30 || cy < -30 || cx > view.vw + 30 || cy > view.vh + 30) return false;
  const height = Math.abs(se.y - nw.y);
  const width = Math.abs(se.x - nw.x);
  return height >= view.vh * 0.16 || width >= view.vw * 0.2 || view.z >= 2.3;
}

function lakeMeasures(id, ring, lengthLabel, widthLabel, view, toScreen, phone) {
  const north = northTip(ring);
  const south = southTip(ring);
  const span = widestSpan(ring);
  const bounds = ringBounds(ring);
  const westEdge = toScreen(bounds.minLon, (bounds.minLat + bounds.maxLat) / 2);
  const eastEdge = toScreen(bounds.maxLon, (bounds.minLat + bounds.maxLat) / 2);
  const lengthWest = id === "galilee";
  const lengthLon = lengthWest ? bounds.minLon - 0.035 : bounds.maxLon + 0.04;
  const lengthA = toScreen(lengthLon, north[1]);
  const lengthB = toScreen(lengthLon, south[1]);
  const widthA = toScreen(span.west, span.lat);
  const widthB = toScreen(span.east, span.lat);
  const arrows = [
    { id: `${id}-length`, x1: lengthA.x, y1: lengthA.y, x2: lengthB.x, y2: lengthB.y },
    { id: `${id}-width`, x1: widthA.x, y1: widthA.y, x2: widthB.x, y2: widthB.y },
  ];
  const lengthMid = { x: (lengthA.x + lengthB.x) / 2, y: (lengthA.y + lengthB.y) / 2 };
  const widthMid = { x: (widthA.x + widthB.x) / 2, y: (widthA.y + widthB.y) / 2 };
  const labels = [
    {
      id: `${id}-length`,
      text: lengthLabel,
      x: lengthMid.x + (lengthWest ? -(phone ? 22 : 28) : phone ? 22 : 28),
      y: lengthMid.y,
      angle: readableAngle(lengthA.x, lengthA.y, lengthB.x, lengthB.y),
    },
    {
      id: `${id}-width`,
      text: widthLabel,
      x: widthMid.x,
      y: widthMid.y + (phone ? 16 : 18),
      angle: readableAngle(widthA.x, widthA.y, widthB.x, widthB.y),
    },
  ].map((item) => {
    const size = boxSize([item.text], phone);
    return clampBox({
      id: item.id,
      lines: [item.text],
      font: size.font,
      w: size.width,
      h: size.height,
      x: item.x,
      y: item.y,
      angle: item.angle,
    }, view);
  });
  return { arrows, labels, westEdge, eastEdge };
}

export function layoutElevationBoxes(view, toScreen, occupied = [], distancesOn = false) {
  const phone = view.vw < 520;
  const galilee = toScreen(...GALILEE);
  const jerusalem = toScreen(...JERUSALEM);
  const jericho = toScreen(...JERICHO);
  const dead = toScreen(...DEAD);
  const nebo = toScreen(...NEBO);
  const items = [
    {
      id: "jerusalem",
      name: "Jerusalem",
      feet: 2500,
      point: jerusalem,
      x: distancesOn ? jerusalem.x - (phone ? 6 : 8) : jerusalem.x - (phone ? 54 : 72),
      y: distancesOn ? jerusalem.y - (phone ? 52 : 62) : jerusalem.y - (phone ? 28 : 32),
    },
    {
      id: "galilee",
      name: "Sea of Galilee",
      feet: -700,
      point: galilee,
      x: galilee.x - (phone ? 78 : 108),
      y: galilee.y + (distancesOn ? (phone ? 34 : 38) : 6),
    },
    {
      id: "jericho",
      name: "Jericho",
      feet: -850,
      point: jericho,
      x: jericho.x + (phone ? 52 : 70),
      y: jericho.y - (distancesOn ? (phone ? 28 : 24) : 6),
    },
    {
      id: "dead",
      name: "Dead Sea",
      feet: -1400,
      point: dead,
      x: dead.x + (phone ? 58 : 68),
      y: dead.y + (phone ? 38 : 18),
    },
    {
      id: "nebo",
      name: "Mount Nebo",
      feet: 2700,
      point: nebo,
      x: nebo.x + (phone ? 62 : 28),
      y: nebo.y - (phone ? 4 : -30),
    },
  ];
  const boxes = items.map((item) => {
    const lines = [item.name, formatFeet(item.feet)];
    const size = boxSize(lines, phone);
    return clampBox({
      id: item.id,
      lines,
      font: size.font,
      w: size.width,
      h: size.height,
      x: item.x,
      y: item.y,
      px: item.point.x,
      py: item.point.y,
    }, view);
  });
  separate(boxes, view, occupied);
  return boxes;
}

export function layoutDistances(view, toScreen, coastLonAt) {
  const phone = view.vw < 520;
  const dan = toScreen(...DAN);
  const beer = toScreen(...BEERSHEBA);
  const jerusalem = toScreen(...JERUSALEM);
  const jericho = toScreen(...JERICHO);
  const nebo = toScreen(...NEBO);
  const galileeSouth = toScreen(...southTip(waterGeometry.galilee));
  const galileeLat = 32.82;
  const jerLat = 31.778;
  const judahLat = 31.56;
  const galileeCoast = coastLonAt(galileeLat);
  const jerCoast = coastLonAt(jerLat);
  const judahCoast = coastLonAt(judahLat);
  const galileeWest = westLon(waterGeometry.galilee, galileeLat);
  const deadWest = westLon(waterGeometry.deadSea, judahLat);
  const deadEast = eastLon(waterGeometry.deadSea);

  const coastAt = (lat) => {
    const lon = coastLonAt(lat);
    return lon == null ? null : toScreen(lon, lat);
  };
  const galWest = toScreen(galileeCoast ?? 34.95, galileeLat);
  const galEast = toScreen(galileeWest, galileeLat);
  const medWest = coastAt(jerLat) || toScreen(34.62, jerLat);
  const judahWest = coastAt(judahLat) || toScreen(34.57, judahLat);
  const judahEast = toScreen(deadWest, judahLat);
  const eastAnchor = Math.max(dan.x, beer.x, nebo.x, toScreen(deadEast, 31.5).x);
  const barX = Math.min(view.vw - (phone ? 22 : 28), eastAnchor + (phone ? 20 : 30));

  const jerichoOffset = offsetPoint(jerusalem, jericho, 0.52, phone ? 16 : 18);
  const galileeOffset = offsetPoint(jerusalem, galileeSouth, 0.48, phone ? -22 : -28);

  const arrows = [
    {
      id: "dan-beer",
      kind: "bar",
      x1: barX,
      y1: dan.y,
      x2: barX,
      y2: beer.y,
      ticks: [
        { x1: dan.x + 8, y1: dan.y, x2: barX, y2: dan.y },
        { x1: beer.x + 8, y1: beer.y, x2: barX, y2: beer.y },
      ],
      label: "150 mi",
      lx: barX - (phone ? 16 : 20),
      ly: dan.y + (beer.y - dan.y) * 0.5,
      angle: readableAngle(barX, beer.y, barX, dan.y),
    },
    {
      id: "galilee-width",
      kind: "span",
      x1: galWest.x,
      y1: galWest.y,
      x2: galEast.x,
      y2: galEast.y,
      label: "30 mi",
      lx: (galWest.x + galEast.x) / 2,
      ly: galWest.y - (phone ? 16 : 18),
      angle: 0,
    },
    {
      id: "med-jerusalem",
      kind: "span",
      x1: medWest.x,
      y1: jerusalem.y,
      x2: jerusalem.x,
      y2: jerusalem.y,
      label: "36 mi",
      lx: medWest.x + (jerusalem.x - medWest.x) * 0.42,
      ly: jerusalem.y - (phone ? 15 : 17),
      angle: 0,
    },
    {
      id: "jerusalem-jericho",
      kind: "span",
      x1: jerusalem.x,
      y1: jerusalem.y,
      x2: jericho.x,
      y2: jericho.y,
      label: "14 mi",
      lx: jerichoOffset.x,
      ly: jerichoOffset.y,
      angle: readableAngle(jerusalem.x, jerusalem.y, jericho.x, jericho.y),
    },
    {
      id: "judah-width",
      kind: "span",
      x1: judahWest.x,
      y1: judahWest.y,
      x2: judahEast.x,
      y2: judahEast.y,
      label: "50 mi",
      lx: judahWest.x + (judahEast.x - judahWest.x) * 0.48,
      ly: judahWest.y + (phone ? 16 : 18),
      angle: 0,
    },
    {
      id: "jerusalem-galilee",
      kind: "span",
      x1: jerusalem.x,
      y1: jerusalem.y,
      x2: galileeSouth.x,
      y2: galileeSouth.y,
      label: "68 mi",
      lx: galileeOffset.x,
      ly: galileeOffset.y,
      angle: readableAngle(jerusalem.x, jerusalem.y, galileeSouth.x, galileeSouth.y),
    },
  ];

  const labels = arrows.flatMap((arrow) => {
    if (arrow.lx < -12 || arrow.ly < -12 || arrow.lx > view.vw + 12 || arrow.ly > view.vh + 12) return [];
    const lines = [arrow.label];
    const size = boxSize(lines, phone);
    return [clampBox({
      id: arrow.id,
      lines,
      font: size.font,
      w: size.width,
      h: size.height,
      x: arrow.lx,
      y: arrow.ly,
      angle: arrow.angle || 0,
    }, view)];
  });

  const lakes = [];
  const lakeLabels = [];
  if (lakeFocused(view, toScreen, waterGeometry.galilee)) {
    const galilee = lakeMeasures("galilee", waterGeometry.galilee, "13 mi", "8 mi", view, toScreen, phone);
    lakes.push(...galilee.arrows);
    lakeLabels.push(...galilee.labels);
  }
  if (lakeFocused(view, toScreen, waterGeometry.deadSea)) {
    const dead = lakeMeasures("dead", waterGeometry.deadSea, "50 mi", "11 mi", view, toScreen, phone);
    lakes.push(...dead.arrows);
    lakeLabels.push(...dead.labels);
  }

  return { arrows, labels, lakes, lakeLabels };
}

export function leaderEnd(box) {
  const dx = box.px - box.x;
  const dy = box.py - box.y;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return { x: box.px, y: box.py };
  const sx = dx === 0 ? Infinity : (box.w / 2) / Math.abs(dx);
  const sy = dy === 0 ? Infinity : (box.h / 2) / Math.abs(dy);
  const scale = Math.min(sx, sy);
  return { x: box.x + dx * scale, y: box.y + dy * scale };
}
