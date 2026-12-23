import { animate } from "./vendor/anime.esm.min.js";
import { sky as nebula } from "./nebula.js";
import { formatCoordinates, setupSky } from "./sky.js";

nebula.mount(document.body);

const select = (selector) => document.querySelector(selector);
const loadData = async (name) => {
  const response = await fetch("data/" + name + ".json");
  if (!response.ok) throw new Error("Unable to load " + name);
  return response.json();
};
const normalize = (value) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ");
const knownNotes = {
  Ori: "Find Orion by the three bright stars of its belt. The sword hanging below contains the Orion Nebula, a nearby stellar nursery.",
  Cas: "Five bright stars make a W or an M, depending on the season and time of night. Look across Polaris from the Big Dipper.",
  Lyr: "Vega is Lyra’s brightest star. A small parallelogram of fainter stars forms the body of the lyre.",
  Cyg: "Deneb marks the tail of the Swan. Follow the long axis of the Northern Cross down to Albireo, a double star whose stars look golden and blue.",
  Ser: "Serpens is the only modern constellation divided into two separate regions, Serpens Caput and Serpens Cauda. Ophiuchus lies between them.",
};
// Worlds in the opening view: left, top and width in percent, tilt, parallax.
const worlds = {
  saturn: [36, 13, 66, "-14deg", 26, "17s"],
  moon: [31, 15, 11, "8deg", 11, "13s"],
  mars: [87, 66, 6.5, "0deg", 15, "11s"],
  earth: [56, 80, 4, "-18deg", 6, "14s"],
};
const panoramic = new Set(["carina", "saturn", "lagoon", "butterfly", "veil", "rosette"]);
let catalog = [];
try {
  const [photos, constellations] = await Promise.all([
    loadData("photographs"),
    loadData("constellations"),
  ]);
  catalog = [
    ...photos,
    ...constellations.map((object) => ({
      ...object,
      group: "stars",
      kind: "Constellation",
      note:
        knownNotes[object.code] ||
        `${object.name} is one of the 88 constellations recognized by the International Astronomical Union.`,
    })),
  ];
} catch (error) {
  select("#collection-count").textContent =
    "The atlas couldn’t load. Refresh to try again.";
  console.error(error);
}

