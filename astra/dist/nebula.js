// A slow flight through a nebula, drawn live. One sky is shared by the whole
// page, and its palette drives the interface colors. Everything is keyed to the
// clock, so two people looking at the same scene see the same sky.

export const scenes = {
  crimson: {
    name: "Crimson",
    colors: [[0.018, 0.024, 0.062], [0.6, 0.04, 0.15], [1, 0.3, 0.47], [1, 0.87, 0.9]],
    ui: [[255, 150, 172], [214, 46, 88], [92, 98, 190]],
  },
  hourglass: {
    name: "Hourglass",
    colors: [[0.03, 0.022, 0.035], [0.58, 0.11, 0.025], [1, 0.43, 0.14], [1, 0.89, 0.7]],
    ui: [[255, 178, 122], [226, 84, 34], [150, 40, 62]],
  },
  ultraviolet: {
    name: "Ultraviolet",
    colors: [[0.02, 0.014, 0.075], [0.11, 0.08, 0.72], [0.74, 0.24, 0.96], [0.93, 0.86, 1]],
    ui: [[197, 176, 255], [128, 72, 238], [40, 58, 214]],
  },
  halo: {
    name: "Halo",
    colors: [[0.008, 0.03, 0.072], [0.03, 0.2, 0.5], [0.97, 0.3, 0.38], [0.76, 0.93, 1]],
    ui: [[158, 214, 255], [36, 112, 196], [232, 84, 104]],
  },
  dust: {
    name: "Stardust",
    colors: [[0.022, 0.026, 0.048], [0.34, 0.2, 0.08], [0.93, 0.68, 0.38], [1, 0.96, 0.86]],
    ui: [[245, 214, 160], [190, 124, 58], [74, 92, 140]],
  },
};
const order = Object.keys(scenes);
const dwell = 48;

const vertex = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
const fragment = `
precision highp float;
uniform sampler2D grain;
uniform vec2 size;
uniform float t, energy;
uniform vec3 deep, body, glow, core;

float grit(vec2 x) {
  vec2 p = floor(x), f = fract(x);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return texture2D(grain, (p + f + .5) / 256.).x;
}
const mat2 turn = mat2(.8, .6, -.6, .8);
float soft(vec2 p) {
  float v = .5 * grit(p); p = turn * p * 2.03;
  v += .27 * grit(p); p = turn * p * 2.01;
  v += .14 * grit(p); p = turn * p * 2.04;
  return v + .09 * grit(p);
}
float fine(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 7; i++) { v += a * grit(p); p = turn * p * 2.04 + 3.1; a *= .53; }
  return v;
}
// Folded noise gives the thin glowing threads of a shock front.
float thread(vec2 p) {
  float v = 0., a = .55, keep = 1.;
  for (int i = 0; i < 6; i++) {
    float r = 1. - abs(grit(p) * 2. - 1.);
    r *= r * keep;
    v += r * a; keep = clamp(r * 1.7, 0., 1.);
    p = turn * p * 2.08 + 1.7; a *= .52;
  }
  return v;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - size * .5) / size.y;
  float roll = sin(t * .017) * .4;
  uv = mat2(cos(roll), -sin(roll), sin(roll), cos(roll)) * uv;
  vec2 lead = vec2(.2 + sin(t * .019) * .1, .08 + cos(t * .023) * .07);

  // The galactic plane: a bright horizon torn by dust.
  float y = uv.y + .16 + uv.x * .2 + (soft(uv * vec2(2.1, 4.) + t * .006) - .5) * .16;
  float haze = exp(-abs(y) * 7.) * (.35 + .65 * smoothstep(-.8, .9, uv.x));
  float lane = smoothstep(.5, .78, fine(uv * vec2(3.4, 9.) + 9.) + .24 * exp(-abs(y) * 20.));
  vec3 color = deep * (.75 + .5 * smoothstep(-.6, .6, uv.y));
  color += mix(glow, vec3(.95, .85, .72), .72) * haze * .3 * (1. - lane * .92);

  // Sheets of gas that grow toward the camera, far to near.
  for (int i = 0; i < 4; i++) {
    float run = t * .0085 + float(i) * .25;
    float f = fract(run), id = floor(run) * 4. + float(i);
    vec2 p = (uv - lead * .6) * 3.1 * exp(-1.75 * f) + vec2(fract(id * .618) * 61., fract(id * .387) * 83.);
    float show = smoothstep(0., .3, f) * smoothstep(1., .68, f);
    vec2 warp = vec2(soft(p * .8 + 3.7), soft(p * .8 + 17.3)) - .5;
    vec2 w = p + warp * 2.3 + vec2(0., t * .004);
    float mass = smoothstep(.5, .74, soft(p * .42 + warp * .5));
    float gas = fine(w * 1.1);
    float d = smoothstep(.42, .86, gas) * mass;
    float lines = thread(w * .85 + 5.) * mass;
    float dust = smoothstep(.52, .7, fine(w * 1.5 + 31.)) * smoothstep(.25, .6, mass);
    float hue = smoothstep(.36, .66, soft(p * .7 + 50.));
    vec3 tint = mix(body, glow, hue);
    vec3 light = tint * d * 1.5;
    light += mix(glow, core, smoothstep(.4, 1., lines)) * pow(lines, 2.2) * (1.05 + energy * 1.3);
    light += core * pow(d, 4.) * .8;
    float cover = clamp(d * .5 + dust * .8, 0., .92) * show;
    color = color * (1. - cover) + light * (1. - dust * .82) * show;
  }

  // A buried star that lights the gas from inside.
  vec2 s = uv - lead;
  float near = dot(s, s);
  color += mix(glow, core, .8) * (.00024 + energy * .0014) / (near + .00045) * exp(-near * 9.);
  color += body * exp(-near * 4.5) * .22;

  color = 1. - exp(-color * 1.75);
  color = max(mix(vec3(dot(color, vec3(.3, .55, .15))), color, 1.32), 0.);
  color = mix(color, color * color * (3. - 2. * color), .35);
  color *= 1. - .42 * dot(uv, uv);
  float dither = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))));
  gl_FragColor = vec4(max(color, 0.) + (dither - .5) / 255., 1.);
}`;

