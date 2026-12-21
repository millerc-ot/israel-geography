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

function southTip(ring) {
  return ring.reduce((best, point) => (point[1] < best[1] ? point : best), ring[0]);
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
  const top = 36;
  const bottom = view.vh - 62;
  box.x = Math.min(view.vw - box.w / 2 - 6, Math.max(box.w / 2 + 6, box.x));
  box.y = Math.min(bottom - box.h / 2, Math.max(top + box.h / 2, box.y));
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
        const dx = (boxes[i].w + other.w) / 2 + 6;
        const vertical = Math.abs(boxes[i].y - other.y) <= Math.abs(boxes[i].x - other.x) || locked.includes(other);
        if (vertical) {
          if (boxes[i].y <= other.y) boxes[i].y -= dy / (locked.includes(other) ? 1 : 2);
          else boxes[i].y += dy / (locked.includes(other) ? 1 : 2);
          if (!locked.includes(other) && boxes.includes(other)) {
            if (boxes[i].y <= other.y) other.y += dy / 2;
            else other.y -= dy / 2;
            clampBox(other, view);
          }
        } else if (boxes[i].x <= other.x) {
          boxes[i].x -= dx / 2;
          if (!locked.includes(other) && boxes.includes(other)) other.x += dx / 2;
        } else {
          boxes[i].x += dx / 2;
          if (!locked.includes(other) && boxes.includes(other)) other.x -= dx / 2;
        }
        clampBox(boxes[i], view);
        if (!locked.includes(other) && boxes.includes(other)) clampBox(other, view);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return boxes;
}

function legendBox(view) {
  const phone = view.vw < 520;
  return { id: "legend", x: phone ? 62 : 70, y: 19, w: phone ? 108 : 124, h: 22 };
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
  const locked = [...occupied];
  if (distancesOn) locked.push(legendBox(view));
  separate(boxes, view, locked);
  return boxes;
}

export function layoutDistances(view, toScreen, coastLonAt) {
  const phone = view.vw < 520;
  const dan = toScreen(...DAN);
  const beer = toScreen(...BEERSHEBA);
  const jerusalem = toScreen(...JERUSALEM);
  const jericho = toScreen(...JERICHO);
  const galileeSouth = toScreen(...southTip(waterGeometry.galilee));
  const galileeLat = 32.82;
  const jerLat = 31.778;
  const judahLat = 31.56;
  const galileeCoast = coastLonAt(galileeLat);
  const jerCoast = coastLonAt(jerLat);
  const judahCoast = coastLonAt(judahLat);
  const galileeWest = westLon(waterGeometry.galilee, galileeLat);
  const deadWest = westLon(waterGeometry.deadSea, judahLat);

  const coastAt = (lat) => {
    const lon = coastLonAt(lat);
    return lon == null ? null : toScreen(lon, lat);
  };
  const galWest = toScreen(galileeCoast ?? 34.95, galileeLat);
  const galEast = toScreen(galileeWest, galileeLat);
  const medWest = coastAt(jerLat) || toScreen(34.62, jerLat);
  const judahWest = coastAt(judahLat) || toScreen(34.57, judahLat);
  const judahEast = toScreen(deadWest, judahLat);

  const shoreXs = [dan, beer, galWest, medWest, judahWest]
    .map((point) => point?.x)
    .filter((x) => x != null);
  const barX = Math.max(18, Math.min(...shoreXs, dan.x, beer.x) - (phone ? 16 : 26));

  const arrows = [
    {
      id: "dan-beer",
      kind: "bar",
      x1: barX,
      y1: dan.y,
      x2: barX,
      y2: beer.y,
      ticks: [
        { x1: dan.x - 8, y1: dan.y, x2: barX, y2: dan.y },
        { x1: beer.x - 8, y1: beer.y, x2: barX, y2: beer.y },
      ],
      label: "~150 mi",
      lx: barX + (phone ? 34 : 42),
      ly: dan.y + (beer.y - dan.y) * 0.62,
    },
    {
      id: "galilee-width",
      kind: "span",
      x1: galWest.x,
      y1: galWest.y,
      x2: galEast.x,
      y2: galEast.y,
      label: "~30 mi",
      lx: (galWest.x + galEast.x) / 2,
      ly: galWest.y - (phone ? 16 : 18),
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
    },
    {
      id: "jerusalem-jericho",
      kind: "span",
      x1: jerusalem.x,
      y1: jerusalem.y,
      x2: jericho.x,
      y2: jericho.y,
      label: "14 mi",
      lx: (jerusalem.x + jericho.x) / 2 + (phone ? 4 : 6),
      ly: Math.min(jerusalem.y, jericho.y) - (phone ? 22 : 24),
    },
    {
      id: "judah-width",
      kind: "span",
      x1: judahWest.x,
      y1: judahWest.y,
      x2: judahEast.x,
      y2: judahEast.y,
      label: "~50 mi",
      lx: judahWest.x + (judahEast.x - judahWest.x) * 0.48,
      ly: judahWest.y + (phone ? 16 : 18),
    },
    {
      id: "jerusalem-galilee",
      kind: "span",
      x1: jerusalem.x,
      y1: jerusalem.y,
      x2: galileeSouth.x,
      y2: galileeSouth.y,
      label: "68 mi",
      lx: (jerusalem.x + galileeSouth.x) / 2 + (phone ? 30 : 40),
      ly: (jerusalem.y + galileeSouth.y) / 2 + (phone ? 6 : 4),
    },
  ];

  const labels = arrows.map((arrow) => {
    const lines = [arrow.label];
    const size = boxSize(lines, phone);
    return clampBox({
      id: arrow.id,
      lines,
      font: size.font,
      w: size.width,
      h: size.height,
      x: arrow.lx,
      y: arrow.ly,
    }, view);
  });
  separate(labels, view, [legendBox(view)]);
  return { arrows, labels };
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
