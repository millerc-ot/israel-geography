import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { mercator } from "./geo.js";
import { loadGrid } from "./grid.js";

const LABELS = [
  ["Hermon", 35.86, 33.38],
  ["Galilee", 35.58, 32.82],
  ["Jezreel", 35.22, 32.5],
  ["Carmel", 35.05, 32.75],
  ["Jerusalem", 35.23, 31.78],
  ["Dead Sea", 35.48, 31.5],
  ["Negev", 34.95, 30.55],
  ["Moab", 35.95, 31.5],
];

function colorFor(meters, kind) {
  if (kind === 1 || kind === 4) return [0.16, 0.36, 0.5];
  if (kind === 2) return [0.28, 0.58, 0.68];
  if (kind === 3) return [0.14, 0.36, 0.5];
  const stops = [
    [-400, [0.72, 0.62, 0.46]],
    [0, [0.62, 0.56, 0.4]],
    [200, [0.5, 0.48, 0.3]],
    [600, [0.48, 0.36, 0.26]],
    [1100, [0.58, 0.48, 0.38]],
    [2000, [0.78, 0.74, 0.68]],
    [2900, [0.92, 0.91, 0.88]],
  ];
  const e = Math.max(stops[0][0], Math.min(stops[stops.length - 1][0], meters));
  for (let i = 0; i < stops.length - 1; i++) {
    const [e0, c0] = stops[i];
    const [e1, c1] = stops[i + 1];
    if (e >= e0 && e <= e1) {
      const t = (e - e0) / (e1 - e0);
      return c0.map((c, k) => c + (c1[k] - c) * t);
    }
  }
  return stops[stops.length - 1][1];
}

