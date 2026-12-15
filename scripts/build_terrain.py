#!/usr/bin/env python3
"""Build the Israel relief, elevation grid, water shapes, and cutaway profiles.

Elevation: AWS Terrain Tiles in Terrarium encoding (a composite of SRTM,
GMTED2010, and ETOPO1), zoom 10.
https://registry.opendata.aws/terrain-tiles/

The script writes:
  public/basemap/relief-1600.jpg
  public/basemap/relief-900.jpg
  public/basemap/elev.bin
  src/data/waters.js
  src/data/profiles.js

Bounds match src/geo.js. Re-run only when those bounds change.
"""

from __future__ import annotations

import json
import math
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

import numpy as np
from PIL import Image, ImageFilter

LON_MIN, LON_MAX = 33.75, 36.70
LAT_MAX, LAT_MIN = 33.45, 29.45
ZOOM = 10
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TILE_DIR = "/tmp/tiles-il"
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"


def merc(lat_deg: float) -> float:
    phi = math.radians(lat_deg)
    return math.log(math.tan(math.pi / 4 + phi / 2))


M_TOP = merc(LAT_MAX)
M_BOT = merc(LAT_MIN)
Y_SPAN = M_TOP - M_BOT
X_SPAN = math.radians(LON_MAX - LON_MIN)


def tile_float(lat, lon, zoom=ZOOM):
    n = 2**zoom
    lat_r = np.radians(lat)
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - np.log(np.tan(lat_r) + 1.0 / np.cos(lat_r)) / np.pi) / 2.0 * n
    return x, y


