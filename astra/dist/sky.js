import { animate } from "./vendor/anime.esm.min.js";
import { createPanorama } from "./panorama.js";

const radians = Math.PI / 180;
const initialCenter = [264, -27];

export function formatCoordinates(ra, dec) {
  const minutes = Math.round((((ra % 360) + 360) % 360) * 4);
  const hours = Math.floor(minutes / 60) % 24;
  return `RA ${hours}h ${String(minutes % 60).padStart(2, "0")}m · Dec ${dec >= 0 ? "+" : "−"}${Math.abs(dec).toFixed(1)}°`;
}

export function setupSky(section, objects, onSelect) {
  const find = (selector) => section.querySelector(selector);
  const canvas = find("#sky-canvas");
  const panoramaCanvas = find("#sky-panorama");
  const ink = canvas.getContext("2d");
  const markerRail = find("#sky-markers");
  const navigator = find("#sky-jump");
  const position = find("#sky-position");
  const boundaries = find("#sky-boundaries");
  const figures = find("#sky-figures");
  const fullscreen = find("#sky-fullscreen");
  const zoomIn = find("#sky-in");
  const zoomOut = find("#sky-out");
  let center = [...initialCenter];
  let zoom = 1;
  let gesture;
  let selected;
  let stars = [];
  let starLoad;
  let frame = null;
  let panorama;
  let panoramaStarted = false;
  let travel;

  const markers = objects.map((object) => {
    navigator.add(new Option(object.name, object.code));
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "sky-marker";
    marker.textContent = object.name;
    marker.hidden = true;
    marker.addEventListener("click", () => onSelect(object));
    markerRail.append(marker);
    return { marker, object };
  });

  function requestDraw() {
    if (section.hidden || frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (!section.hidden) draw();
    });
  }

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    ink.clearRect(0, 0, width, height);
    const tilt = center[1] * radians;
    const focal = Math.min(width * 0.92, height * 0.94) * zoom;
    const textured = panorama?.draw(
      pixelWidth,
      pixelHeight,
      focal * ratio,
      center[0] * radians,
      tilt,
    );
    panoramaCanvas.classList.toggle("is-ready", !!textured);

    function project(ra, dec) {
      const difference = (ra - center[0]) * radians;
      const latitude = dec * radians;
      const z = Math.cos(difference) * Math.cos(latitude);
      const depth = z * Math.cos(tilt) + Math.sin(latitude) * Math.sin(tilt);
      if (depth <= 0.18) return null;
      return [
        width / 2 - (Math.sin(difference) * Math.cos(latitude) * focal) / depth,
        height / 2 -
          ((Math.sin(latitude) * Math.cos(tilt) - z * Math.sin(tilt)) * focal) /
            depth,
      ];
    }

    function addPaths(paths) {
      for (const path of paths) {
        let connected = false;
        for (const coordinate of path) {
          const point = project(...coordinate);
          if (point) {
            if (connected) ink.lineTo(...point);
            else ink.moveTo(...point);
          }
          connected = !!point;
        }
      }
    }
    if (boundaries.checked) {
      ink.beginPath();
      ink.setLineDash([3, 4]);
      ink.strokeStyle = "#8f8f754d";
      for (const object of objects) addPaths(object.bounds);
      ink.stroke();
      ink.setLineDash([]);
    }
    if (figures.checked)
      for (const object of objects) {
        ink.beginPath();
        ink.strokeStyle = object === selected ? "#ffe5ad" : "#d3d9e47d";
        addPaths(object.lines);
        ink.stroke();
      }

    ink.fillStyle = "#f8e8ca";
    if (!textured)
      for (const [ra, dec, magnitude] of stars) {
        const point = project(ra, dec);
        if (
          !point ||
          point[0] < 0 ||
          point[1] < 0 ||
          point[0] > width ||
          point[1] > height
        )
          continue;
        const brightness = Math.max(0, Math.min(1, (6.6 - magnitude) / 7));
        ink.globalAlpha = 0.15 + 0.85 * brightness;
        const size = 0.65 + 2.6 * brightness;
        ink.fillRect(point[0] - size / 2, point[1] - size / 2, size, size);
      }
    ink.globalAlpha = 1;

    const placed = [];
    const ordered = selected
      ? [
          ...markers.filter(({ object }) => object === selected),
          ...markers.filter(({ object }) => object !== selected),
        ]
      : markers;
    for (const { marker, object } of ordered) {
      const point = project(...object.center);
      marker.hidden =
        !figures.checked ||
        !point ||
        point[0] < 72 ||
        point[0] > width - 72 ||
        point[1] < 122 ||
        point[1] > height - 110 ||
        placed.some(
          ([otherX, otherY]) =>
            Math.abs(point[0] - otherX) < 100 &&
            Math.abs(point[1] - otherY) < 26,
        );
      if (marker.hidden) continue;
      placed.push(point);
      marker.style.left = point[0] + "px";
      marker.style.top = point[1] + "px";
      marker.classList.toggle("is-current", selected === object);
    }
    position.textContent = formatCoordinates(...center);
  }

  function locate(object) {
    travel?.cancel();
    selected = object;
    navigator.value = object.code;
    figures.checked = true;
    const [ra, dec] = object.center;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      center = [ra, dec];
      requestDraw();
      return;
    }
    const delta = ((((ra - center[0]) % 360) + 540) % 360) - 180;
    const camera = { ra: center[0], dec: center[1] };
    travel = animate(camera, {
      ra: camera.ra + delta,
      dec,
      duration: 520,
      ease: "inOutSine",
      onUpdate() {
        center = [camera.ra, camera.dec];
        requestDraw();
      },
    });
    requestDraw();
  }
  navigator.addEventListener("change", () => {
    const object = objects.find(({ code }) => navigator.value === code);
    if (object) locate(object);
  });
  function setZoom(value) {
    zoom = Math.max(0.75, Math.min(2.7, value));
    zoomOut.disabled = zoom === 0.75;
    zoomIn.disabled = zoom === 2.7;
    requestDraw();
  }
  zoomOut.addEventListener("click", () => setZoom(zoom / 1.3));
  zoomIn.addEventListener("click", () => setZoom(zoom * 1.3));
  find("#sky-reset").addEventListener("click", () => {
    travel?.cancel();
    selected = undefined;
    navigator.value = "";
    center = [...initialCenter];
    setZoom(1);
  });
  boundaries.addEventListener("change", requestDraw);
  figures.addEventListener("change", requestDraw);
  fullscreen.hidden =
    !document.fullscreenEnabled || !document.documentElement.requestFullscreen;
  fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      fullscreen.hidden = true;
    }
  });
  document.addEventListener("fullscreenchange", () => {
    fullscreen.textContent = document.fullscreenElement
      ? "Exit full screen"
      : "Full screen";
    requestDraw();
  });
  canvas.addEventListener("keydown", (event) => {
    const movement = {
      ArrowLeft: [-6, 0],
      ArrowRight: [6, 0],
      ArrowUp: [0, 6],
      ArrowDown: [0, -6],
    }[event.key];
    if (movement) {
      event.preventDefault();
      travel?.cancel();
      center[0] += movement[0] / zoom;
      center[1] = Math.max(
        -89.8,
        Math.min(89.8, center[1] + movement[1] / zoom),
      );
      requestDraw();
    } else if (["+", "=", "-"].includes(event.key)) {
      event.preventDefault();
      setZoom(event.key === "-" ? zoom / 1.3 : zoom * 1.3);
    }
  });
  new ResizeObserver(requestDraw).observe(section);
  canvas.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    travel?.cancel();
    gesture = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!gesture || !event.isPrimary) return;
    center[0] += ((event.clientX - gesture.x) * 0.21) / zoom;
    center[1] = Math.max(
      -89.8,
      Math.min(89.8, center[1] + ((event.clientY - gesture.y) * 0.21) / zoom),
    );
    gesture = { x: event.clientX, y: event.clientY };
    requestDraw();
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(event, () => {
      gesture = undefined;
    });
  }

  return {
    locate,
    open() {
      if (!panoramaStarted) {
        panoramaStarted = true;
        panorama = createPanorama(panoramaCanvas, requestDraw);
      }
      starLoad ||= fetch("data/stars.json")
        .then((response) => {
          if (!response.ok) throw new Error("Unable to load the star catalog");
          return response.json();
        })
        .then((catalog) => {
          stars = catalog;
          requestDraw();
        })
        .catch((error) => {
          starLoad = null;
          console.error(error);
        });
      requestDraw();
    },
  };
}
