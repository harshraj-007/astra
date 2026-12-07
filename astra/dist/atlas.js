import { animate, stagger } from "./vendor/anime.esm.min.js";
import { formatCoordinates, setupSky } from "./sky.js";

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
const featuredCharts = {
  Cas: { placement: [10, 57, 23, 1.03, 8, 15], paper: "#dcd0aa" },
  Lyr: { placement: [77, 2, 19, 0.85, -8, 7], paper: "#233637" },
  Cyg: { placement: [44, 18, 25, 0.84, -4, 7], paper: "#513929" },
  Ori: { placement: [2, 3, 17, 0.9, 6, 3], paper: "#26302c" },
};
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
      ...featuredCharts[object.code],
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
  const paper =
    object.paper ||
    ["#293a3a", "#323735", "#3d3027"][object.code.charCodeAt(0) % 3];
  const color = paper === "#dcd0aa" ? "#342d1e" : "#e6d6ae";
  ink.fillStyle = paper;
  ink.fillRect(0, 0, size, size);
  ink.strokeStyle = color;
  ink.fillStyle = color;
  ink.globalAlpha = 0.19;
  ink.strokeRect(size * 0.045, size * 0.045, size * 0.91, size * 0.91);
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

const plates = select("#plates");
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
const roomKey = /^ASTRA-[0-9A-F]{12}$/i;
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
const featured = catalog.filter((object) => object.placement);
for (const object of featured) {
  const [left, top, width, ratio, tilt, layer] = object.placement;
  const plate = document.createElement("button");
  plate.className = "plate";
  plate.dataset.object = object.image || object.code;
  plate.style.cssText = `--left:${left}%;--top:${top}%;--width:${width}%;--ratio:${ratio};--tilt:${tilt}deg;--layer:${layer}`;
  const caption = document.createElement("span");
  caption.className = "plate-caption";
  caption.textContent = object.name;
  plate.append(plateVisual(object, false, true), caption);
  plate.addEventListener("click", () => openNotes(object));
  plates.append(plate);
}

if (!reducedMotion.matches && plates.children.length) {
  animate(plates.children, {
    opacity: [0, 1],
    duration: 560,
    delay: stagger(26),
    ease: "outCubic",
    onComplete() {
      for (const plate of plates.children) {
        plate.style.removeProperty("opacity");
      }
    },
  });
}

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
let roomScript;
function launchRoom(code, peerId) {
  roomScript ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "room.js";
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject();
    };
    document.head.append(script);
  });
  return roomScript
    .then(() => window.openRoom(code, peerId))
    .then((opened) => {
      if (opened === false) renderAccess(false);
    })
    .catch(() => {
      roomScript = null;
      status.textContent = "Unable to open the room. Try again.";
    });
}

function renderAccess(authorized) {
  privateControls.replaceChildren();
  privateControls.hidden = !authorized;
  if (!authorized) return;
  const host = document.createElement("button");
  host.type = "button";
  host.textContent = "Host a room";
  host.addEventListener("click", () => launchRoom());
  const lock = document.createElement("button");
  lock.type = "button";
  lock.textContent = "Lock controls";
  lock.addEventListener("click", async () => {
    if (await access({ method: "DELETE" })) {
      renderAccess(false);
      query.focus();
    }
  });
  privateControls.append(host, lock);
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
  if (roomKey.test(value)) {
    query.value = "";
    await launchRoom(value);
    return;
  }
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
      const peerId = response.ok ? (await response.json()).peerId : null;
      if (revision !== accessRevision || query.value.trim() !== value) return;
      if (peerId) {
        query.value = "";
        await launchRoom(value, peerId);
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