function randomSource(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function constellationChart(object, fullSize) {
  const canvas = document.createElement("canvas");
  const size = fullSize ? 680 : 360;
  canvas.width = canvas.height = size;
  canvas.setAttribute("aria-hidden", "true");
  const ink = canvas.getContext("2d");
  const hue = (object.center[0] * 0.5 + 215) % 360;
  const color = "#dcdcff";
  const paper = ink.createRadialGradient(size * 0.3, size * 0.2, 0, size / 2, size / 2, size * 0.8);
  paper.addColorStop(0, `hsl(${hue} 48% 27%)`);
  paper.addColorStop(1, `hsl(${hue + 34} 55% 8%)`);
  ink.fillStyle = paper;
  ink.fillRect(0, 0, size, size);
  ink.strokeStyle = color;
  ink.fillStyle = color;
  ink.globalAlpha = 0.19;
  for (const radius of [0.24, 0.35, 0.44]) {
    ink.beginPath();
    ink.arc(size / 2, size / 2, size * radius, 0, Math.PI * 2);
    ink.stroke();
  }
  const random = randomSource(object.code.charCodeAt(1));
  for (let index = 0; index < size; index++) {
    ink.globalAlpha = 0.08 + random() * 0.35;
    const diameter = 0.4 + (random() ** 3 * size) / 240;
    ink.fillRect(random() * size, random() * size, diameter, diameter);
  }
  // Project the sky onto a plane tangent to the chart center, including the polar charts.
  const radians = Math.PI / 180;
  const centerDec = object.center[1] * radians;
  const project = ([ra, dec]) => {
    const angle = (ra - object.center[0]) * radians;
    const declination = dec * radians;
    return [
      -Math.cos(declination) * Math.sin(angle),
      -Math.sin(declination) * Math.cos(centerDec) +
        Math.cos(declination) * Math.cos(angle) * Math.sin(centerDec),
    ];
  };
  const boundaries = object.bounds.map((path) => path.map(project));
  const lines = object.lines.map((path) => path.map(project));
  const coordinates = boundaries.flat();
  const xs = coordinates.map(([x]) => x);
  const ys = coordinates.map(([, y]) => y);
  const left = Math.min(...xs),
    right = Math.max(...xs);
  const top = Math.min(...ys),
    bottom = Math.max(...ys);
  const scale = (size * 0.68) / Math.max(right - left, bottom - top);
  const format = ([x, y]) => [
    (x - (right + left) / 2) * scale + size / 2,
    (y - (top + bottom) / 2) * scale + size / 2,
  ];
  function stroke(paths, opacity, dashed) {
    ink.globalAlpha = opacity;
    ink.lineWidth = Math.max(1, size / 360);
    ink.setLineDash(dashed ? [3, 4] : []);
    ink.beginPath();
    for (const path of paths) {
      ink.moveTo(...format(path[0]));
      for (const point of path.slice(1)) ink.lineTo(...format(point));
    }
    ink.stroke();
  }
  stroke(boundaries, 0.5, true);
  stroke(lines, 0.9, false);
  ink.globalAlpha = 1;
  for (const point of lines.flat()) {
    ink.beginPath();
    ink.arc(...format(point), size / 145, 0, Math.PI * 2);
    ink.fill();
  }
  return canvas;
}

function plateVisual(object, fullSize = false, featured = false) {
  if (!object.image) return constellationChart(object, fullSize);
  const photo = new Image();
  photo.loading = featured || fullSize ? "eager" : "lazy";
  photo.decoding = "async";
  photo.src = "media/" + object.image + ".jpg";
  photo.alt = fullSize ? object.caption : "";
  return photo;
}

const archive = select("#archive");
const sky = select("#sky");
const filters = select("#filters");
const details = select("#details");
const film = select("#film");
const video = film.querySelector("video");
const search = select(".search");
const query = select("#query");
const status = select("#search-status");
const privateControls = select("#private-controls");
const locate = select("#locate-object");
const map = setupSky(
  sky,
  catalog.filter((object) => object.code),
  openNotes,
);

let archiveScroll = 0;
function showSky(show) {
  const wasOpen = document.body.dataset.view === "sky";
  if (show && !wasOpen) archiveScroll = window.scrollY;
  document.body.dataset.view = show ? "sky" : "archive";
  archive.hidden = show;
  sky.hidden = !show;
  nebula.pause(show);
  select(".intro").hidden = show;
  select(".atlas-footer").hidden = show;
  select("#archive-tab").setAttribute("aria-pressed", String(!show));
  select("#sky-tab").setAttribute("aria-pressed", String(show));
  if (show) {
    window.scrollTo(0, 0);
    map.open();
  } else if (wasOpen) {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    window.scrollTo(0, archiveScroll);
  }
}
select("#archive-tab").addEventListener("click", () => showSky(false));
select("#sky-tab").addEventListener("click", () => showSky(true));

function openNotes(object) {
  select("#object-title").textContent = object.name;
  select("#object-kind").textContent = object.code
    ? [
        object.code,
        normalize(object.name) !== normalize(object.meaning) && object.meaning,
      ]
        .filter(Boolean)
        .join(" · ")
    : object.kind;
  select("#object-copy").textContent = object.note;
  const photoCaption = select("#object-caption");
  photoCaption.hidden = !object.image;
  photoCaption.textContent = object.caption || "";
  const coordinates = select("#object-coordinates");
  coordinates.hidden = !object.code;
  if (object.code)
    coordinates.textContent = formatCoordinates(...object.center);
  const source = select("#object-source");
  source.href = object.source
    ? "https://images.nasa.gov/details/" + encodeURIComponent(object.source)
    : "https://iauarchive.eso.org/public/themes/constellations/";
  source.textContent = object.source
    ? "Image and credits at NASA"
    : "Constellation reference at the IAU";
  locate.hidden = !object.code;
  locate.onclick = () => {
    details.close();
    showSky(true);
    map.locate(object);
    sky.scrollIntoView({ block: "nearest" });
    select("#sky-jump").focus({ preventScroll: true });
  };
  select("#field-visual").replaceChildren(plateVisual(object, true));
  film.hidden = object.image !== "moon";
  film.open = false;
  details.showModal();
}
film.addEventListener("toggle", () => {
  if (film.open && !video.src)
    video.src =
      "https://svs.gsfc.nasa.gov/vis/a000000/a004600/a004619/moontour_narrated_1080p30.webm";
  if (!film.open) video.pause();
});
details.addEventListener("close", () => video.pause());
select("#close-details").addEventListener("click", () => details.close());

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
// Lifts a photographed world off its black background, keeping its dark limb.
function cutout(photo, shownWidth) {
  const canvas = document.createElement("canvas");
  const shrink = Math.min(1, 1500 / photo.naturalWidth);
  const width = (canvas.width = Math.round(photo.naturalWidth * shrink));
  const height = (canvas.height = Math.round(photo.naturalHeight * shrink));
  const ink = canvas.getContext("2d", { willReadFrequently: true });
  ink.drawImage(photo, 0, 0, width, height);
  const image = ink.getImageData(0, 0, width, height);
  const { data } = image;
  const seen = new Uint8Array(width * height);
  const queue = [];
  const visit = (at) => {
    if (seen[at]) return;
    seen[at] = 1;
    const light = Math.max(data[at * 4], data[at * 4 + 1], data[at * 4 + 2]);
    if (light > 40) return;
    data[at * 4 + 3] = Math.max(0, (light - 14) * 9);
    if (light < 26) queue.push(at);
  };
  for (let x = 0; x < width; x++) visit(x), visit((height - 1) * width + x);
  for (let y = 0; y < height; y++) visit(y * width), visit(y * width + width - 1);
  while (queue.length) {
    const at = queue.pop();
    const x = at % width;
    if (x) visit(at - 1);
    if (x < width - 1) visit(at + 1);
    if (at >= width) visit(at - width);
    if (at < width * (height - 1)) visit(at + width);
  }
  // Keep only what connects to the middle, so background stars drop out too.
  const middle = (height >> 1) * width + (width >> 1);
  const kept = new Uint8Array(width * height);
  kept[middle] = 1;
  queue.push(middle);
  while (queue.length) {
    const at = queue.pop();
    for (const next of [at - 1, at + 1, at - width, at + width])
      if (data[next * 4 + 3] && !kept[next]) {
        kept[next] = 1;
        queue.push(next);
      }
  }
  for (let at = 0; at < kept.length; at++) if (!kept[at]) data[at * 4 + 3] = 0;
  ink.putImageData(image, 0, 0);
  // Shrink in halves to the size on screen, which keeps the limb smooth.
  let result = canvas;
  const target = Math.min(width, Math.round(shownWidth * 2));
  while (result.width > target) {
    const smaller = document.createElement("canvas");
    smaller.width = Math.max(target, result.width >> 1);
    smaller.height = Math.round((smaller.width / width) * height);
    const pen = smaller.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(result, 0, 0, smaller.width, smaller.height);
    result = smaller;
  }
  return result;
}
const opening = select(".intro");
for (const [image, [left, top, width, tilt, depth, pace]] of Object.entries(worlds)) {
  const object = catalog.find((entry) => entry.image === image);
  if (!object) continue;
  const photo = new Image();
  photo.src = "media/" + image + ".jpg";
  photo.decode().then(() => {
    const world = document.createElement("button");
    world.type = "button";
    world.className = "world";
    world.dataset.object = image;
    world.style.cssText = `--left:${left}%;--top:${top}%;--width:${width}%;--tilt:${tilt};--depth:${depth};--pace:${pace}`;
    const label = document.createElement("span");
    label.textContent = object.name;
    world.append(cutout(photo, Math.max(120, (innerWidth * width) / 100)), label);
    world.addEventListener("click", () => openNotes(object));
    select("#worlds").append(world);
    if (!reducedMotion.matches)
      animate(world, { opacity: [0, 1], duration: 1400, ease: "outCubic" });
  }, console.error);
}
opening.addEventListener("pointermove", (event) => {
  if (reducedMotion.matches || event.pointerType !== "mouse") return;
  opening.style.setProperty("--px", (0.5 - event.clientX / innerWidth).toFixed(3));
  opening.style.setProperty("--py", (0.5 - event.clientY / innerHeight).toFixed(3));
});

const collection = select("#collection-grid");
const sort = select("#collection-sort");
const more = select("#more-objects");
const pageSize = 16;
let currentFilter = "all";
let collectionEntries = [];
let displayed = 0;
function showMore() {
  const page = collectionEntries.slice(displayed, displayed + pageSize);
  for (const object of page) {
    const tile = document.createElement("button");
    tile.className = "collection-tile";
    tile.classList.toggle("is-wide", panoramic.has(object.image));
    const label = document.createElement("span");
    label.textContent = object.name;
    const kind = document.createElement("small");
    kind.textContent = object.kind;
    tile.append(plateVisual(object), label, kind);
    tile.addEventListener("click", () => openNotes(object));
    collection.append(tile);
  }
  displayed += page.length;
  more.hidden = displayed >= collectionEntries.length;
  if (catalog.length)
    select("#collection-count").textContent =
      `Showing ${displayed} of ${collectionEntries.length}`;
}
function resetCollection() {
  collectionEntries = catalog.filter(
    (object) => currentFilter === "all" || object.group === currentFilter,
  );
  if (sort.value === "name")
    collectionEntries.sort((a, b) => a.name.localeCompare(b.name));
  displayed = 0;
  collection.replaceChildren();
  showMore();
}
filters.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  currentFilter = button.dataset.filter;
  for (const control of filters.querySelectorAll("button"))
    control.setAttribute("aria-pressed", String(control === button));
  select("#collection-title").textContent =
    currentFilter === "all" ? "The collection" : button.textContent.trim();
  resetCollection();
});
sort.addEventListener("change", resetCollection);
more.addEventListener("click", () => {
  const previous = displayed;
  showMore();
  collection.children[previous]?.focus();
});
resetCollection();

