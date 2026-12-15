import { course } from "./data/content.js";

const empty = () => ({ lessonId: null, best: {}, badges: [] });

export function loadProgress() {
  try {
    const raw = localStorage.getItem(course.storageKey);
    if (!raw) return empty();
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return empty();
    return {
      lessonId: typeof data.lessonId === "string" ? data.lessonId : null,
      best: data.best && typeof data.best === "object" ? data.best : {},
      badges: Array.isArray(data.badges) ? data.badges.filter((id) => typeof id === "string") : [],
    };
  } catch {
    return empty();
  }
}

export function saveProgress(progress) {
  localStorage.setItem(course.storageKey, JSON.stringify(progress));
}

export function recordBest(best, key, correct, total) {
  if (!total) return best;
  const prev = best[key];
  const next = { correct, total, at: new Date().toISOString() };
  if (!prev || correct / total > prev.correct / prev.total) return { ...best, [key]: next };
  if (correct / total === prev.correct / prev.total && correct > prev.correct) return { ...best, [key]: next };
  return best;
}

export function unitMastery(best, unitId) {
  const scores = Object.entries(best)
    .filter(([key]) => key.startsWith(`${unitId}:`))
    .map(([, score]) => score.correct / score.total);
  if (!scores.length) return 0;
  return Math.max(...scores);
}