export default function Terrain() {
  const mountRef = useRef(null);
  const [failed, setFailed] = useState(false);
  const [exag, setExag] = useState(16);
  const [labelPos, setLabelPos] = useState([]);
  const state = useRef(null);

  useEffect(() => {
    const host = mountRef.current;
    let dead = false;
    let frame = 0;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
      if (!renderer.getContext()) throw new Error("no webgl");
    } catch {
      setFailed(true);
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x101820, 1);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x101820, 2.2, 5.5);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 20);
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const sun = new THREE.DirectionalLight(0xfff4e0, 1.25);
    sun.position.set(-0.6, 1.2, 0.4);
    scene.add(sun);

    const pointer = { down: false, x: 0, y: 0, az: -0.45, pol: 1.05, dist: 1.85 };

    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    loadGrid()
      .then((grid) => {
        if (dead) return;
        const { w, h, elev, kind, lonMin, lonMax, latMax, latMin } = grid;
        const planeH = h / w;
        const geo = new THREE.PlaneGeometry(1, planeH, w - 1, h - 1);
        geo.rotateX(-Math.PI / 2);
        const colors = new Float32Array(w * h * 3);
        for (let i = 0; i < w * h; i++) {
          const [r, g, b] = colorFor(elev[i], kind[i]);
          colors[i * 3] = r;
          colors[i * 3 + 1] = g;
          colors[i * 3 + 2] = b;
        }
        geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
        const mesh = new THREE.Mesh(geo, mat);
        scene.add(mesh);
        const mTop = mercator(latMax);
        const mBot = mercator(latMin);
        const widthM = ((lonMax - lonMin) * Math.PI) / 180 * 6371000 * Math.cos(((latMax + latMin) / 2) * Math.PI / 180);
        state.current = { grid, mesh, widthM, mTop, mBot, planeH, renderer, scene, camera, pointer, host, exag: 16 };
        applyExag(16);
      })
      .catch(() => setFailed(true));

    const applyExag = (value) => {
      const s = state.current;
      if (!s) return;
      const pos = s.mesh.geometry.attributes.position;
      const { w, h, elev } = s.grid;
      for (let i = 0; i < w * h; i++) pos.setY(i, (elev[i] / s.widthM) * value);
      pos.needsUpdate = true;
      s.mesh.geometry.computeVertexNormals();
    };
    state.current = { ...(state.current || {}), applyExag, pointer, camera, renderer, scene, host };

    const onDown = (event) => {
      pointer.down = true;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };
    const onUp = () => {
      pointer.down = false;
    };
    const onMove = (event) => {
      if (!pointer.down) return;
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.az -= dx * 0.005;
      pointer.pol = Math.max(0.35, Math.min(1.35, pointer.pol + dy * 0.004));
    };
    const onWheel = (event) => {
      event.preventDefault();
      pointer.dist = Math.max(0.7, Math.min(3.4, pointer.dist * Math.exp(event.deltaY * 0.001)));
    };
    host.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointermove", onMove);
    host.addEventListener("wheel", onWheel, { passive: false });

    let labelTick = 0;
    const tick = () => {
      if (dead) return;
      const s = state.current;
      if (s?.mesh) {
        const { pointer: pnt, camera: cam } = s;
        cam.position.set(
          pnt.dist * Math.sin(pnt.pol) * Math.sin(pnt.az),
          pnt.dist * Math.cos(pnt.pol),
          pnt.dist * Math.sin(pnt.pol) * Math.cos(pnt.az),
        );
        cam.lookAt(0, 0.02, 0);
        if (labelTick++ % 4 === 0) {
          const wide = (s.pointer?.dist || 1.85) > 2.15;
          const major = new Set(["Hermon", "Galilee", "Jerusalem", "Dead Sea", "Negev"]);
          const raw = LABELS.filter(([name]) => !wide || major.has(name)).map(([name, lon, lat]) => {
            const x = (lon - s.grid.lonMin) / (s.grid.lonMax - s.grid.lonMin) - 0.5;
            const yn = (s.mTop - mercator(lat)) / (s.mTop - s.mBot);
            const z = (yn - 0.5) * s.planeH;
            const hit = sampleNearest(s.grid, lon, lat);
            const y = ((hit || 0) / s.widthM) * (s.exag || 16);
            const v = new THREE.Vector3(x, y, z).project(cam);
            return {
              name,
              pinX: (v.x * 0.5 + 0.5) * host.clientWidth,
              pinY: (-v.y * 0.5 + 0.5) * host.clientHeight,
              on: v.z < 1,
            };
          }).filter((label) => label.on);
          raw.sort((a, b) => a.pinY - b.pinY);
          const placed = [];
          for (const label of raw) {
            const side = label.pinX < host.clientWidth * 0.55 ? -1 : 1;
            let x = label.pinX + side * 46;
            let y = label.pinY - 6;
            let guard = 0;
            while (placed.some((other) => Math.abs(other.x - x) < 86 && Math.abs(other.y - y) < 18) && guard < 10) {
              y -= 18;
              guard += 1;
            }
            x = Math.max(36, Math.min(host.clientWidth - 36, x));
            y = Math.max(14, y);
            placed.push({ ...label, x, y });
          }
          setLabelPos(placed);
        }
      }
      renderer.render(scene, camera);
      frame = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      dead = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      host.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointermove", onMove);
      host.removeEventListener("wheel", onWheel);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
      state.current = null;
    };
  }, []);

  useEffect(() => {
    const s = state.current;
    if (!s?.mesh) return;
    s.exag = exag;
    const pos = s.mesh.geometry.attributes.position;
    const { w, h, elev } = s.grid;
    for (let i = 0; i < w * h; i++) pos.setY(i, (elev[i] / s.widthM) * exag);
    pos.needsUpdate = true;
    s.mesh.geometry.computeVertexNormals();
  }, [exag]);

  if (failed) {
    const base = import.meta.env.BASE_URL;
    return (
      <div className="terrain-wrap">
        <img className="terrain-fallback" src={`${base}basemap/relief-1600.jpg`} alt="Relief of the land. 3D is not available in this browser." />
      </div>
    );
  }

  return (
    <div className="terrain-wrap">
      <div ref={mountRef} style={{ position: "absolute", inset: 0 }} />
      <svg className="leaders" aria-hidden="true">
        {labelPos.map((label) => (
          <line key={label.name} x1={label.pinX} y1={label.pinY} x2={label.x} y2={label.y} />
        ))}
      </svg>
      {labelPos.map((label) => (
        <span key={`d-${label.name}`} className="terrain-dot" style={{ left: label.pinX, top: label.pinY }} />
      ))}
      {labelPos.map((label) => (
        <div key={label.name} className="terrain-label" style={{ left: label.x, top: label.y }}>
          {label.name}
        </div>
      ))}
      <div className="terrain-hud">
        <label>
          Height
          <input
            type="range"
            min={4}
            max={30}
            value={exag}
            aria-label="Vertical exaggeration"
            onChange={(event) => setExag(Number(event.target.value))}
          />
          <span>{exag}×</span>
        </label>
        <span className="hint">Drag to turn. Scroll to zoom.</span>
      </div>
    </div>
  );
}

function sampleNearest(grid, lon, lat) {
  const x = (lon - grid.lonMin) / (grid.lonMax - grid.lonMin);
  const y = (mercator(grid.latMax) - mercator(lat)) / (mercator(grid.latMax) - mercator(grid.latMin));
  const ix = Math.max(0, Math.min(grid.w - 1, Math.round(x * (grid.w - 1))));
  const iy = Math.max(0, Math.min(grid.h - 1, Math.round(y * (grid.h - 1))));
  return grid.elev[iy * grid.w + ix];
}