const accessUrl = "/api/atlas/access";
function access(options) {
  return fetch(accessUrl, { cache: "no-store", ...options })
    .then((response) => response.status === 204)
    .catch(() => false);
}
// Opens a room as host (no seat) or takes the seat a guest key unlocked.
async function launchRoom(seat) {
  try {
    const { openRoom } = await import("./room.js");
    nebula.pause(false);
    const outcome = await openRoom(seat);
    nebula.pause(document.body.dataset.view === "sky");
    if (outcome === "locked") {
      renderAccess(false);
      status.textContent = "Host access expired. Enter your code again.";
    } else access().then(renderAccess);
  } catch (error) {
    console.error(error);
    status.textContent = "Unable to open the room. Try again.";
  }
}
function savedSeat() {
  try {
    return JSON.parse(sessionStorage.getItem("astra-seat"));
  } catch {
    return null;
  }
}

function renderAccess(authorized) {
  const saved = savedSeat();
  privateControls.replaceChildren();
  privateControls.hidden = !authorized && !saved;
  const add = (label, action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", action);
    privateControls.append(button);
    return button;
  };
  if (saved)
    add("Return to room " + saved.code, () => launchRoom(saved)).className =
      "launch";
  if (!authorized) return;
  if (!saved) add("Host a room", () => launchRoom()).className = "launch";
  add("Lock controls", async () => {
    if (await access({ method: "DELETE" })) {
      renderAccess(false);
      query.focus();
    }
  });
}
let accessRevision = 0;
access().then((authorized) => {
  if (!accessRevision) renderAccess(authorized);
});
query.addEventListener("input", () => {
  status.textContent = "";
});
search.addEventListener("submit", async (event) => {
  event.preventDefault();
  const value = query.value.trim();
  if (!value) return;
  status.textContent = "";
  const revision = ++accessRevision;
  const needle = normalize(value);
  const object =
    catalog.find(
      (entry) =>
        normalize(entry.name) === needle ||
        entry.code?.toLowerCase() === needle,
    ) ||
    catalog.find(
      (entry) =>
        normalize(entry.name).includes(needle) ||
        normalize(entry.meaning || "").includes(needle),
    );
  if (object) {
    openNotes(object);
    return;
  }
  if (/^[a-z]{4}$/i.test(value)) {
    try {
      const response = await fetch("/api/atlas/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: value }),
      });
      const seat = response.ok ? await response.json() : null;
      if (revision !== accessRevision || query.value.trim() !== value) return;
      if (seat) {
        query.value = "";
        await launchRoom(seat);
        return;
      }
      if (response.status === 429) {
        status.textContent = "Too many searches. Try again in 15 minutes.";
        return;
      }
      if (response.status !== 404) throw new Error("Lookup unavailable");
    } catch {
      if (revision === accessRevision && query.value.trim() === value)
        status.textContent = "Search is unavailable. Please retry.";
      return;
    }
  }
  const authorize =
    value.length >= 12 &&
    (await access({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: value }),
    }));
  if (revision !== accessRevision || query.value.trim() !== value) return;
  if (authorize) {
    query.value = "";
    renderAccess(true);
    privateControls.querySelector("button").focus();
  } else {
    status.textContent = "No matching object. Try Moon or Orion.";
  }
});
