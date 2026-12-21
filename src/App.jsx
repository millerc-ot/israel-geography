import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import Cutaway from "./Cutaway.jsx";
import GoDeeper, { ExileStage, JerusalemStage, cores, rich } from "./GoDeeper.jsx";
import MapView from "./MapView.jsx";
import Pilgrim from "./Pilgrim.jsx";

const Terrain = lazy(() => import("./Terrain.jsx"));
import {
  badges,
  conquest,
  course,
  credits,
  elevationQuiz,
  items,
  journeys,
  kingdom,
  lesson,
  prophets,
  quizUnits,
  regions,
  routes,
  sites,
  strips,
  tribes,
  waters,
} from "./data/content.js";
import { choicesFor, isCorrectTap, shuffle } from "./geo.js";
import { loadProgress, recordBest, saveProgress, unitMastery } from "./storage.js";

const byId = Object.fromEntries(items.map((item) => [item.id, item]));
const ALWAYS = new Set(["jordan", "galilee", "dead-sea", "aqaba"]);

function paint(list, emphasis, labeled, role = "normal") {
  const em = new Set(emphasis || []);
  const lab = new Set(labeled || []);
  return list.filter(Boolean).map((item) => ({
    item,
    role: em.has(item.id) ? "emphasis" : role,
    labeled: lab.has(item.id) || em.has(item.id),
  }));
}

