import { useEffect, useMemo, useState } from "react";
import { photos } from "./data/photos.js";
import { historyTopics, jerusalemEras, journeys, tourOrder } from "./data/content.js";
import { loadGrid, measureLine } from "./grid.js";

const cores = Object.fromEntries(photos.filter((photo) => photo.core).map((photo) => [photo.site, photo]));

export default function GoDeeper({ topic, onTopic, historyId, onHistory, journeyId, onJourney, playing, onPlaying, t, onStats, onLocate }) {
  const journey = journeys.find((item) => item.id === journeyId) || journeys[0];
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let cancel = false;
    setStats(null);
    loadGrid()
      .then((grid) => {
        if (cancel) return;
        const measured = measureLine(grid, journey.line);
        setStats(measured);
        onStats?.(measured);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, [journey.id]);

  const live = stats ? atTime(stats, t) : null;

  return (
    <>
      <p className="kicker optional-kicker">Optional · not on the quiz</p>
      <h2>Go deeper</h2>
      <div className="layer-row">
        {[
          ["journeys", "Journeys"],
          ["history", "History"],
          ["jerusalem", "Jerusalem"],
          ["photos", "Photos"],
        ].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={topic === id} onClick={() => onTopic(id)}>
            {label}
          </button>
        ))}
      </div>
      {topic === "journeys" && (
        <>
          <div className="topic-list">
            {journeys.map((item) => (
              <button key={item.id} type="button" aria-pressed={item.id === journey.id} onClick={() => onJourney(item.id)}>
                <span>{item.title}</span>
                <span className="hint">{item.fromLecture ? "From the lectures" : "Suggested"}</span>
              </button>
            ))}
          </div>
          <h3>{journey.title}</h3>
          <p className="biblical">{journey.scripture}</p>
          {journey.lectureNote && <p className="hint">{journey.lectureNote}</p>}
          {!journey.fromLecture && <p className="hint">Suggested. Not from the lecture slides, and not on the quiz.</p>}
          <div className="counters">
            <div className="counter">
              {live ? live.miles.toFixed(1) : "–"}
              <small>miles</small>
            </div>
            <div className="counter">
              {live ? Math.round(live.climbed).toLocaleString() : "–"}
              <small>feet climbed</small>
            </div>
          </div>
          <div className="row">
            <button type="button" className="primary" onClick={() => onPlaying(!playing)}>
              {playing ? "Pause" : t > 0.02 && t < 0.98 ? "Resume" : "Walk it"}
            </button>
          </div>
          {rich(journey.body)}
        </>
      )}
      {topic === "history" && <HistoryNote id={historyId} onHistory={onHistory} />}
      {topic === "jerusalem" && <JerusalemNote />}
      {topic === "photos" && <PhotoTour onLocate={onLocate} />}
    </>
  );
}

function HistoryNote({ id, onHistory }) {
  const topic = historyTopics.find((item) => item.id === id) || historyTopics[0];
  return (
    <>
      <div className="layer-row">
        {historyTopics.map((item) => (
          <button key={item.id} type="button" aria-pressed={item.id === id} onClick={() => onHistory(item.id)}>
            {item.title}
          </button>
        ))}
      </div>
      <h3>{topic.title}</h3>
      {id !== "tribes" && id !== "conquest" && id !== "kingdom" && id !== "prophets" ? null : (
        <p className="hint">The shapes are simplified teaching outlines. Boundaries on a real atlas are finer than this.</p>
      )}
      {rich(topic.body)}
    </>
  );
}

function JerusalemNote() {
  return (
    <>
      <p className="hint">
        A teaching drawing of the city's growth. It is not a survey, and it is not on the quiz. The model photographs are the Holyland model of Herodian Jerusalem.
      </p>
    </>
  );
}

