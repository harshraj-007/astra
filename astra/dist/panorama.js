// Inverse gnomonic projection from the view plane to NASA’s J2000 plate carrée map.
const vertexSource = `
  attribute vec2 position;
  void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;
const fragmentSource = `
  precision highp float;
  uniform sampler2D atlas;
  uniform vec2 viewport;
  uniform vec2 pointing;
  uniform float focal;
  void main() {
    vec2 plane = (gl_FragCoord.xy - viewport * 0.5) / focal;
    float east = -plane.x;
    float north = plane.y * cos(pointing.y) + sin(pointing.y);
    float axis = cos(pointing.y) - plane.y * sin(pointing.y);
    float ra = pointing.x + atan(east, axis);
    float dec = atan(north, length(vec2(east, axis)));
    vec2 uv = vec2(fract(0.5 - ra / 6.28318530718), 0.5 - dec / 3.14159265359);
    vec3 photograph = texture2D(atlas, uv).rgb;
    vec3 sky = pow(photograph, vec3(0.83)) * 0.93 + vec3(0.006, 0.009, 0.017);
    gl_FragColor = vec4(sky, 1.0);
  }
`;

function makeShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

export function createPanorama(canvas, refresh) {
  let gl;
  try {
    gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
    });
  } catch {
    return null;
  }
  if (!gl) return null;
  let program;
  let uniforms;
  let ready = false;

  function initialize() {
    const vertex = makeShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = makeShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    uniforms = Object.fromEntries(
      ["viewport", "pointing", "focal"].map((name) => [
        name,
        gl.getUniformLocation(program, name),
      ]),
    );
  }

  const photograph = new Image();
  const upload = () => {
    if (gl.isContextLost()) return;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    let source = photograph;
    const maximum = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (photograph.width > maximum) {
      source = document.createElement("canvas");
      source.width = maximum;
      source.height = maximum / 2;
      source
        .getContext("2d")
        .drawImage(photograph, 0, 0, source.width, source.height);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
    ready = gl.getError() === gl.NO_ERROR;
    refresh();
  };
  try {
    initialize();
  } catch {
    return null;
  }
  photograph.addEventListener("load", upload);
  photograph.src = "media/deep-star-map.jpg";
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    ready = false;
    refresh();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    try {
      initialize();
      if (photograph.naturalWidth) upload();
    } catch {
      refresh();
    }
  });

  return {
    draw(width, height, focal, ra, dec) {
      if (!ready) return false;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.uniform2f(uniforms.viewport, width, height);
      gl.uniform2f(uniforms.pointing, ra, dec);
      gl.uniform1f(uniforms.focal, focal);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
  };
}