def download(z, x, y):
    os.makedirs(TILE_DIR, exist_ok=True)
    dest = os.path.join(TILE_DIR, f"{z}-{x}-{y}.png")
    if os.path.exists(dest) and os.path.getsize(dest) > 1000:
        return dest
    url = URL.format(z=z, x=x, y=y)
    req = urllib.request.Request(url, headers={"User-Agent": "israel-geography-build/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read()
    with open(dest, "wb") as f:
        f.write(data)
    return dest


def blur_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    im = Image.fromarray((mask.astype(np.uint8) * 255), mode="L")
    im = im.filter(ImageFilter.GaussianBlur(radius=radius))
    arr = np.asarray(im).astype(np.float32) / 255.0
    return arr


def chaikin(points, iterations=3):
    pts = [tuple(p) for p in points]
    for _ in range(iterations):
        nxt = []
        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            nxt.append((0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1))
            nxt.append((0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1))
        pts = nxt
    return pts


def hav_km(lon1, lat1, lon2, lat2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def simplify(points, min_km=3.0):
    if len(points) < 3:
        return points
    out = [points[0]]
    for p in points[1:]:
        if hav_km(out[-1][0], out[-1][1], p[0], p[1]) >= min_km:
            out.append(p)
    if out[-1] != points[-1]:
        out.append(points[-1])
    return out


def close_smooth(points, iterations=4, min_km=1.4):
    """Smooth an open ring of (lon, lat) and close it. Keeps a soft shore."""
    opened = chaikin(points + [points[0]], iterations)[:-1]
    opened = simplify(opened, min_km)
    return [[round(lon, 4), round(lat, 4)] for lon, lat in opened]


# Teaching shores: soft shapes that follow the measured water, not the jagged mask.
# Galilee is the harp-shaped Kinneret. The Dead Sea keeps a hint of the Lisan waist.
GALILEE_SHORE = close_smooth(
    [
        (35.615, 32.905),
        (35.645, 32.875),
        (35.655, 32.835),
        (35.640, 32.790),
        (35.610, 32.750),
        (35.575, 32.715),
        (35.545, 32.725),
        (35.515, 32.770),
        (35.505, 32.825),
        (35.530, 32.875),
        (35.570, 32.900),
    ]
)
DEAD_SHORE = close_smooth(
    [
        (35.530, 31.785),
        (35.575, 31.740),
        (35.585, 31.660),
        (35.570, 31.560),
        (35.545, 31.470),
        (35.500, 31.400),
        (35.470, 31.330),
        (35.455, 31.250),
        (35.430, 31.210),
        (35.400, 31.280),
        (35.395, 31.380),
        (35.415, 31.500),
        (35.445, 31.620),
        (35.480, 31.730),
    ]
)


def point_in_ring(lon, lat, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-15) + xi:
            inside = not inside
        j = i
    return inside


def ring_from_mask(mask, lons, lats, step=4):
    """Trace the outer boundary of a boolean mask, roughly, as a smoothed ring.

    Uses the topmost/bottommost/left/right edge per slice so the result is a
    single smooth oval-like shore rather than a jagged contour.
    """
    ys, xs = np.where(mask)
    if len(xs) < 20:
        return []
    # Walk the latitude rows and record west and east shores.
    west, east = [], []
    row_ids = range(int(ys.min()), int(ys.max()) + 1, step)
    for j in row_ids:
        cols = np.where(mask[j])[0]
        if len(cols) < 2:
            continue
        west.append((float(lons[j, cols[0]]), float(lats[j, cols[0]])))
        east.append((float(lons[j, cols[-1]]), float(lats[j, cols[-1]])))
    if len(west) < 4:
        return []
    west_s = simplify(chaikin(west, 2), 1.2)
    east_s = simplify(chaikin(east, 2), 1.2)
    # Close: west north-to-south, then east south-to-north.
    ring = west_s + east_s[::-1]
    return [[round(lon, 4), round(lat, 4)] for lon, lat in ring]


def sample_bilinear(mosaic, xf, yf, origin_x, origin_y):
    px = (xf - origin_x) * 256.0
    py = (yf - origin_y) * 256.0
    h, w, _ = mosaic.shape
    px = np.clip(px, 0, w - 1.001)
    py = np.clip(py, 0, h - 1.001)
    x0 = np.floor(px).astype(np.int32)
    y0 = np.floor(py).astype(np.int32)
    x1 = x0 + 1
    y1 = y0 + 1
    fx = (px - x0)[..., None]
    fy = (py - y0)[..., None]
    c00 = mosaic[y0, x0].astype(np.float32)
    c10 = mosaic[y0, x1].astype(np.float32)
    c01 = mosaic[y1, x0].astype(np.float32)
    c11 = mosaic[y1, x1].astype(np.float32)
    c = c00 * (1 - fx) * (1 - fy) + c10 * fx * (1 - fy) + c01 * (1 - fx) * fy + c11 * fx * fy
    elev = c[..., 0] * 256.0 + c[..., 1] + c[..., 2] / 256.0 - 32768.0
    return elev


def hypsometric(elev, water):
    """water: 0 land, 1 sea, 2 galilee, 3 dead sea, 4 aqaba."""
    stops = [
        (-500, (196, 168, 132)),
        (-200, (188, 164, 128)),
        (0, (186, 170, 132)),
        (80, (176, 168, 122)),
        (200, (154, 148, 96)),
        (450, (132, 118, 78)),
        (750, (118, 96, 70)),
        (1100, (142, 118, 92)),
        (1600, (176, 160, 140)),
        (2300, (214, 208, 198)),
        (2900, (236, 234, 228)),
    ]
    elev_c = np.clip(elev, stops[0][0], stops[-1][0])
    cols = np.zeros(elev.shape + (3,), np.float32)
    for i in range(len(stops) - 1):
        e0, c0 = stops[i]
        e1, c1 = stops[i + 1]
        t = np.clip((elev_c - e0) / (e1 - e0), 0, 1)
        band = (elev_c >= e0) & (elev_c <= e1)
        for k in range(3):
            cols[..., k] = np.where(band, c0[k] + (c1[k] - c0[k]) * t, cols[..., k])
    # Sea: flat blue, slightly deeper where the source bathymetry is deep, but capped.
    sea = water == 1
    depth = np.clip((-elev) / 1200.0, 0, 1)
    sea_col = np.zeros_like(cols)
    sea_col[..., 0] = 36 + (1 - depth) * 50
    sea_col[..., 1] = 78 + (1 - depth) * 55
    sea_col[..., 2] = 112 + (1 - depth) * 40
    cols = np.where(sea[..., None], sea_col, cols)
    gal = water == 2
    cols[gal] = (64, 140, 168)
    dead = water == 3
    cols[dead] = (46, 104, 138)
    aq = water == 4
    cols[aq] = (40, 96, 128)
    return cols


def js_module(name, obj):
    return f"/* Generated by scripts/build_terrain.py. Do not edit by hand. */\nexport const {name} = {json.dumps(obj, separators=(',', ':'))};\n"


def main():
    x0f, y_north = tile_float(LAT_MAX, LON_MIN)
    x1f, y_south = tile_float(LAT_MIN, LON_MAX)
    tx0, tx1 = int(math.floor(float(x0f))), int(math.floor(float(x1f)))
    ty0, ty1 = int(math.floor(float(y_north))), int(math.floor(float(y_south)))
    tiles = [(ZOOM, x, y) for y in range(ty0, ty1 + 1) for x in range(tx0, tx1 + 1)]
    print(f"tiles x {tx0}-{tx1} y {ty0}-{ty1} count {len(tiles)}")
    with ThreadPoolExecutor(max_workers=12) as pool:
        futures = [pool.submit(download, z, x, y) for z, x, y in tiles]
        for fut in as_completed(futures):
            fut.result()
    print("downloaded")

    tw, th = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256
    mosaic = np.zeros((th, tw, 3), np.uint8)
    for _, x, y in tiles:
        im = Image.open(os.path.join(TILE_DIR, f"{ZOOM}-{x}-{y}.png")).convert("RGB")
        arr = np.asarray(im)
        mosaic[(y - ty0) * 256 : (y - ty0 + 1) * 256, (x - tx0) * 256 : (x - tx0 + 1) * 256] = arr

    aspect = X_SPAN / Y_SPAN
    W = 1600
    H = int(round(W / aspect))
    print(f"relief {W}x{H} aspect {aspect:.4f}")

    jj, ii = np.mgrid[0:H, 0:W]
    lon = LON_MIN + (ii + 0.5) / W * (LON_MAX - LON_MIN)
    m = M_TOP - (jj + 0.5) / H * Y_SPAN
    lat = np.degrees(2 * np.arctan(np.exp(m)) - math.pi / 2)
    xf, yf = tile_float(lat, lon)
    elev = sample_bilinear(mosaic, xf, yf, tx0, ty0).astype(np.float32)

    # Mediterranean: walk from the west edge across below-sea-level water.
    # The rift is also below sea level but is inland, behind a coastal plain
    # that sits above sea level, so the walk stops at the shore.
    sea = np.zeros((H, W), bool)
    for j in range(H):
        row = elev[j] < 0
        if not row[0]:
            # Still allow a narrow coastal start a few pixels in (map edge may be land).
            hits = np.where(row)[0]
            if len(hits) == 0 or hits[0] > 12:
                continue
            start = int(hits[0])
        else:
            start = 0
        k = start
        while k < W and row[k]:
            sea[j, k] = True
            k += 1

    # Gulf of Aqaba, the southeast water, separate from the Dead Sea.
    aqaba = (elev < 0) & (lat < 29.72) & (lon > 34.75) & ~sea

    # Raw lake masks are only used to flatten bathymetry. The drawn shores are the
    # smooth teaching shapes, so a cutaway shows the water surface, not the bottom.
    galilee_raw = (elev < -160) & (lat > 32.68) & (lat < 32.93) & (lon > 35.48) & (lon < 35.70)
    dead_raw = (elev < -350) & (lat > 31.15) & (lat < 31.82) & (lon > 35.34) & (lon < 35.62)
    GALILEE_SURFACE = -212.0  # about 700 ft below sea level
    DEAD_SURFACE = -430.0  # about 1,400 ft below sea level

    sea_a = blur_mask(sea | aqaba, 1.6) > 0.45
    water = np.zeros((H, W), np.uint8)
    water[sea_a] = 1
    water[aqaba & ~sea_a] = 4
    water[(lat < 29.72) & (lon > 34.8) & (water == 1)] = 4

    shade_src = elev.copy()
    shade_src[water == 1] = 0
    shade_src[water == 4] = 0
    shade_src[galilee_raw] = GALILEE_SURFACE
    shade_src[dead_raw] = DEAD_SURFACE
    gy, gx = np.gradient(shade_src)
    dlon = (LON_MAX - LON_MIN) / W
    dx_m = dlon * 111320.0 * np.cos(np.radians(lat))
    dlat = np.gradient(lat, axis=0)
    dy_m = dlat * 110574.0
    slope_e = gx / dx_m
    slope_n = gy / dy_m
    az = math.radians(325)
    alt = math.radians(42)
    lx, ly, lz = math.sin(az) * math.cos(alt), math.cos(az) * math.cos(alt), math.sin(alt)
    nx, ny, nz = -slope_e, -slope_n, np.ones_like(shade_src)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz)
    shade = np.clip((nx * lx + ny * ly + nz * lz) / norm, 0, 1)
    # Keep water calmer.
    shade = np.where(water > 0, 0.55 + 0.45 * shade, shade)
    light = 0.42 + 0.78 * shade

    color_elev = elev.copy()
    color_elev[galilee_raw] = -80
    color_elev[dead_raw] = -120
    rgb = hypsometric(color_elev, water) * light[..., None]
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)
    relief = Image.fromarray(rgb, mode="RGB")

    def to_px(ring):
        pts = []
        for lo, la in ring:
            x = (lo - LON_MIN) / (LON_MAX - LON_MIN) * W
            y = (M_TOP - merc(la)) / Y_SPAN * H
            pts.append((x, y))
        return pts

    from PIL import ImageDraw

    draw = ImageDraw.Draw(relief, "RGBA")
    draw.polygon(to_px(GALILEE_SHORE), fill=(64, 146, 174, 255))
    draw.polygon(to_px(DEAD_SHORE), fill=(36, 102, 140, 255))
    out_dir = os.path.join(ROOT, "public", "basemap")
    os.makedirs(out_dir, exist_ok=True)
    relief.save(os.path.join(out_dir, "relief-1600.jpg"), quality=82, optimize=True)
    relief.resize((900, int(round(900 / aspect))), Image.Resampling.LANCZOS).save(
        os.path.join(out_dir, "relief-900.jpg"), quality=80, optimize=True
    )
    print("wrote relief", os.path.getsize(os.path.join(out_dir, "relief-1600.jpg")))

    # Coarse grid for the 3D model. Sea is a flat surface. Lakes sit at their
    # waterlines so the Dead Sea reads as a surface, not a crater.
    GW, GH = 201, int(round(201 / aspect))
    elev_c = np.array(Image.fromarray(shade_src).resize((GW, GH), Image.Resampling.BILINEAR), np.float32)
    kind_img = Image.fromarray(water).resize((GW, GH), Image.Resampling.NEAREST)
    kind_draw = ImageDraw.Draw(kind_img)
    def to_px_grid(ring):
        pts = []
        for lo, la in ring:
            x = (lo - LON_MIN) / (LON_MAX - LON_MIN) * GW
            y = (M_TOP - merc(la)) / Y_SPAN * GH
            pts.append((x, y))
        return pts
    kind_draw.polygon(to_px_grid(GALILEE_SHORE), fill=2)
    kind_draw.polygon(to_px_grid(DEAD_SHORE), fill=3)
    kind_c = np.array(kind_img, np.uint8)
    elev_c = np.where((kind_c == 1) | (kind_c == 4), 0, elev_c)
    elev_c = np.where(kind_c == 2, GALILEE_SURFACE, elev_c)
    elev_c = np.where(kind_c == 3, DEAD_SURFACE, elev_c)
    elev_i = np.clip(np.rint(elev_c), -500, 3200).astype("<i2")
    header = np.array([GW, GH], dtype="<u2").tobytes()
    bounds = np.array([LON_MIN, LON_MAX, LAT_MAX, LAT_MIN], dtype="<f8").tobytes()
    with open(os.path.join(out_dir, "elev.bin"), "wb") as f:
        f.write(b"ILV1")
        f.write(header)
        f.write(bounds)
        f.write(elev_i.tobytes())
        f.write(kind_c.astype(np.uint8).tobytes())
    print(f"elev grid {GW}x{GH} bytes {os.path.getsize(os.path.join(out_dir, 'elev.bin'))}")

    # Water geometry.
    lons = lon
    lats = lat
    coast = []
    for j in range(0, H, 3):
        cols = np.where(water[j] == 1)[0]
        if len(cols) < 4:
            continue
        shore = int(cols[-1])
        coast.append((float(lons[j, shore]), float(lats[j, shore])))
    coast_s = simplify(chaikin(coast, 3), 2.5)
    # Sea polygon: shore north-to-south, then back along the west edge.
    if coast_s:
        north_lat = coast_s[0][1]
        south_lat = coast_s[-1][1]
        sea_ring = [[round(LON_MIN, 4), round(north_lat, 4)]] + [
            [round(lo, 4), round(la, 4)] for lo, la in coast_s
        ]
        sea_ring.append([round(LON_MIN, 4), round(south_lat, 4)])
    else:
        sea_ring = []

    # Aqaba as a small wedge from the mask.
    aq_ring = ring_from_mask(water == 4, lons, lats, step=2)
    gal_ring = GALILEE_SHORE
    dead_ring = DEAD_SHORE

    # Jordan: valley-floor trace, plus a gentle meander so the line reads as a river.
    def valley_lon(lat_q, lo, hi):
        # Sample a single latitude row from the mosaic.
        lon_s = np.linspace(lo, hi, 80)
        lat_s = np.full_like(lon_s, lat_q)
        xf_s, yf_s = tile_float(lat_s, lon_s)
        ev = sample_bilinear(mosaic, xf_s, yf_s, tx0, ty0)
        return float(lon_s[int(np.argmin(ev))]), float(np.min(ev))

    upper = []
    for lat_q in np.linspace(33.20, 32.905, 18):
        lo, ev = valley_lon(lat_q, 35.52, 35.78)
        upper.append((lo, float(lat_q), ev))
    lower = []
    for i, lat_q in enumerate(np.linspace(32.70, 31.78, 36)):
        lo, ev = valley_lon(lat_q, 35.42, 35.68)
        # A small winding offset, pulled back if it would leave the valley floor.
        wind = 0.018 * math.sin(i * 0.85)
        lo2, ev2 = valley_lon(lat_q, lo + wind - 0.01, lo + wind + 0.01)
        # Keep the true valley if the wind climbs more than 40 m.
        if ev2 > ev + 40:
            lo2 = lo
        lower.append((lo2, float(lat_q), ev))

    def smooth_line(samples, window=5, meander=0.0):
        lons_s = [s[0] for s in samples]
        lats_s = [s[1] for s in samples]
        k = window
        r = k // 2
        out = []
        n = len(samples)
        for i in range(n):
            sl = lons_s[max(0, i - r) : min(n, i + r + 1)]
            lo = sum(sl) / len(sl)
            if meander and 0 < i < n - 1:
                lo += meander * math.sin(i * 0.72)
            out.append([round(float(lo), 4), round(float(lats_s[i]), 4)])
        return out

    jordan_upper = smooth_line(upper, 3, meander=0.012)
    jordan_lower = smooth_line(lower, 5, meander=0.022)

    waters = {
        "mediterranean": sea_ring,
        "aqaba": aq_ring,
        "galilee": gal_ring,
        "deadSea": dead_ring,
        "jordanUpper": jordan_upper,
        "jordanLower": jordan_lower,
    }
    with open(os.path.join(ROOT, "src", "data", "waters.js"), "w") as f:
        f.write(js_module("waterGeometry", waters))

    def sample_line(coords, n, marks):
        # coords: list of (lon, lat)
        # Build cumulative km, then resample n points.
        segs = [0.0]
        for a, b in zip(coords, coords[1:]):
            segs.append(segs[-1] + hav_km(a[0], a[1], b[0], b[1]))
        total = segs[-1]
        pts = []
        for i in range(n):
            d = total * i / (n - 1)
            # find segment
            k = 0
            while k < len(segs) - 2 and segs[k + 1] < d:
                k += 1
            span = segs[k + 1] - segs[k] or 1
            t = (d - segs[k]) / span
            lon_q = coords[k][0] + (coords[k + 1][0] - coords[k][0]) * t
            lat_q = coords[k][1] + (coords[k + 1][1] - coords[k][1]) * t
            xf_s, yf_s = tile_float(np.array([lat_q]), np.array([lon_q]))
            ev = float(sample_bilinear(mosaic, xf_s, yf_s, tx0, ty0)[0])
            # The Mediterranean is drawn at its surface. Terrarium stores the
            # sea floor, which would turn the cutaway into a submarine canyon.
            if lon_q < 35.15 and ev < 0:
                ev = 0.0
            elif point_in_ring(lon_q, lat_q, GALILEE_SHORE):
                ev = GALILEE_SURFACE
            elif point_in_ring(lon_q, lat_q, DEAD_SHORE) or (
                35.42 < lon_q < 35.62 and 31.22 < lat_q < 31.78 and ev < -360
            ):
                ev = DEAD_SURFACE
            pts.append([round(d * 0.621371, 2), round(ev, 1), round(lon_q, 4), round(lat_q, 4)])
        # Attach marks by nearest point to a target lon/lat.
        out_marks = []
        for mark in marks:
            best_i, best_d = 0, 1e9
            for i, p in enumerate(pts):
                dist = hav_km(p[2], p[3], mark["lon"], mark["lat"])
                if dist < best_d:
                    best_i, best_d = i, dist
            out_marks.append({**mark, "i": best_i, "miles": pts[best_i][0], "elevM": pts[best_i][1]})
        return {"miles": [p[0] for p in pts], "elevM": [p[1] for p in pts], "lon": [p[2] for p in pts], "lat": [p[3] for p in pts], "marks": out_marks}

    # Through Jerusalem, then a slight bend south so the line crosses the open
    # Dead Sea (the city sits near the lake's north end) and climbs into Moab.
    def we_lat(lon_q):
        if lon_q < 35.32:
            return 31.778
        if lon_q < 35.52:
            t = (lon_q - 35.32) / 0.20
            return 31.778 + (31.55 - 31.778) * t
        return 31.55

    we_line = []
    nwe = 90
    for i in range(nwe):
        lon_q = (LON_MIN + 0.02) + (36.15 - (LON_MIN + 0.02)) * i / (nwe - 1)
        we_line.append((lon_q, we_lat(lon_q)))

    ns_line = [
        (35.857, 33.416),  # Hermon
        (35.70, 33.30),
        (35.655, 33.249),  # Dan
        (35.60, 33.10),  # Hula
        (35.62, 32.95),
        (35.59, 32.85),  # Galilee
        (35.57, 32.72),
        (35.55, 32.50),  # Beth Shean latitude
        (35.54, 32.20),
        (35.52, 31.87),  # Jericho latitude
        (35.50, 31.70),
        (35.47, 31.50),  # Dead Sea
        (35.40, 31.20),
        (35.28, 30.70),
        (35.18, 30.30),
        (35.00, 29.70),
        (34.95, 29.55),  # Eilat
    ]

    profiles = {
        "we": sample_line(
            we_line,
            360,
            [
                {"id": "sea", "name": "Mediterranean", "lon": 34.45, "lat": 31.778},
                {"id": "coast", "name": "Coastal plain", "lon": 34.78, "lat": 31.778},
                {"id": "shephelah", "name": "Shephelah", "lon": 34.98, "lat": 31.778},
                {"id": "jerusalem", "name": "Jerusalem", "lon": 35.23, "lat": 31.778},
                {"id": "wilderness", "name": "Wilderness of Judah", "lon": 35.36, "lat": 31.778},
                {"id": "dead", "name": "Dead Sea", "lon": 35.50, "lat": 31.55},
                {"id": "moab", "name": "Moab", "lon": 35.85, "lat": 31.55},
            ],
        ),
        "ns": sample_line(
            ns_line,
            420,
            [
                {"id": "hermon", "name": "Mount Hermon", "lon": 35.857, "lat": 33.416},
                {"id": "dan", "name": "Dan", "lon": 35.655, "lat": 33.249},
                {"id": "hula", "name": "Hula basin", "lon": 35.60, "lat": 33.10},
                {"id": "galilee", "name": "Sea of Galilee", "lon": 35.59, "lat": 32.82},
                {"id": "jordan", "name": "Jordan Valley", "lon": 35.54, "lat": 32.30},
                {"id": "dead", "name": "Dead Sea", "lon": 35.47, "lat": 31.50},
                {"id": "arabah", "name": "Arabah", "lon": 35.20, "lat": 30.40},
                {"id": "eilat", "name": "Eilat", "lon": 34.95, "lat": 29.55},
            ],
        ),
    }

    # Key readings for the lesson text.
    checks = {
        "jerusalem": None,
        "deadSea": None,
        "galilee": None,
        "hermon": None,
        "beersheba": None,
        "dan": None,
        "hebron": None,
        "gaza": None,
    }
    probes = {
        "jerusalem": (35.231, 31.778),
        "deadSea": (35.48, 31.50),
        "galilee": (35.59, 32.82),
        "hermon": (35.857, 33.416),
        "beersheba": (34.841, 31.245),
        "dan": (35.653, 33.249),
        "hebron": (35.100, 31.532),
        "gaza": (34.466, 31.501),
        "nebo": (35.726, 31.768),
        "coastJudah": (34.70, 31.778),
    }
    readings = {}
    for name, (lo, la) in probes.items():
        xf_s, yf_s = tile_float(np.array([la]), np.array([lo]))
        ev = float(sample_bilinear(mosaic, xf_s, yf_s, tx0, ty0)[0])
        readings[name] = round(ev, 1)
    readings["danToBeershebaMi"] = round(hav_km(35.653, 33.249, 34.841, 31.245) * 0.621371, 1)
    readings["gazaToHebronMi"] = round(hav_km(34.466, 31.501, 35.100, 31.532) * 0.621371, 1)
    readings["beershebaToJerusalemMi"] = round(hav_km(34.841, 31.245, 35.231, 31.778) * 0.621371, 1)
    # Width of Judah at Jerusalem's latitude: coastline to Dead Sea west shore.
    j = int(np.argmin(np.abs(lat[:, 0] - 31.778)))
    sea_cols = np.where(water[j] == 1)[0]
    dead_cols = np.where(water[j] == 3)[0]
    if len(sea_cols) and len(dead_cols):
        coast_lon = float(lons[j, sea_cols[-1]])
        dead_lon = float(lons[j, dead_cols[0]])
        readings["judahWidthMi"] = round(hav_km(coast_lon, 31.778, dead_lon, 31.778) * 0.621371, 1)
        readings["coastLon"] = round(coast_lon, 3)
        readings["deadWestLon"] = round(dead_lon, 3)
    profiles["readings"] = readings
    with open(os.path.join(ROOT, "src", "data", "profiles.js"), "w") as f:
        f.write(js_module("profiles", profiles))
    frame = {
        "lonMin": LON_MIN,
        "lonMax": LON_MAX,
        "latMax": LAT_MAX,
        "latMin": LAT_MIN,
        "vbW": W,
        "vbH": H,
    }
    with open(os.path.join(ROOT, "src", "data", "frame.js"), "w") as f:
        f.write(js_module("frame", frame))
    print(json.dumps(readings, indent=2))
    print("galilee ring", len(gal_ring), "dead ring", len(dead_ring), "coast", len(coast_s), "jordan", len(jordan_lower))
    print("done")


if __name__ == "__main__":
    main()