export function JerusalemStage({ era, onEra }) {
  const entry = jerusalemEras[era];
  const showSolomon = era === 1;
  const showHezekiah = era >= 2;
  const showHerod = era >= 3;
  const related = useMemo(() => photosForEra(entry.id), [entry.id]);
  const [shot, setShot] = useState(related[0]?.id);
  useEffect(() => setShot(related[0]?.id), [entry.id]);
  const photo = related.find((item) => item.id === shot) || related[0];
  const base = import.meta.env.BASE_URL;

  return (
    <div className="city-wrap">
      <svg className="city-svg" viewBox="0 0 400 520" role="img" aria-label={entry.title}>
        <rect width="400" height="520" fill="#cbb892" />
        <path d="M250 40 C270 120 255 200 275 280 C290 340 270 420 285 500" fill="none" stroke="#b08960" strokeWidth="28" strokeLinecap="round" />
        <path d="M40 300 C80 340 90 420 160 470 C230 500 300 490 340 500" fill="none" stroke="#a88868" strokeWidth="22" strokeLinecap="round" />
        <path d="M150 80 C155 180 145 300 170 420" fill="none" stroke="#c4a57c" strokeWidth="16" strokeLinecap="round" />
        <path d="M300 80 C330 160 310 240 340 320 C360 390 330 450 350 500" fill="#8a9a6a" opacity="0.35" />
        <line x1="300" y1="230" x2="318" y2="168" stroke="#3a2a1c" strokeWidth="0.8" />
        <text x="292" y="162" fill="#243024" fontSize="13" fontFamily="Georgia, serif">Mount of Olives</text>
        <text x="24" y="28" fill="#3a2a1c" fontSize="13" fontFamily="Georgia, serif">N</text>
        <polygon points="20,40 28,18 36,40" fill="#3a2a1c" />

        <path d="M198 268 L236 286 L240 352 L206 372 L184 330 L190 286 Z" fill="#f3e6cc" stroke="#4a372c" strokeWidth="3" />
        <line x1="210" y1="300" x2="118" y2="248" stroke="#3a2a1c" strokeWidth="0.8" />
        <text x="28" y="244" fill="#2a2118" fontSize="13" fontFamily="Georgia, serif">City of David</text>
        <circle cx="232" cy="318" r="3.5" fill="#5f9eb4" />
        <line x1="236" y1="318" x2="300" y2="318" stroke="#1c3c48" strokeWidth="0.8" />
        <text x="304" y="322" fill="#1c3c48" fontSize="12" fontFamily="Georgia, serif">Gihon</text>

        {showSolomon && (
          <g>
            <rect x="186" y="196" width="58" height="64" fill="#f7efe0" stroke="#4a372c" strokeWidth="3" />
            <line x1="215" y1="196" x2="215" y2="150" stroke="#3a2a1c" strokeWidth="0.8" />
            <text x="188" y="144" fill="#2a2118" fontSize="13" fontFamily="Georgia, serif">Temple</text>
          </g>
        )}
        {showHezekiah && (
          <g>
            <path d="M70 188 L176 176 L184 250 L178 348 L96 366 L58 270 Z" fill="#f6edd9" stroke="#4a372c" strokeWidth="4" />
            <line x1="110" y1="270" x2="48" y2="200" stroke="#3a2a1c" strokeWidth="0.8" />
            <text x="16" y="194" fill="#2a2118" fontSize="13" fontFamily="Georgia, serif">Western hill</text>
            <text x="16" y="176" fill="#4a372c" fontSize="11" fontFamily="Georgia, serif">Broad Wall</text>
            <path d="M232 318 C220 340 210 350 198 362" fill="none" stroke="#5f9eb4" strokeWidth="3" />
            <circle cx="198" cy="366" r="3.5" fill="#5f9eb4" />
            <line x1="198" y1="370" x2="198" y2="404" stroke="#1c3c48" strokeWidth="0.8" />
            <text x="168" y="418" fill="#1c3c48" fontSize="12" fontFamily="Georgia, serif">Siloam</text>
          </g>
        )}
        {showHerod && (
          <g>
            <path d="M64 170 L250 150 L246 360 L90 378 L48 250 Z" fill="#f8f1e4" stroke="#4a372c" strokeWidth="3" opacity="0.95" />
            <rect x="168" y="148" width="96" height="128" fill="#fffaf2" stroke="#4a372c" strokeWidth="4" />
            <rect x="156" y="132" width="32" height="28" fill="#efe2c8" stroke="#4a372c" strokeWidth="3" />
            <line x1="216" y1="180" x2="300" y2="120" stroke="#3a2a1c" strokeWidth="0.8" />
            <text x="304" y="116" fill="#2a2118" fontSize="13" fontFamily="Georgia, serif">Temple Mount</text>
            <line x1="172" y1="146" x2="120" y2="108" stroke="#3a2a1c" strokeWidth="0.8" />
            <text x="78" y="104" fill="#2a2118" fontSize="11" fontFamily="Georgia, serif">Antonia</text>
            <line x1="110" y1="250" x2="48" y2="200" stroke="#3a2a1c" strokeWidth="0.8" />
            <text x="16" y="194" fill="#2a2118" fontSize="13" fontFamily="Georgia, serif">Upper City</text>
            <circle cx="200" cy="368" r="3.5" fill="#5f9eb4" />
            <line x1="204" y1="368" x2="250" y2="400" stroke="#1c3c48" strokeWidth="0.8" />
            <text x="254" y="404" fill="#1c3c48" fontSize="12" fontFamily="Georgia, serif">Siloam</text>
          </g>
        )}
        <text x="250" y="500" fill="#5a4632" fontSize="12" fontFamily="Georgia, serif">Kidron</text>
        <text x="70" y="470" fill="#5a4632" fontSize="12" fontFamily="Georgia, serif">Hinnom</text>
      </svg>
      <div className="panel" style={{ position: "absolute", right: 8, top: 8, width: "min(18rem, 46%)", maxHeight: "70%", borderRadius: 12, overflow: "auto" }}>
        <div className="panel-scroll">
          <p className="kicker optional-kicker">Optional</p>
          <h3 style={{ marginTop: 0 }}>{entry.title}</h3>
          <p className="biblical">{entry.scripture}</p>
          <div className="layer-row">
            {jerusalemEras.map((item, index) => (
              <button key={item.id} type="button" aria-pressed={index === era} onClick={() => onEra(index)}>
                {index + 1}
              </button>
            ))}
          </div>
          {photo && (
            <figure className="photo-frame">
              <img src={`${base}${photo.web}`} alt={photo.photoSite} />
              <figcaption className="caption">{photo.description}</figcaption>
            </figure>
          )}
          <div className="film">
            {related.map((item) => (
              <button key={item.id} type="button" aria-pressed={item.id === photo?.id} aria-label={item.photoSite} onClick={() => setShot(item.id)}>
                <img src={`${base}${item.thumb}`} alt="" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function photosForEra(id) {
  const keys = {
    david: ["ophel-city-of-david"],
    solomon: ["temple-mount"],
    hezekiah: ["hezekiahs-tunnel", "pool-of-siloam", "gihon-spring"],
    herod: ["holyland-model", "southern-steps-temple-mount", "western-wall", "temple-mount"],
  }[id] || [];
  const list = [];
  for (const key of keys) {
    list.push(...photos.filter((photo) => photo.site === key));
  }
  return list;
}

export function ExileStage() {
  return (
    <div className="exile-wrap">
      <svg viewBox="0 0 680 420" role="img" aria-label="Diagram of the deportations to Assyria and Babylon">
        <rect width="680" height="420" fill="#14303a" />
        <path d="M40 40 C90 80 70 160 100 220 C120 280 80 340 90 400 L20 400 L20 40 Z" fill="#1d4e66" />
        <text x="28" y="200" fill="#d5e6ee" fontSize="13" fontFamily="Georgia, serif">Great Sea</text>
        <rect x="150" y="150" width="70" height="78" rx="8" fill="rgba(90,150,170,0.85)" />
        <text x="158" y="142" fill="#f4f0e6" fontSize="14" fontFamily="Georgia, serif">Israel</text>
        <rect x="150" y="236" width="70" height="70" rx="8" fill="rgba(176,96,72,0.9)" />
        <text x="158" y="228" fill="#f4f0e6" fontSize="14" fontFamily="Georgia, serif">Judah</text>
        <rect x="430" y="46" width="150" height="70" rx="10" fill="#245868" />
        <text x="448" y="76" fill="#f4f0e6" fontSize="16" fontFamily="Georgia, serif">Assyria</text>
        <text x="448" y="98" fill="#f3ddb6" fontSize="13" fontFamily="Georgia, serif">Nineveh</text>
        <rect x="450" y="250" width="150" height="70" rx="10" fill="#6d4a32" />
        <text x="468" y="280" fill="#f4f0e6" fontSize="16" fontFamily="Georgia, serif">Babylon</text>
        <text x="468" y="302" fill="#f3ddb6" fontSize="13" fontFamily="Georgia, serif">the exile</text>
        <path d="M220 180 C300 140 360 100 430 80" fill="none" stroke="#f3ddb6" strokeWidth="3" />
        <text x="280" y="120" fill="#f3ddb6" fontSize="14" fontFamily="Georgia, serif">722 BC</text>
        <path d="M220 270 C320 270 380 290 450 290" fill="none" stroke="#e6c27a" strokeWidth="3" />
        <text x="280" y="258" fill="#e6c27a" fontSize="14" fontFamily="Georgia, serif">605 · 597 · 586</text>
        <text x="150" y="360" fill="#d5e6ee" fontSize="13" fontFamily="Georgia, serif">Hosea, Amos → Israel</text>
        <text x="150" y="382" fill="#d5e6ee" fontSize="13" fontFamily="Georgia, serif">Isaiah, Jeremiah → Judah</text>
        <text x="430" y="150" fill="#d5e6ee" fontSize="13" fontFamily="Georgia, serif">Jonah, Nahum → Nineveh</text>
        <text x="430" y="360" fill="#d5e6ee" fontSize="13" fontFamily="Georgia, serif">Ezekiel, Daniel → Babylon</text>
      </svg>
    </div>
  );
}

function PhotoTour({ onLocate }) {
  const sequence = useMemo(() => {
    const list = [];
    for (const site of tourOrder) {
      list.push(...photos.filter((photo) => photo.site === site && photo.role !== "background"));
    }
    return list;
  }, []);
  const [index, setIndex] = useState(0);
  const photo = sequence[index];
  useEffect(() => {
    if (photo && onLocate) onLocate(photo);
  }, [photo?.id]);
  const base = import.meta.env.BASE_URL;
  if (!photo) return null;
  return (
    <>
      <p className="hint">
        {index + 1} of {sequence.length}. Photographs load as you open them. Captions are Chris Miller's descriptions. Not on the quiz.
      </p>
      <h3>{photo.photoSite}</h3>
      <figure className="photo-frame">
        <img key={photo.id} src={`${base}${photo.web}`} alt={photo.photoSite} />
        <figcaption className="caption">{photo.description}</figcaption>
      </figure>
      <div className="row">
        <button type="button" onClick={() => setIndex((index + sequence.length - 1) % sequence.length)}>
          Back
        </button>
        <button type="button" className="primary" onClick={() => setIndex((index + 1) % sequence.length)}>
          Next place
        </button>
      </div>
    </>
  );
}

function atTime(stats, t) {
  const last = stats.samples[stats.samples.length - 1];
  const target = (t || 0) * last.miles;
  let chosen = stats.samples[0];
  for (const sample of stats.samples) {
    if (sample.miles <= target) chosen = sample;
    else break;
  }
  return chosen;
}

export function rich(text) {
  return text.split(/\n\n/).map((para, i) => (
    <p key={i}>
      {para.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
        part.startsWith("**") ? <strong key={j}>{part.slice(2, -2)}</strong> : part,
      )}
    </p>
  ));
}

export { cores };
