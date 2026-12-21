import { items, lesson, journeys, quizUnits, elevationQuiz, sites } from "../src/data/content.js";
import { photos } from "../src/data/photos.js";
import { pointInRing } from "../src/geo.js";
import { clipRing, eastLimit, westLimit } from "../src/regionShape.js";

const ids = new Set();
const errors = [];
for (const item of items) {
  if (ids.has(item.id)) errors.push(`duplicate id ${item.id}`);
  ids.add(item.id);
  if (item.quiz && !item.polygons && !item.lines && !item.point && !item.choices) {
    errors.push(`quiz item ${item.id} has no geometry`);
  }
  if (item.photo && !photos.some((photo) => photo.site === item.photo && photo.core)) {
    errors.push(`missing core photo for ${item.id} → ${item.photo}`);
  }
}
for (const step of lesson) {
  for (const id of [...(step.emphasis || []), ...(step.labels || [])]) {
    if (!ids.has(id) && !sites.some((site) => site.id === id)) errors.push(`lesson ${step.id} missing ${id}`);
  }
}
for (const journey of journeys) {
  if (!journey.line || journey.line.length < 2) errors.push(`journey ${journey.id} has no line`);
}
if (elevationQuiz.length < 5) errors.push("elevation quiz is short");
if (quizUnits.length < 6) errors.push("quiz units missing");
const cores = photos.filter((photo) => photo.core);
if (cores.length < 50) errors.push(`only ${cores.length} core photos`);

function expectInside(placeId, regionId) {
  const place = items.find((item) => item.id === placeId);
  const region = items.find((item) => item.id === regionId);
  if (!pointInRing(place.point[0], place.point[1], clipRing(region.polygons[0]))) {
    errors.push(`${placeId} is outside ${regionId}`);
  }
}
expectInside("jerusalem", "judah");
expectInside("bethlehem", "judah");
expectInside("hebron", "judah");
expectInside("beersheba", "negev");
expectInside("megiddo", "jezreel");
expectInside("nazareth", "lower-galilee");
expectInside("shechem", "samaria");
expectInside("dan", "upper-galilee");
const wilderness = items.find((item) => item.id === "wilderness");
const jerusalem = items.find((item) => item.id === "jerusalem");
if (pointInRing(jerusalem.point[0], jerusalem.point[1], clipRing(wilderness.polygons[0]))) {
  errors.push("Jerusalem should sit on the ridge, not in the wilderness polygon");
}
for (const region of items.filter((item) => item.unit === "regions" && item.polygons && !item.labelOnly)) {
  for (const [lon, lat] of clipRing(region.polygons[0])) {
    if (lon < westLimit(lat) - 0.002) errors.push(`${region.id} crosses the Mediterranean at ${lat}`);
    if (lon > eastLimit(lat) + 0.002) errors.push(`${region.id} crosses the rift at ${lat}`);
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`ok items ${items.length} photos ${photos.length} core ${cores.length} lessons ${lesson.length}`);
