import { useMemo, useRef, useState } from "react";
import { VB_H, VB_W, feetOf, projectNorm } from "./geo.js";
import { profiles } from "./data/profiles.js";

const ROCKS = ["#d9c29a", "#c4a06a", "#8d6244", "#5c4032", "#3a2a24"];

function build(profile, exag) {
  const { miles, elevM } = profile;
  const maxM = miles[miles.length - 1] || 1;
  const yScale = 0.018 * exag;
  const yOf = (meters) => -meters * yScale;
  let minY = 0;
  let maxY = 0;
  for (const meters of elevM) {
    const y = yOf(meters);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const pad = Math.max(18, (maxY - minY) * 0.16);
  const xOf = (mile) => (mile / maxM) * 1000;
  const line = elevM.map((meters, i) => `${i === 0 ? "M" : "L"}${xOf(miles[i]).toFixed(1)} ${yOf(meters).toFixed(1)}`).join(" ");
  const floor = maxY + pad;
  const under = `${line} L1000 ${floor.toFixed(1)} L0 ${floor.toFixed(1)} Z`;
  return { xOf, yOf, line, under, minY: minY - pad, height: maxY - minY + pad * 2, floor, maxM };
}

export default function Cutaway() {
  const [which, setWhich] = useState("we");
  const [exag, setExag] = useState(14);
  const [index, setIndex] = useState(0);
  const svgRef = useRef(null);
  const profile = profiles[which];
  const model = useMemo(() => build(profile, exag), [profile, which, exag]);

  const safeIndex = Math.max(0, Math.min(profile.miles.length - 1, index));
  const meters = profile.elevM[safeIndex];
  const mile = profile.miles[safeIndex];
  const mark = nearestMark(profile, safeIndex);

  const setFromEvent = (event) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const x = ((event.clientX - rect.left) / rect.width) * vb.width + vb.x;
    const t = Math.max(0, Math.min(1, x / 1000));
    const target = t * model.maxM;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < profile.miles.length; i++) {
      const d = Math.abs(profile.miles[i] - target);
      if (d < bestD) {
        best = i;
        bestD = d;
      }
    }
    setIndex(best);
  };

  const base = import.meta.env.BASE_URL;
  const lon = profile.lon[safeIndex];
  const lat = profile.lat[safeIndex];
  const [nx, ny] = projectNorm(lon, lat);
  const trace = profile.lon.map((lo, i) => {
    const [x, y] = projectNorm(lo, profile.lat[i]);
    return `${x * VB_W},${y * VB_H}`;
  }).join(" ");

  const sea = model.yOf(0);
  const waterD = waterPath(profile, model);

  return (
    <div className="cutaway">
      <div className="cut-tools">
        <button type="button" aria-pressed={which === "we"} onClick={() => { setWhich("we"); setIndex(0); }}>
          West to east
        </button>
        <button type="button" aria-pressed={which === "ns"} onClick={() => { setWhich("ns"); setIndex(0); }}>
          North to south
        </button>
        <label>
          Height
          <input
            type="range"
            min={4}
            max={28}
            value={exag}
            aria-label="Vertical exaggeration"
            onChange={(event) => setExag(Number(event.target.value))}
          />
          <span>{exag}×</span>
        </label>
      </div>
      <div className="cut-stage">
        <svg
          ref={svgRef}
          className="profile"
          viewBox={`0 ${model.minY} 1000 ${model.height}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={which === "we" ? "Cross section west to east through Jerusalem" : "Cross section north to south along the rift"}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            setFromEvent(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) setFromEvent(event);
          }}
        >
          <defs>
            <linearGradient id="sky" x1="0" y1={model.minY} x2="0" y2={sea} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#1a3a52" />
              <stop offset="0.55" stopColor="#6e8ea4" />
              <stop offset="1" stopColor="#e6d3b4" />
            </linearGradient>
            <linearGradient id="rock" x1="0" y1={sea} x2="0" y2={model.floor} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#e4d0a8" />
              <stop offset="0.35" stopColor="#b88858" />
              <stop offset="0.7" stopColor="#6d4632" />
              <stop offset="1" stopColor="#2c211c" />
            </linearGradient>
            <clipPath id="under">
              <path d={model.under} />
            </clipPath>
          </defs>
          <rect x="0" y={model.minY} width="1000" height={model.height} fill="url(#sky)" />
          <g clipPath="url(#under)">
            <rect x="0" y={model.minY} width="1000" height={model.height * 2} fill="url(#rock)" />
            {ROCKS.map((color, band) => (
              <path
                key={color}
                d={model.line}
                fill="none"
                stroke={color}
                strokeWidth={10 + band * 7}
                transform={`translate(0 ${8 + band * 11})`}
                opacity={0.55}
              />
            ))}
          </g>
          {waterD && <path d={waterD} fill="#1d6d90" opacity="0.92" />}
          <path d={model.line} fill="none" stroke="#f4efe4" strokeWidth="2.2" />
          <line x1="0" x2="1000" y1={sea} y2={sea} stroke="#f3ddb6" strokeDasharray="6 5" strokeWidth="1.2" />
          <text x="12" y={sea - 6} fill="#f3ddb6" fontSize="13" fontFamily="Georgia, serif">
            sea level
          </text>
          {profile.marks.map((item) => (
            <text
              key={item.id}
              x={model.xOf(item.miles)}
              y={model.yOf(item.elevM) - 10}
              textAnchor="middle"
              fill="#f4f0e6"
              fontSize="13"
              fontFamily="Georgia, serif"
            >
              {item.name}
            </text>
          ))}
          <line
            x1={model.xOf(mile)}
            x2={model.xOf(mile)}
            y1={model.minY}
            y2={model.floor}
            stroke="#f3ddb6"
            strokeWidth="1.4"
          />
          <circle cx={model.xOf(mile)} cy={model.yOf(meters)} r="6" fill="#d7b07a" stroke="#1a140e" strokeWidth="2" />
        </svg>
        <div className="readout">
          <strong>{mark ? mark.name : "Along the section"}</strong>
          <span>
            {Math.round(feetOf(meters)).toLocaleString()} ft · {Math.round(meters).toLocaleString()} m
          </span>
          <div>{mile.toFixed(0)} miles along the section</div>
        </div>
        <div className="mini-map" aria-hidden="true">
          <img src={`${base}basemap/relief-900.jpg`} alt="" />
          <svg viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="none">
            <polyline points={trace} fill="none" stroke="#f3ddb6" strokeWidth="8" />
            <circle cx={nx * VB_W} cy={ny * VB_H} r="16" fill="#d7b07a" stroke="#1a140e" strokeWidth="4" />
          </svg>
        </div>
      </div>
    </div>
  );
}

function nearestMark(profile, index) {
  const mile = profile.miles[index];
  let best = null;
  for (const mark of profile.marks) {
    const d = Math.abs(mark.miles - mile);
    if (!best || d < best.d) best = { mark, d };
  }
  if (best && best.d < 18) return best.mark;
  return null;
}

function waterPath(profile, model) {
  const parts = [];
  let run = [];
  const flush = () => {
    if (run.length < 2) {
      run = [];
      return;
    }
    const top = run.map((p) => `L${model.xOf(p.mile).toFixed(1)} ${model.yOf(0).toFixed(1)}`);
    const start = run[0];
    const d = [
      `M${model.xOf(start.mile).toFixed(1)} ${model.yOf(0).toFixed(1)}`,
      ...run.map((p) => `L${model.xOf(p.mile).toFixed(1)} ${model.yOf(p.meters).toFixed(1)}`),
      ...top.reverse(),
      "Z",
    ].join(" ");
    parts.push(d);
    run = [];
  };
  profile.elevM.forEach((meters, i) => {
    const lake = meters < -200;
    const sea = Math.abs(meters) < 0.5;
    if (lake || sea) run.push({ mile: profile.miles[i], meters: lake ? meters : -40 });
    else flush();
  });
  flush();
  return parts.join(" ");
}