export default function App() {
  const saved = useMemo(() => loadProgress(), []);
  const initialIndex = Math.max(0, lesson.findIndex((step) => step.id === saved.lessonId));
  const [view, setView] = useState("title");
  const [lessonIndex, setLessonIndex] = useState(initialIndex < 0 ? 0 : initialIndex);
  const [progress, setProgress] = useState(saved);
  const [selectedId, setSelectedId] = useState(null);
  const [moreSites, setMoreSites] = useState(false);
  const [showElevations, setShowElevations] = useState(false);
  const [showDistances, setShowDistances] = useState(false);
  const [hiRes, setHiRes] = useState(() => window.innerWidth >= 1000);
  const [quiz, setQuiz] = useState(null);
  const [picker, setPicker] = useState(false);
  const [about, setAbout] = useState(false);
  const [gain, setGain] = useState(false);
  const [topic, setTopic] = useState("journeys");
  const [historyId, setHistoryId] = useState("tribes");
  const [journeyId, setJourneyId] = useState(journeys[0].id);
  const [playing, setPlaying] = useState(false);
  const [journeyT, setJourneyT] = useState(0);
  const [era, setEra] = useState(0);
  const [photoPin, setPhotoPin] = useState(null);

  const step = lesson[lessonIndex];

  useEffect(() => {
    const onResize = () => setHiRes(window.innerWidth >= 1000);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (view !== "deeper" || !playing) return undefined;
    let start = performance.now();
    const origin = journeyT;
    let id = 0;
    const tick = (now) => {
      const t = Math.min(1, origin + (now - start) / 20000);
      setJourneyT(t);
      if (t < 1) id = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, journeyId, view]);

  function persist(next) {
    setProgress(next);
    saveProgress(next);
  }

  function goLesson(index) {
    const next = Math.max(0, Math.min(lesson.length - 1, index));
    setLessonIndex(next);
    setView("land");
    setSelectedId(null);
    persist({ ...progress, lessonId: lesson[next].id });
  }

  function startQuiz(unitId, mode) {
    const pool = poolFor(unitId);
    const order = shuffle(pool);
    const first = order[0];
    setQuiz({
      unitId,
      mode,
      pool,
      order: order.map((item) => item.id),
      step: 0,
      phase: "ask",
      results: [],
      choices: mode === "name" ? nameChoices(first, pool) : [],
    });
    setView("quiz");
    setPicker(false);
    setSelectedId(null);
  }

  function answerFind(info) {
    setQuiz((current) => {
      if (!current || current.phase !== "ask" || current.mode !== "find") return current;
      const item = current.pool.find((entry) => entry.id === current.order[current.step]);
      const correct = isCorrectTap(item, info.lon, info.lat, current.pool, byId, info.sx, info.sy, info.toScreen);
      flash(correct);
      return { ...current, phase: "feedback", results: [...current.results, { id: item.id, correct }] };
    });
  }

  function answerName(choiceId) {
    setQuiz((current) => {
      if (!current || current.phase !== "ask" || current.mode !== "name") return current;
      const item = current.pool.find((entry) => entry.id === current.order[current.step]);
      const correct = current.unitId === "elevations" ? choiceId === item.answer : choiceId === item.id;
      flash(correct);
      return { ...current, phase: "feedback", results: [...current.results, { id: item.id, correct, choiceId }] };
    });
  }

  function flash(correct) {
    if (!correct) return;
    setGain(true);
    window.setTimeout(() => setGain(false), 650);
  }

  function nextQuestion() {
    if (!quiz) return;
    const nextStep = quiz.step + 1;
    if (nextStep >= quiz.order.length) {
      const correct = quiz.results.filter((result) => result.correct).length;
      const best = recordBest(progress.best, `${quiz.unitId}:${quiz.mode}`, correct, quiz.results.length);
      const badgesNext = award(best, progress.badges);
      persist({ ...progress, best, badges: badgesNext });
      setQuiz({ ...quiz, phase: "summary", results: quiz.results });
      return;
    }
    const item = quiz.pool.find((entry) => entry.id === quiz.order[nextStep]);
    setQuiz({ ...quiz, step: nextStep, phase: "ask", choices: quiz.mode === "name" ? nameChoices(item, quiz.pool) : [] });
  }

  const mastery = quizUnits.reduce((sum, unit) => sum + unitMastery(progress.best, unit.id), 0) / quizUnits.length;
  const quizFill = quiz && quiz.phase !== "summary" ? quiz.results.filter((result) => result.correct).length / quiz.order.length : mastery;
  const journey = journeys.find((item) => item.id === journeyId);

  const model = buildModel({
    view,
    step,
    quiz,
    selectedId,
    moreSites,
    topic,
    historyId,
    journey,
    journeyT,
    photoPin,
  });

  return (
    <div className="app">
      <a className="skip" href="#lesson-text">Skip to the text</a>
      {view === "title" ? (
        <Title
          mastery={mastery}
          badgesOwned={progress.badges}
          onBegin={() => goLesson(0)}
          onQuiz={() => setPicker(true)}
        />
      ) : (
        <>
          <header className="topbar">
            <button type="button" className="brand" onClick={() => setView("title")}>
              <span className="brand-kicker">{course.course}</span>
              <span className="brand-title">{course.title}</span>
            </button>
            <nav className="units" aria-label="Sections">
              {[
                ["land", "The land"],
                ["cutaway", "Cutaway"],
                ["terrain", "3D"],
                ["quiz", "Quiz"],
                ["deeper", "Deeper"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-current={view === id ? "true" : undefined}
                  onClick={() => {
                    if (id === "quiz") setPicker(true);
                    else {
                      setView(id);
                      if (id === "land") setSelectedId(null);
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
            <div className="mastery" title="Core quiz progress on this device">
              <Pilgrim fill={quizFill} gain={gain} label="Progress" />
              <div className="mastery-track" aria-hidden="true">
                <div className="mastery-fill" style={{ width: `${Math.round(mastery * 100)}%` }} />
              </div>
            </div>
            <div className="tools">
              <button type="button" onClick={() => setAbout(true)}>About</button>
            </div>
          </header>
          <div className="stage">
            {view === "cutaway" ? (
              <Cutaway />
            ) : view === "terrain" ? (
              <Suspense fallback={<div className="terrain-wrap" />}>
                <Terrain />
              </Suspense>
            ) : view === "deeper" && topic === "jerusalem" ? (
              <JerusalemStage era={era} onEra={setEra} />
            ) : view === "deeper" && topic === "history" && historyId === "exile" ? (
              <ExileStage />
            ) : (
              <MapView
                shapes={model.shapes}
                waters={model.waters}
                pins={model.pins}
                hiRes={hiRes}
                tapEnabled={model.tap}
                elevations={view === "land" && showElevations}
                distances={view === "land" && showDistances}
                showMeasures={view === "land"}
                onToggleElevations={() => {
                  setShowElevations((on) => {
                    const next = !on;
                    if (next) setShowDistances(false);
                    return next;
                  });
                }}
                onToggleDistances={() => {
                  setShowDistances((on) => {
                    const next = !on;
                    if (next) setShowElevations(false);
                    return next;
                  });
                }}
                onTap={answerFind}
                onPin={(id) => setSelectedId(id)}
                focus={model.focus}
                focusKey={model.focusKey}
                journey={model.journey}
              />
            )}
            <section className="panel" id="lesson-text">
              <div className="panel-scroll">
                {view === "land" && (
                  selectedId && byId[selectedId] ? (
                    <SiteCard item={byId[selectedId]} onBack={() => setSelectedId(null)} />
                  ) : (
                    <LessonPanel
                      step={step}
                      index={lessonIndex}
                      moreSites={moreSites}
                      onMore={setMoreSites}
                      onOpen={(id) => setSelectedId(id)}
                      onLayerNote={() => {}}
                    />
                  )
                )}
                {view === "cutaway" && <CutawayCopy />}
                {view === "terrain" && <TerrainCopy />}
                {view === "quiz" && quiz && (
                  <QuizPanel quiz={quiz} best={progress.best} onAnswer={answerName} onNext={nextQuestion} onAgain={() => startQuiz(quiz.unitId, quiz.mode)} />
                )}
                {view === "deeper" && (
                  <GoDeeper
                    topic={topic}
                    onTopic={(id) => {
                      setTopic(id);
                      setPlaying(false);
                      setJourneyT(0);
                    }}
                    historyId={historyId}
                    onHistory={setHistoryId}
                    journeyId={journeyId}
                    onJourney={(id) => {
                      setJourneyId(id);
                      setPlaying(false);
                      setJourneyT(0);
                    }}
                    playing={playing}
                    onPlaying={setPlaying}
                    t={journeyT}
                    onLocate={setPhotoPin}
                  />
                )}
              </div>
              {view === "land" && !selectedId && (
                <div className="panel-nav">
                  <button type="button" onClick={() => (lessonIndex === 0 ? setView("title") : goLesson(lessonIndex - 1))}>Back</button>
                  <label className="scrubber">
                    <span className="sr-only">Lesson step</span>
                    <input type="range" min={0} max={lesson.length - 1} value={lessonIndex} onChange={(event) => goLesson(Number(event.target.value))} />
                    <span>{lessonIndex + 1} / {lesson.length}</span>
                  </label>
                  <button type="button" className="primary" disabled={lessonIndex >= lesson.length - 1} onClick={() => goLesson(lessonIndex + 1)}>Next</button>
                </div>
              )}
            </section>
          </div>
        </>
      )}
      {picker && <Picker best={progress.best} onClose={() => setPicker(false)} onStart={startQuiz} />}
      {about && <About onClose={() => setAbout(false)} />}
    </div>
  );
}

function buildModel({ view, step, quiz, selectedId, moreSites, topic, historyId, journey, journeyT, photoPin }) {
  const asking = view === "quiz" && quiz?.mode === "find" && quiz?.phase === "ask";
  const target = quizItem(quiz);
  const watersOn = paint(
    waters.filter((item) => ALWAYS.has(item.id) || (!asking && ((view === "land" && step.emphasis?.includes(item.id)) || target?.id === item.id))),
    asking ? [] : view === "land" ? step.emphasis : target ? [target.id] : [],
    asking ? [] : view === "land" ? step.labels : [],
  );

  let shapes = [];
  let pins = [];
  let tap = false;
  let focus = null;
  let focusKey = "";
  let journeyVisual = null;

  if (view === "land") {
    if (step.layers?.strips) shapes.push(...paint(strips, step.emphasis, step.labels));
    if (step.layers?.regions) shapes.push(...paint(regions, step.emphasis, step.labels));
    if (step.layers?.routes) shapes.push(...paint(routes, step.emphasis, step.labels));
    const wanted = new Set([...(step.labels || []), ...(step.emphasis || [])]);
    const pinItems = sites.filter((item) => (step.layers?.sites && (item.rank === 1 || moreSites)) || wanted.has(item.id));
    pins = pinItems.map((item) => ({
      item,
      state: item.id === selectedId ? "selected" : wanted.has(item.id) ? "target" : "idle",
      label: item.id === selectedId || (step.labels || []).includes(item.id),
    }));
    if (step.focus) {
      focus = step.focus;
      focusKey = step.id;
    }
  } else if (view === "quiz" && quiz && quiz.phase !== "summary") {
    const item = quiz.pool.find((entry) => entry.id === quiz.order[quiz.step]);
    const hide = quiz.mode === "find" && quiz.phase === "ask";
    tap = hide;
    if (item && !hide) {
      if (item.polygons || item.lines) {
        const shown = item.id === "wilderness" ? { ...item, labelOnly: false } : item;
        shapes = paint([shown], [item.id], [item.id]);
      }
      if (item.point) pins = [{ item, state: "target", label: true }];
    }
    if (quiz.unitId === "elevations") shapes = [];
  } else if (view === "deeper" && topic === "journeys") {
    journeyVisual = { line: journey.line, t: journeyT };
    focus = journey.focus;
    focusKey = journey.id;
    const ids = new Set(["beersheba", "jerusalem", "hebron", "gaza", "bethlehem", "azekah", "carmel", "jezreel-city", "jericho"]);
    pins = sites.filter((item) => ids.has(item.id)).map((item) => ({ item, state: "idle", label: true }));
  } else if (view === "deeper" && topic === "history") {
    if (historyId === "tribes") {
      shapes = tribes.map((item) => ({ item: labelAtCenter({ ...item, stroke: "rgba(244,240,230,0.7)" }), role: "normal", labeled: true }));
    } else if (historyId === "conquest") {
      shapes = [
        lineItem("central", conquest.central),
        lineItem("southern", conquest.southern),
        lineItem("northern", conquest.northern),
      ].map((item) => ({ item, role: "emphasis", labeled: true }));
      pins = sites.filter((item) => ["jericho", "shechem", "hazor", "hebron", "bethel"].includes(item.id)).map((item) => ({ item, label: true, state: "idle" }));
    } else if (historyId === "kingdom" || historyId === "prophets") {
      shapes = [
        { item: labelAtCenter({ ...kingdom.israel, id: "israel-kingdom", name: "Israel", stroke: "rgba(214,236,244,0.8)" }), role: "normal", labeled: true },
        { item: labelAtCenter({ ...kingdom.judah, id: "judah-kingdom", name: "Judah", stroke: "rgba(240,210,190,0.8)" }), role: "normal", labeled: true },
      ];
      const prophetPins = historyId === "prophets"
        ? prophets.map((item) => ({ item: { ...item, id: item.id, anchor: item.point, point: item.point, radiusKm: 20 }, label: true, state: "target" }))
        : sites.filter((item) => ["dan", "bethel", "samaria-city", "jerusalem"].includes(item.id)).map((item) => ({ item, label: true, state: "idle" }));
      pins = prophetPins;
    }
  } else if (view === "deeper" && topic === "photos" && photoPin) {
    pins = [{
      item: { id: "tour", name: photoPin.photoSite, anchor: [photoPin.lon, photoPin.lat], point: [photoPin.lon, photoPin.lat] },
      label: true,
      state: "target",
    }];
    focus = [photoPin.lon, photoPin.lat, 3];
    focusKey = photoPin.id;
  }

  if (selectedId && view === "land" && byId[selectedId] && byId[selectedId].unit !== "regions" && !pins.some((pin) => pin.item.id === selectedId)) {
    pins = [...pins, { item: byId[selectedId], state: "selected", label: true }];
  }

  return { shapes, waters: watersOn, pins, tap, focus, focusKey, journey: journeyVisual };
}

function labelAtCenter(item) {
  const ring = item.polygons?.[0];
  if (!ring || item.labelAt) return item;
  const lon = ring.reduce((sum, point) => sum + point[0], 0) / ring.length;
  const lat = ring.reduce((sum, point) => sum + point[1], 0) / ring.length;
  return { ...item, anchor: [lon, lat], labelAt: [lon, lat] };
}

function lineItem(id, spec) {
  return {
    id,
    name: spec.name + (spec.suggested ? " (suggested)" : ""),
    short: spec.name,
    lines: [spec.line],
    stroke: spec.stroke,
    halo: "rgba(10,10,10,0.65)",
    prominent: true,
    anchor: spec.line[Math.floor(spec.line.length / 2)],
    labelAt: spec.line[Math.floor(spec.line.length / 2)],
  };
}

function quizItem(quiz) {
  if (!quiz || quiz.phase === "summary") return null;
  return quiz.pool.find((entry) => entry.id === quiz.order[quiz.step]);
}

function poolFor(unitId) {
  if (unitId === "elevations") return elevationQuiz.map((item) => ({ ...item, name: item.answer }));
  if (unitId === "all") {
    const groups = {};
    for (const item of items.filter((entry) => entry.quiz && entry.unit !== "elevations")) {
      (groups[item.unit] ||= []).push(item);
    }
    return Object.values(groups).flatMap((group) => shuffle(group).slice(0, 2));
  }
  return items.filter((item) => item.quiz && item.unit === unitId);
}

function nameChoices(item, pool) {
  if (!item) return [];
  if (item.choices) return shuffle(item.choices.map((text) => ({ id: text, name: text })));
  return choicesFor(item, pool);
}

function award(best, prev) {
  const next = new Set(prev);
  for (const unit of quizUnits) {
    if (unitMastery(best, unit.id) >= 0.8) next.add(unit.id);
  }
  if (quizUnits.every((unit) => next.has(unit.id))) next.add("land");
  return [...next];
}

function Title({ onBegin, onQuiz }) {
  const base = import.meta.env.BASE_URL;
  return (
    <div className="title">
      <img
        src={`${base}photos/images/01-sea-of-galilee-east-side-sea-of-galilee-and-mount-hermon-panorama-tb022107888.jpg`}
        alt="The Sea of Galilee, with Mount Hermon on the horizon."
      />
      <div className="title-scrim">
        <p className="kicker rise d1">{course.course} · {course.school}</p>
        <h1 className="rise d1">{course.title}</h1>
        <p className="subtitle rise d2">{course.subtitle}</p>
        <p className="part rise d3">{course.part}. A short core you will be quizzed on, and optional paths when you want more of the land.</p>
        <div className="title-actions rise d3">
          <button type="button" className="primary" onClick={onBegin}>Begin</button>
          <button type="button" onClick={onQuiz}>Quiz the core</button>
        </div>
      </div>
    </div>
  );
}

function LessonPanel({ step, index, moreSites, onMore, onOpen }) {
  return (
    <>
      <p className="kicker">{step.kicker} · {index + 1} of {lesson.length}</p>
      <h2>{step.title}</h2>
      {rich(step.body)}
      {(step.labels || []).includes("wilderness") && (
        <div className="row">
          <button type="button" onClick={() => onOpen("wilderness")}>Wilderness of Judah</button>
        </div>
      )}
      {step.layers?.sites && (
        <div className="row">
          <button type="button" aria-pressed={moreSites} onClick={() => onMore(!moreSites)}>
            {moreSites ? "Fewer sites" : "More sites"}
          </button>
        </div>
      )}
      {step.quizPrompt && <p className="hint">Open Quiz when the five strips, the regions, the roads, the waters, and the cities will stay put.</p>}
      <p className="hint">Tap a gold dot to open its photograph. The picture loads then, not before.</p>
    </>
  );
}

function SiteCard({ item, onBack }) {
  const photo = item.photo ? cores[item.photo] : null;
  const base = import.meta.env.BASE_URL;
  return (
    <>
      <p className="kicker">{item.quiz ? "Core" : "On the map"}</p>
      <h2>{item.name}</h2>
      {item.biblical && <p className="biblical">{item.biblical}</p>}
      {rich(item.blurb)}
      {photo ? (
        <figure className="photo-frame">
          <img src={`${base}${photo.web}`} alt={photo.photoSite} />
          <figcaption className="caption">{photo.description}</figcaption>
        </figure>
      ) : (
        <p className="hint">No core photograph for this pin. The note is the lesson.</p>
      )}
      <button type="button" onClick={onBack}>Back to the lesson</button>
    </>
  );
}

function CutawayCopy() {
  return (
    <>
      <p className="kicker">Required · the drop</p>
      <h2>Two cuts through the land</h2>
      <p>Drag along the profile. The dot on the small map is the same place. The gold line is sea level. Height stretches the vertical scale so the drop is something you can see. The colored bands under the surface are a drawing, not a geologic survey.</p>
      <h3>West to east, through Jerusalem</h3>
      <p>Mediterranean, coastal plain, Shephelah, up to Jerusalem at about 2,500 feet, then the Wilderness of Judah falling to the Dead Sea at about 1,400 feet below sea level, and up into Moab.</p>
      <h3>North to south, along the rift</h3>
      <p>Mount Hermon, about 9,200 feet. Dan. The Hula basin. The Sea of Galilee, about 700 feet below sea level. The Jordan winding down. The Dead Sea. The Arabah, and Eilat at the gulf.</p>
    </>
  );
}

function TerrainCopy() {
  return (
    <>
      <p className="kicker">Required · the shape</p>
      <h2>The land in your hand</h2>
      <p>Drag to turn it. Scroll or pinch is a zoom on a trackpad. The height slider is the same idea as the cutaway: the real hills are gentle at this scale until you stretch them.</p>
      <p>Hermon should stand up in the north. The rift should fall away through Galilee to the Dead Sea. Jerusalem is a ridge west of that trench. If this browser has no WebGL, you still have the relief map.</p>
    </>
  );
}

function QuizPanel({ quiz, best, onAnswer, onNext, onAgain }) {
  const item = quiz.pool.find((entry) => entry.id === quiz.order[quiz.step]);
  const bestScore = best[`${quiz.unitId}:${quiz.mode}`];
  if (quiz.phase === "summary") {
    const correct = quiz.results.filter((result) => result.correct).length;
    const missed = quiz.results.filter((result) => !result.correct).map((result) => quiz.pool.find((entry) => entry.id === result.id));
    return (
      <>
        <p className="kicker">Quiz</p>
        <h2>{correct} of {quiz.results.length}</h2>
        <Pilgrim fill={correct / quiz.results.length} gain={correct === quiz.results.length} label="This round" />
        {bestScore && <p className="score-line">Best on this device: {bestScore.correct}/{bestScore.total}</p>}
        {missed.length > 0 && (
          <ul className="missed">
            {missed.map((entry) => <li key={entry.id}>{entry.prompt || entry.name}</li>)}
          </ul>
        )}
        <div className="row">
          <button type="button" className="primary" onClick={onAgain}>Try again</button>
        </div>
        <BadgeRow best={best} />
      </>
    );
  }
  const correct = quiz.results.filter((result) => result.correct).length;
  const last = quiz.results[quiz.results.length - 1];
  return (
    <>
      <p className="kicker">{unitTitle(quiz.unitId)} · {quiz.step + 1} of {quiz.order.length}</p>
      <div className="pilgrim-row">
        <Pilgrim fill={correct / quiz.order.length} gain={Boolean(last?.correct) && quiz.phase === "feedback"} label="This quiz" />
        <div className="pilgrim-copy">
          <p className="hint">The water skin fills when the answer is right. It stays on this device.</p>
        </div>
      </div>
      <h2>{quiz.mode === "find" ? "Tap the map." : "Name it."}</h2>
      <p className="prompt">{item.prompt || item.name}</p>
      {quiz.mode === "name" && (
        <div className="choices">
          {quiz.choices.map((choice, index) => {
            const picked = quiz.phase === "feedback" && last?.choiceId === choice.id;
            const isRight = quiz.unitId === "elevations" ? choice.id === item.answer : choice.id === item.id;
            const cls = quiz.phase === "feedback" && isRight ? "is-correct" : picked && !isRight ? "is-wrong" : "";
            return (
              <button key={choice.id} type="button" className={`choice ${cls}`} disabled={quiz.phase !== "ask"} onClick={() => onAnswer(choice.id)}>
                <span className="choice-key">{index + 1}</span>
                {choice.name}
              </button>
            );
          })}
        </div>
      )}
      {quiz.phase === "feedback" && (
        <div className={last.correct ? "feedback ok" : "feedback no"}>
          <p>{last.correct ? "Yes." : `That was ${item.prompt ? item.answer : item.name}.`}</p>
          {item.blurb && <p>{item.blurb}</p>}
          <button type="button" className="primary" onClick={onNext}>Next</button>
        </div>
      )}
    </>
  );
}

function BadgeRow({ best }) {
  const owned = new Set(award(best, []));
  return (
    <div className="badges">
      {badges.map((badge) => (
        <span key={badge.id} className={owned.has(badge.id) ? "badge" : "badge is-locked"} title={badge.hint}>
          {badge.name}
        </span>
      ))}
    </div>
  );
}

function unitTitle(id) {
  if (id === "all") return "The whole land";
  return quizUnits.find((unit) => unit.id === id)?.title || id;
}

function Picker({ best, onClose, onStart }) {
  const [unit, setUnit] = useState("strips");
  const [mode, setMode] = useState("find");
  const chosen = quizUnits.find((item) => item.id === unit);
  const modes = unit === "all" ? ["find"] : chosen.modes;
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-labelledby="quiz-title" onClick={(event) => event.stopPropagation()}>
        <p className="kicker">Core only</p>
        <h2 id="quiz-title">Quiz</h2>
        <p>Optional sections are not in here. A score of 80% on a unit earns its badge. Progress stays on this device.</p>
        <div className="topic-list">
          {quizUnits.map((item) => (
            <button key={item.id} type="button" aria-pressed={unit === item.id} onClick={() => { setUnit(item.id); setMode(item.modes[0]); }}>
              <span>{item.title}</span>
              <span>{item.blurb} {best[`${item.id}:find`] || best[`${item.id}:name`] ? `Best ${bestScore(best, item.id)}.` : ""}</span>
            </button>
          ))}
          <button type="button" aria-pressed={unit === "all"} onClick={() => { setUnit("all"); setMode("find"); }}>
            <span>The whole land</span>
            <span>A short mix, two from each part of the map.</span>
          </button>
        </div>
        <div className="row">
          {modes.map((item) => (
            <button key={item} type="button" aria-pressed={mode === item} onClick={() => setMode(item)}>
              {item === "find" ? "Find it" : "Name it"}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="primary" onClick={() => onStart(unit, mode)}>Start</button>
          <button type="button" onClick={onClose}>Close</button>
        </div>
        <BadgeRow best={best} />
      </div>
    </div>
  );
}

function bestScore(best, unitId) {
  const scores = ["find", "name"].map((mode) => best[`${unitId}:${mode}`]).filter(Boolean);
  if (!scores.length) return "";
  const top = scores.sort((a, b) => b.correct / b.total - a.correct / a.total)[0];
  return `${top.correct}/${top.total}`;
}

function About({ onClose }) {
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-labelledby="about-title" onClick={(event) => event.stopPropagation()}>
        <p className="kicker">{course.school}</p>
        <h2 id="about-title">About this map</h2>
        <p>{credits.photos}</p>
        <p>{credits.terrain}</p>
        <p>{credits.distances}</p>
        <p>{credits.notQuizzed}</p>
        <p>Nothing is collected. Badges and best scores stay in this browser.</p>
        <p className="hint">Wording lives in src/data/content.js.</p>
        <button type="button" className="primary" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