const still = matchMedia("(prefers-reduced-motion: reduce)");
const lerp = (a, b, k) => a + (b - a) * k;
const blend = (a, b, k) => a.map((row, i) => row.map((v, j) => lerp(v, b[i][j], k)));

function createSky() {
  const root = document.createElement("div");
  root.className = "nebula";
  root.setAttribute("aria-hidden", "true");
  const gas = document.createElement("canvas");
  const field = document.createElement("canvas");
  root.append(gas, field);
  const ink = field.getContext("2d");
  let gl;
  let uniforms;
  let paused = false;
  let chosen = "drift";
  let colors = scenes.crimson.colors;
  let ui = scenes.crimson.ui;
  let energy = 0;
  let energyGoal = 0;
  let lastPaint = 0;
  let lastTint = 0;
  let previous = 0;
  let scale = 1;
  let slow = 0;

  function prepare() {
    gl = gas.getContext("webgl", { alpha: false, antialias: false, depth: false });
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.warn(gl.getShaderInfoLog(shader));
        gl = null;
        return;
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(program, 0, "p");
    gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
    // Seeded, so every visitor flies through the same clouds.
    let seed = 7;
    const values = Uint8Array.from({ length: 65536 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed >>> 24;
    });
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 256, 256, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, values);
    for (const [name, value] of [
      [gl.TEXTURE_WRAP_S, gl.REPEAT],
      [gl.TEXTURE_WRAP_T, gl.REPEAT],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    uniforms = Object.fromEntries(
      ["size", "t", "energy", "deep", "body", "glow", "core"].map((name) => [
        name,
        gl.getUniformLocation(program, name),
      ]),
    );
  }
  gas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    gl = null;
  });
  gas.addEventListener("webglcontextrestored", prepare);
  prepare();

  const stars = Array.from({ length: 300 }, () => ({
    x: Math.random() * 2 - 1,
    y: Math.random() * 2 - 1,
    z: Math.random(),
    size: 0.35 + Math.random() ** 5 * 1.7,
    cool: Math.random(),
  }));

  function resize() {
    const width = root.clientWidth || innerWidth;
    const height = root.clientHeight || innerHeight;
    // Gas is soft, so it is rendered small and scaled up.
    const shrink = Math.min(1, 1100 / Math.max(width, height)) * scale;
    const w = Math.max(2, Math.round(width * shrink));
    const h = Math.max(2, Math.round(height * shrink));
    if (gas.width !== w || gas.height !== h) {
      gas.width = w;
      gas.height = h;
    }
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const fw = Math.round(width * ratio);
    const fh = Math.round(height * ratio);
    if (field.width !== fw || field.height !== fh) {
      field.width = fw;
      field.height = fh;
    }
  }

  function aim(seconds, step) {
    let next;
    let nextUi;
    if (chosen === "drift") {
      const place = seconds / dwell;
      const from = scenes[order[Math.floor(place) % order.length]];
      const to = scenes[order[(Math.floor(place) + 1) % order.length]];
      let k = Math.min(1, Math.max(0, ((place % 1) - 0.45) / 0.55));
      k = k * k * (3 - 2 * k);
      next = blend(from.colors, to.colors, k);
      nextUi = blend(from.ui, to.ui, k);
    } else {
      next = scenes[chosen].colors;
      nextUi = scenes[chosen].ui;
    }
    const ease = Math.min(1, step * 0.9);
    colors = blend(colors, next, ease);
    ui = blend(ui, nextUi, ease);
  }

  function tint() {
    const style = document.documentElement.style;
    ["--accent", "--glow", "--shade"].forEach((name, i) =>
      style.setProperty(name, `rgb(${ui[i].map(Math.round).join(" ")})`),
    );
  }

  function drawStars(step) {
    const { width, height } = field;
    ink.clearRect(0, 0, width, height);
    const span = Math.max(width, height) * 0.55;
    const unit = Math.min(devicePixelRatio || 1, 2);
    for (const star of stars) {
      star.z -= step * (0.011 + energy * 0.02);
      if (star.z <= 0.03) {
        star.z = 1;
        star.x = Math.random() * 2 - 1;
        star.y = Math.random() * 2 - 1;
      }
      const x = width / 2 + (star.x / star.z) * span * 0.6;
      const y = height / 2 + (star.y / star.z) * span * 0.6;
      if (x < 0 || y < 0 || x > width || y > height) continue;
      const radius = star.size * unit * (0.5 + (1 - star.z) * 0.9);
      ink.globalAlpha = Math.min(1, (1 - star.z) * 2.4) * (0.4 + star.size * 0.35);
      ink.fillStyle = star.cool > 0.6 ? "#cfe0ff" : star.cool > 0.2 ? "#fff" : "#ffe3c2";
      ink.beginPath();
      ink.arc(x, y, radius, 0, 7);
      ink.fill();
      if (star.size > 1.3) {
        ink.globalAlpha *= 0.07;
        ink.beginPath();
        ink.arc(x, y, radius * 4.5, 0, 7);
        ink.fill();
      }
    }
    ink.globalAlpha = 1;
  }

  function paint(now, step) {
    const seconds = Date.now() / 1000;
    resize();
    aim(seconds, step);
    energy = lerp(energy, energyGoal, Math.min(1, step * 4));
    if (gl) {
      gl.viewport(0, 0, gas.width, gas.height);
      gl.uniform2f(uniforms.size, gas.width, gas.height);
      gl.uniform1f(uniforms.t, seconds % 9000);
      gl.uniform1f(uniforms.energy, energy);
      ["deep", "body", "glow", "core"].forEach((name, i) =>
        gl.uniform3fv(uniforms[name], colors[i]),
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    drawStars(step);
    if (now - lastTint > 400) {
      lastTint = now;
      tint();
    }
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (paused || !root.isConnected || document.hidden) {
      previous = now;
      return;
    }
    if (still.matches) {
      // Colors still turn over, without any flight.
      if (now - lastPaint < 4000 && lastPaint) return;
      lastPaint = now;
      paint(now, 4);
      return;
    }
    if (now - lastPaint < 30) return;
    // Give the machine room for the call when frames run late.
    slow = lerp(slow, now - lastPaint > 60 ? 1 : 0, 0.02);
    if (slow > 0.6 && scale > 0.5) {
      scale -= 0.25;
      slow = 0;
    }
    lastPaint = now;
    const step = Math.min(0.1, (now - previous) / 1000);
    previous = now;
    paint(now, step);
  }
  aim(Date.now() / 1000, 10);
  tint();
  requestAnimationFrame(loop);

  return {
    mount: (parent) => parent.prepend(root),
    pause(value) {
      paused = value;
    },
    get scene() {
      return chosen;
    },
    setScene(name) {
      if (name === "drift" || Object.hasOwn(scenes, name)) chosen = name;
    },
    setEnergy(value) {
      energyGoal = Math.max(0, Math.min(1, value));
    },
  };
}

export const sky = createSky();
