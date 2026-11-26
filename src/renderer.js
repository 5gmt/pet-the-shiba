/**
 * Real-time WebGL photorealistic Shiba Inu Petting Renderer.
 *
 * Features:
 *  - 52x32 deformable Shiba Inu mesh with coupled spring-damper physics:
 *      * Organic ribcage breathing + contented sigh envelope
 *      * Size (豆柴 <-> 大柴) & roundness/chonkiness anatomical warp
 *      * Iconic Shiba "airplane ears" (飛行機耳) when petting head/ears/cheeks
 *      * Happy curled donut tail wag (巻き尾フリフリ) with tip trail lag
 *      * 40x24 persistent spring-damper fur squish & tangential stroke-wave field
 *      * Smooth crossfade transitions between all 7 photorealistic Shiba coats
 *  - Multi-tap Poisson soft shadow passes for both the deformed Shiba mesh AND the
 *    articulated human petting hand (dynamically tightening as the palm contacts fur!)
 *  - Real-time daylight-to-moonlight color grading & moonlit fur rim light
 */

import { SHIBA_ANATOMY } from "./coats.js";

const STAGE_W = 1520;
const STAGE_H = 936;
const MESH_COLS = 84;
const MESH_ROWS = 52;
const FIELD_W = 40;
const FIELD_H = 24;

// Hand/forearm geometry landmarks on extended hand.webp (604x1650):
// Top 878px covers rigid fingers, palm, wrist & ribbed cuff (kept 100% 1:1).
// Remaining 772px is a seamless non-repeating heather-grey knit forearm sleeve.
const HAND_PALM_PX_X = 320.0;
const HAND_PALM_PX_Y = 367.2;
const HAND_SEAM_PX_Y = 878.0;
const HAND_SLEEVE_CENTER_U = 0.594;
const HAND_ARM_SEGS = 16;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// ============================================================================
// GLSL Shaders (WebGL1-compatible so they run everywhere including Safari/ANGLE)
// ============================================================================

const VS_COMMON = `
attribute vec2 aPos;
attribute vec2 aUv;
attribute vec3 aFur; // x: press (0..1), y: dx, z: dy
uniform vec2 uStageSize;
varying vec2 vUv;
varying vec2 vStageUv;
varying vec3 vFur;

void main() {
  vec2 stageUv = aPos / uStageSize;
  vec2 clip = vec2(stageUv.x * 2.0 - 1.0, 1.0 - stageUv.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  vUv = aUv;
  vStageUv = stageUv;
  vFur = aFur;
}
`;

// Background cushion shader with warm afternoon sunbeams <-> serene blue-silver moonlight grading
const FS_CUSHION = `
precision mediump float;
uniform sampler2D uTex;
uniform float uMoon;
varying vec2 vUv;
varying vec2 vStageUv;

void main() {
  vec4 tex = texture2D(uTex, vUv);
  vec3 col = tex.rgb;

  // Compute serene blue-silver moonlight transformation matching top-left window rays
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  // Preserve sunlit diagonal stripes as silvery moonbeams while deepening shadows to slate indigo
  float beam = smoothstep(0.56, 0.90, lum);
  vec3 moonShadow = vec3(0.16, 0.22, 0.33);
  vec3 moonMid    = vec3(0.35, 0.44, 0.57);
  vec3 moonBeam   = vec3(0.69, 0.78, 0.91);
  vec3 moonCol = mix(moonShadow, moonMid, smoothstep(0.12, 0.62, lum));
  moonCol = mix(moonCol, moonBeam, beam * 0.78);
  // Subtle micro-contrast preservation from original linen texture
  vec3 desat = mix(vec3(lum), col, 0.18);
  moonCol *= mix(0.84, 1.16, clamp(dot(desat, vec3(0.333)) * 1.15, 0.0, 1.0));
  // Extra soft moonlit window glow in the upper-left corner
  float winGlow = smoothstep(0.58, 0.0, length((vStageUv - vec2(0.06, 0.06)) * vec2(1.2, 1.0)));
  moonCol += vec3(0.08, 0.11, 0.16) * winGlow;

  vec3 finalCol = mix(col, moonCol, uMoon);
  gl_FragColor = vec4(finalCol, 1.0);
}
`;

// Multi-tap soft silhouette shadow shader (reused for both deformed Shiba & articulated Hand!)
const FS_SHADOW = `
precision mediump float;
uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform float uCoatMix;
uniform vec2 uTexelBlur;
uniform vec3 uShadowColor;
uniform float uOpacity;
varying vec2 vUv;

float sampleAlpha(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  float aA = texture2D(uTexA, uv).a;
  if (uCoatMix <= 0.001) return aA;
  float aB = texture2D(uTexB, uv).a;
  return mix(aA, aB, uCoatMix);
}

void main() {
  // 9-tap soft Poisson disk blur for velvety organic shadows
  float a = sampleAlpha(vUv) * 0.22;
  a += sampleAlpha(vUv + vec2( 0.85,  0.22) * uTexelBlur) * 0.10;
  a += sampleAlpha(vUv + vec2(-0.82, -0.28) * uTexelBlur) * 0.10;
  a += sampleAlpha(vUv + vec2( 0.25, -0.86) * uTexelBlur) * 0.10;
  a += sampleAlpha(vUv + vec2(-0.26,  0.84) * uTexelBlur) * 0.10;
  a += sampleAlpha(vUv + vec2( 0.62, -0.64) * uTexelBlur) * 0.095;
  a += sampleAlpha(vUv + vec2(-0.64,  0.60) * uTexelBlur) * 0.095;
  a += sampleAlpha(vUv + vec2( 0.64,  0.64) * uTexelBlur) * 0.095;
  a += sampleAlpha(vUv + vec2(-0.62, -0.62) * uTexelBlur) * 0.095;

  float alpha = clamp(a * uOpacity, 0.0, 0.82);
  gl_FragColor = vec4(uShadowColor, alpha);
}
`;

// Photorealistic Shiba Inu fur shader with coat crossfade, tactile squish shading,
// directional fur sheen, sunlit window dapple, and serene moonlight rim highlight
const FS_SHIBA = `
precision mediump float;
uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform float uCoatMix;
uniform float uMoon;
uniform float uFurSheen;
varying vec2 vUv;
varying vec2 vStageUv;
varying vec3 vFur;

void main() {
  vec4 cA = texture2D(uTexA, vUv);
  vec4 cB = uCoatMix > 0.001 ? texture2D(uTexB, vUv) : cA;
  vec4 base = mix(cA, cB, uCoatMix);
  if (base.a < 0.01) discard;

  vec3 col = base.rgb;

  // 1. Subtle tactile fur compression hollow, ear-fold crease shadow & silky directional stroke sheen
  float press = clamp(vFur.x, 0.0, 1.4);
  float strokeMag = clamp(length(vFur.yz), 0.0, 1.0);
  // Softly darken inside palm depression & squished ear crease like thick double-coat Shiba fur
  col *= (1.0 - min(press, 1.0) * 0.072 - max(0.0, press - 1.0) * 0.18);
  // Silky combed sheen along the trailing edge of the stroke
  float sheen = strokeMag * (0.35 + 0.65 * (1.0 - min(press, 1.0))) * uFurSheen;
  vec3 sheenTint = mix(vec3(1.06, 0.99, 0.90), vec3(0.76, 0.86, 1.0), uMoon);
  col += col * sheenTint * sheen;

  // 2. Subtle warm top-left sunbeam modulation so Shiba blends natively into the room light
  float diag = vStageUv.x * 0.88 - vStageUv.y * 0.62;
  float sunBand = smoothstep(0.08, 0.24, sin(diag * 11.5 + 0.5) * 0.5 + 0.5);
  col *= (1.0 + sunBand * 0.032 * (1.0 - uMoon));

  // 3. Moonlight mode grading with soft silvery rim highlight along top-left fur contour
  if (uMoon > 0.001) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 coolFur = mix(vec3(lum), col, 0.44);
    coolFur *= vec3(0.50, 0.61, 0.80);
    // Gentle cool rim light along the upper (window-facing) silhouette
    float topRim = smoothstep(0.62, 0.24, vUv.y) * smoothstep(0.85, 0.18, vUv.x);
    coolFur += vec3(0.055, 0.082, 0.125) * topRim * (0.45 + 0.55 * lum);
    col = mix(col, coolFur, uMoon);
  }

  gl_FragColor = vec4(col, base.a);
}
`;

// Articulated human hand & seamless knitted forearm shader matching daylight / moonlight room lighting
const FS_HAND = `
precision mediump float;
uniform sampler2D uTex;
uniform float uMoon;
uniform float uAlpha;
varying vec2 vUv;
varying vec3 vFur; // x: forearm extension fraction (0 on rigid hand/cuff)

void main() {
  vec4 tex = texture2D(uTex, vUv);
  if (tex.a < 0.01) discard;

  vec3 col = tex.rgb;
  // Match warm indoor light with subtle natural depth shading further down the forearm
  float armShade = 1.0 - clamp(vFur.x * 0.06, 0.0, 0.08);
  col *= mix(vec3(0.99, 0.97, 0.94), vec3(1.0), 0.2) * armShade;

  if (uMoon > 0.001) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 moonHand = mix(vec3(lum), col, 0.46) * vec3(0.52, 0.62, 0.82);
    // Soft moonlit highlight on left (window-facing) edge of hand & sleeve
    float rim = smoothstep(0.68, 0.22, vUv.x);
    moonHand += vec3(0.04, 0.06, 0.095) * rim;
    col = mix(col, moonHand, uMoon);
  }

  gl_FragColor = vec4(col, tex.a * uAlpha);
}
`;

function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile error: ${log}`);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const prog = gl.createProgram();
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    throw new Error(`Program link error: ${log}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function createTextureFromImage(gl, img) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  return tex;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

export class ShibaRenderer {
  constructor(canvas, coats, stageAssets) {
    this.canvas = canvas;
    this.coats = coats;
    this.stageAssets = stageAssets;
    this.gl = null;
    this.programs = {};
    this.textures = {
      cushion: null,
      hand: null,
      coats: new Map(),
    };

    // Coat crossfade state
    this.activeCoatIndex = 0;
    this.prevCoatIndex = 0;
    this.coatMix = 1.0;

    // Physique parameters (0..10 slider values, default 5)
    this.sizeTarget = 1.0;
    this.sizeCurrent = 1.0;
    this.chonkTarget = 1.0;
    this.chonkCurrent = 1.0;

    // Moonlight transition (0 = sunlit day, 1 = serene moonlight)
    this.moonTarget = 0.0;
    this.moonCurrent = 0.0;

    // Organic Shiba physics state
    this.breathPhase = 0.4;
    this.comfort = 0.0;       // 0..1 rises during soothing petting
    this.petAccum = 0.0;      // accumulated soothing time toward a contented sigh
    this.sighTimer = 0.0;     // active sigh envelope timer (0..1.4s)
    this.headLeanX = 0.0;
    this.headLeanY = 0.0;

    // Independent dual-ear cartilage & anticipatory airplane-ear physics
    // earMode: "auto" (natural Shiba: alternates between airplane ears & upright squishy ears),
    //          "airplane" (eagerly folds ears back when hand approaches/pets head),
    //          "upright" (keeps ears proudly up for tactile ear-squishing & elastic spring-back)
    this.earMode = "auto";
    this.hover = { over: false, x: STAGE_W * 0.5, y: STAGE_H * 0.5 };
    this.wasNearHead = false;
    this.autoWantsAirplane = true;
    this.autoApproachCount = 0;
    this.uprightPlayTimer = 0; // keeps ears playfully upright for a few seconds right after squishing an ear

    const makeEarState = (cfg, stiffScale) => ({
      cfg,
      stiffScale,
      // Voluntary airplane-ear fold (0 = upright, 1 = laid sleekly back)
      volFold: 0.0,
      volFoldVel: 0.0,
      // Direct physical cartilage squish under petting fingers/palm (0 = rest, 1 = flattened; <0 = elastic overshoot!)
      squash: 0.0,
      squashVel: 0.0,
      // Direct physical directional tip bend (-1..1 in U and V)
      bendU: 0.0,
      bendUVel: 0.0,
      bendV: 0.0,
      bendVVel: 0.0,
      // Independent attentive twitch
      twitch: 0.0,
      wasContact: false,
      peakSquash: 0.0,
    });
    this.ears = [
      makeEarState(SHIBA_ANATOMY.earTop, 1.0),
      makeEarState(SHIBA_ANATOMY.earBottom, 0.91),
    ];
    this.nextTwitchAt = 4.2;

    // Curled donut tail (巻き尾) wag oscillator
    this.tailWagPhase = 0.0;
    this.tailWagAmp = 0.04;
    this.tailWagTarget = 0.04;

    // 40x24 Spring-damper fur displacement & plush squish field
    const fn = FIELD_W * FIELD_H;
    this.furDx = new Float32Array(fn);
    this.furDy = new Float32Array(fn);
    this.furVx = new Float32Array(fn);
    this.furVy = new Float32Array(fn);
    this.furPress = new Float32Array(fn);

    // Hand kinematics state (stage pixel coordinates)
    this.hand = {
      visible: 0.0,         // 0..1 opacity / entry
      visibleTarget: 0.0,
      height: 1.0,          // 1 = hovering above fur, 0 = resting gently on fur
      heightTarget: 1.0,
      x: 840,
      y: 520,
      targetX: 840,
      targetY: 520,
      vx: 0,
      vy: 0,
      angle: -0.06,
      press: 0.0,           // 0..1 active petting contact on Shiba
      earResistance: 0.0,   // 0..1 subtle tactile resistance when pressing an upright ear
      isPressed: false,
      onShiba: false,
    };

    // Automated stroke (initial greeting, coat-switch preview, Space/Enter/T/H/E keys)
    this.autoStroke = null;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Callback hooks (e.g. for ShibaAudio)
    this.onSigh = null;
    this.onEarSquish = null;
    this.onEarBounce = null;
    this.onEarFold = null;

    // Static/dynamic geometry buffers
    this.quadVerts = new Float32Array(4 * 7); // 4 vertices * (pos2, uv2, fur3)
    this.shibaVertCount = (MESH_COLS + 1) * (MESH_ROWS + 1);
    this.shibaVerts = new Float32Array(this.shibaVertCount * 7);
    this.shibaIndices = this._buildGridIndices(MESH_COLS, MESH_ROWS);

    // Articulated hand + curved forearm mesh: 2 columns x (1 rigid hand/cuff + HAND_ARM_SEGS forearm) rows
    this.handRows = 1 + HAND_ARM_SEGS;
    this.handVerts = new Float32Array(2 * (this.handRows + 1) * 7);
    this.handIndices = this._buildGridIndices(1, this.handRows);

    this.shibaDims = { width: 1280, height: 714 };
    this.handDims = { width: 604, height: 900 };
    this.handPalmNorm = { x: 0.53, y: 0.408 };

    // Latest Shiba placement transform (used for hit-testing & UV projection)
    this.shibaBox = {
      cx: 838,
      cy: 472,
      scale: 0.88,
      w: 1280 * 0.88,
      h: 714 * 0.88,
    };

    this.ready = false;
  }

  _buildGridIndices(cols, rows) {
    const out = new Uint16Array(cols * rows * 6);
    let ptr = 0;
    const stride = cols + 1;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i0 = y * stride + x;
        const i1 = i0 + 1;
        const i2 = i0 + stride;
        const i3 = i2 + 1;
        out[ptr++] = i0;
        out[ptr++] = i2;
        out[ptr++] = i1;
        out[ptr++] = i1;
        out[ptr++] = i2;
        out[ptr++] = i3;
      }
    }
    return out;
  }

  async init() {
    const gl = this.canvas.getContext("webgl", {
      alpha: false,
      antialias: true,
      premultipliedAlpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) {
      throw new Error("WebGL is unavailable in this browser.");
    }
    this.gl = gl;

    this.programs.cushion = createProgram(gl, VS_COMMON, FS_CUSHION);
    this.programs.shadow = createProgram(gl, VS_COMMON, FS_SHADOW);
    this.programs.shiba = createProgram(gl, VS_COMMON, FS_SHIBA);
    this.programs.hand = createProgram(gl, VS_COMMON, FS_HAND);

    // Buffers
    this.quadVBO = gl.createBuffer();
    this.quadIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 2, 1, 1, 2, 3]), gl.STATIC_DRAW);

    this.shibaVBO = gl.createBuffer();
    this.shibaIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.shibaIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.shibaIndices, gl.STATIC_DRAW);

    this.handVBO = gl.createBuffer();
    this.handIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.handIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.handIndices, gl.STATIC_DRAW);

    // Load essential textures (cushion + hand + default coat) in parallel first so first paint is instant
    const [cushionImg, handImg, firstShibaImg] = await Promise.all([
      loadImage(this.stageAssets.cushion),
      loadImage(this.stageAssets.hand),
      loadImage(this.coats[0].image),
    ]);

    this.textures.cushion = createTextureFromImage(gl, cushionImg);
    this.textures.hand = createTextureFromImage(gl, handImg);
    this.handDims = { width: handImg.naturalWidth, height: handImg.naturalHeight };
    this.shibaDims = { width: firstShibaImg.naturalWidth, height: firstShibaImg.naturalHeight };
    this.textures.coats.set(this.coats[0].id, createTextureFromImage(gl, firstShibaImg));

    this.resize();
    this.ready = true;

    // Preload remaining coats cleanly in the background
    for (let i = 1; i < this.coats.length; i++) {
      const coat = this.coats[i];
      loadImage(coat.image)
        .then((img) => {
          if (this.gl) {
            this.textures.coats.set(coat.id, createTextureFromImage(this.gl, img));
          }
        })
        .catch(() => {});
    }
  }

  resize() {
    if (!this.gl) return;
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(rect.width * dpr));
    const h = Math.max(2, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  setMoonlight(isDark, immediate = false) {
    this.moonTarget = isDark ? 1.0 : 0.0;
    if (immediate) this.moonCurrent = this.moonTarget;
  }

  setSizeSlider(val) {
    // 0 -> 0.66 (豆柴), 5 -> 1.00 (標準), 10 -> 1.16 (立派な柴)
    const v = clamp(Number(val), 0, 10);
    this.sizeTarget = v <= 5 ? lerp(0.66, 1.0, v / 5) : lerp(1.0, 1.16, (v - 5) / 5);
  }

  setWidthSlider(val) {
    // 0 -> 0.82 (すっきり), 5 -> 1.00 (標準), 10 -> 1.36 (もちもち)
    const v = clamp(Number(val), 0, 10);
    this.chonkTarget = v <= 5 ? lerp(0.82, 1.0, v / 5) : lerp(1.0, 1.36, (v - 5) / 5);
  }

  setEarMode(mode) {
    if (mode === "auto" || mode === "airplane" || mode === "upright") {
      this.earMode = mode;
      if (mode === "upright") {
        // Perk ears up crisply with a tiny bounce so they're ready to squish!
        this.ears.forEach((e) => {
          e.twitch = 0.8;
        });
      }
    }
  }

  /**
   * Tracks pointer hovering over the stage (before pressing) so the Shiba can sense
   * an approaching hand and anticipate with airplane ears or an attentive ear twitch.
   */
  pointerHover(sx, sy, isOver) {
    this.hover.over = Boolean(isOver);
    if (isOver) {
      this.hover.x = clamp(sx, 0, STAGE_W);
      this.hover.y = clamp(sy, 0, STAGE_H);
    }
  }

  async selectCoat(index, playPreview = true) {
    if (index < 0 || index >= this.coats.length) return;
    const coat = this.coats[index];

    if (!this.textures.coats.has(coat.id)) {
      const img = await loadImage(coat.image);
      this.textures.coats.set(coat.id, createTextureFromImage(this.gl, img));
    }

    if (index !== this.activeCoatIndex) {
      this.prevCoatIndex = this.activeCoatIndex;
      this.activeCoatIndex = index;
      this.coatMix = 0.0;
      // Gently wag tail in greeting when a new Shiba arrives
      this.tailWagAmp = Math.max(this.tailWagAmp, 0.52);
    }

    if (playPreview && !this.hand.isPressed && !this.reducedMotion) {
      this.triggerAutoStroke("back");
    }
  }

  /**
   * Starts a gentle automated petting stroke (used on intro, coat switch, Space/Enter, T).
   */
  triggerAutoStroke(kind = "back") {
    const cx = this.shibaBox.cx;
    const cy = this.shibaBox.cy;
    const s = this.sizeCurrent;

    if (kind === "tail") {
      // Scritch-pet near the lower back & curled tail root to trigger happy tail wags
      this.autoStroke = {
        kind,
        t: 0,
        duration: 1.55,
        startX: cx + 125 * s,
        endX: cx + 295 * s,
        yBase: cy - 12 * s,
        arcY: 26 * s,
      };
    } else if (kind === "head") {
      // Gentle head-to-shoulder stroke triggering airplane ears
      this.autoWantsAirplane = true;
      this.uprightPlayTimer = 0;
      this.autoStroke = {
        kind,
        t: 0,
        duration: 1.85,
        startX: cx - 265 * s,
        endX: cx + 45 * s,
        yBase: cy - 8 * s,
        arcY: 16 * s,
      };
    } else if (kind === "earSquish") {
      // Dedicated fingertip ear-squish & elastic spring-back demo right across the upright top ear!
      this.autoWantsAirplane = false;
      this.uprightPlayTimer = 6.5;
      // Place palm slightly below the top ear so the fingertips glide visibly right over the ear!
      const earStageX = cx + (SHIBA_ANATOMY.earTop.centerU - SHIBA_ANATOMY.centerU) * this.shibaBox.w;
      const earStageY = cy + (SHIBA_ANATOMY.earTop.centerV - SHIBA_ANATOMY.centerV) * this.shibaBox.h * this.chonkCurrent;
      this.autoStroke = {
        kind,
        t: 0,
        duration: 1.85,
        startX: earStageX - 36 * s,
        endX: earStageX + 112 * s,
        yBase: earStageY + 132,
        arcY: 14,
      };
    } else {
      // Full classic Shiba stroke: crown -> neck ruff -> plush back -> hips
      this.autoStroke = {
        kind: "back",
        t: 0,
        duration: 1.95,
        startX: cx - 220 * s,
        endX: cx + 195 * s,
        yBase: cy - 6 * s,
        arcY: 18 * s,
      };
    }
  }

  // Pointer interaction methods (stage coordinates 0..STAGE_W, 0..STAGE_H)
  pointerMove(sx, sy, isDown) {
    if (isDown) {
      this.autoStroke = null;
      this.hand.isPressed = true;
      this.hand.visibleTarget = 1.0;
      this.hand.heightTarget = 0.0;
      this.hand.targetX = clamp(sx, 80, STAGE_W - 80);
      this.hand.targetY = clamp(sy, 70, STAGE_H - 40);
    } else {
      this.hand.isPressed = false;
      if (!this.autoStroke) {
        this.hand.visibleTarget = 0.0;
        this.hand.heightTarget = 1.0;
      }
    }
  }

  pointerDown(sx, sy) {
    this.autoStroke = null;
    this.hand.isPressed = true;
    const clampedX = clamp(sx, 80, STAGE_W - 80);
    const clampedY = clamp(sy, 70, STAGE_H - 40);
    if (this.hand.visible < 0.05) {
      // Slide hand naturally up from just below the tap point
      this.hand.x = clampedX + 18;
      this.hand.y = Math.min(STAGE_H + 90, clampedY + 135);
    }
    this.hand.targetX = clampedX;
    this.hand.targetY = clampedY;
    this.hand.visibleTarget = 1.0;
    this.hand.heightTarget = 0.0;
  }

  pointerUp() {
    this.hand.isPressed = false;
    if (!this.autoStroke) {
      this.hand.visibleTarget = 0.0;
      this.hand.heightTarget = 1.0;
    }
  }

  /**
   * Maps stage coordinates (sx, sy) to normalized Shiba texture UV (u, v).
   */
  _stageToShibaUV(sx, sy) {
    const scale = this.shibaBox.scale;
    const w = this.shibaDims.width * scale;
    const h = this.shibaDims.height * scale;
    const left = this.shibaBox.cx - w * SHIBA_ANATOMY.centerU;
    const top = this.shibaBox.cy - h * SHIBA_ANATOMY.centerV;
    const u = (sx - left) / w;
    // Account for chonkiness along V
    const rawV = (sy - top) / h;
    const v = SHIBA_ANATOMY.centerV + (rawV - SHIBA_ANATOMY.centerV) / Math.max(0.75, this.chonkCurrent);
    return { u, v };
  }

  /**
   * Approximate elliptical coverage test for whether UV (u, v) is on the Shiba's body/head/tail.
   */
  _shibaBodyWeight(u, v) {
    // Head + cheeks ellipse
    const dHead = Math.hypot((u - 0.255) / 0.145, (v - 0.498) / 0.215);
    // Main torso + hips ellipse
    const dTorso = Math.hypot((u - 0.515) / 0.295, (v - 0.505) / 0.245);
    // Curled tail ellipse
    const dTail = Math.hypot((u - 0.845) / 0.115, (v - 0.445) / 0.215);
    const d = Math.min(dHead, dTorso, dTail);
    return 1.0 - smoothstep(0.78, 1.18, d);
  }

  step(dtRaw) {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    const coat = this.coats[this.activeCoatIndex];

    // Smooth parameter interpolation
    this.sizeCurrent = lerp(this.sizeCurrent, this.sizeTarget, 1 - Math.exp(-dt * 9.5));
    this.chonkCurrent = lerp(this.chonkCurrent, this.chonkTarget, 1 - Math.exp(-dt * 9.5));
    this.moonCurrent = lerp(this.moonCurrent, this.moonTarget, 1 - Math.exp(-dt * 6.5));
    if (this.coatMix < 1.0) {
      this.coatMix = Math.min(1.0, this.coatMix + dt / 0.28);
    }

    // Update Shiba placement box
    this.shibaBox.scale = 0.88 * this.sizeCurrent;
    this.shibaBox.w = this.shibaDims.width * this.shibaBox.scale;
    this.shibaBox.h = this.shibaDims.height * this.shibaBox.scale;
    this.shibaBox.cx = 842;
    this.shibaBox.cy = 472;

    // Automated preview / keyboard stroke driver
    if (this.autoStroke) {
      const a = this.autoStroke;
      a.t += dt;
      const p = clamp(a.t / a.duration, 0, 1);
      // Ease in-out curve across stroke path
      const ease = p < 0.14
        ? smoothstep(0, 0.14, p) * 0.08
        : p > 0.84
          ? 0.92 + smoothstep(0.84, 1.0, p) * 0.08
          : 0.08 + smoothstep(0.14, 0.84, p) * 0.84;

      const x = lerp(a.startX, a.endX, ease);
      const wave = Math.sin(ease * Math.PI * (a.kind === "tail" ? 3.0 : 1.0));
      const y = a.yBase + (a.kind === "tail" ? wave * a.arcY : -Math.sin(ease * Math.PI) * a.arcY);

      if (a.t <= dt * 1.5 && this.hand.visible < 0.05) {
        this.hand.x = x;
        this.hand.y = Math.min(STAGE_H + 80, y + 120);
      }
      this.hand.targetX = x;
      this.hand.targetY = y;

      const envIn = smoothstep(0.0, 0.15, p);
      const envOut = 1.0 - smoothstep(0.82, 1.0, p);
      const activeEnv = envIn * envOut;
      this.hand.visibleTarget = activeEnv > 0.02 ? 1.0 : 0.0;
      this.hand.heightTarget = 1.0 - activeEnv;

      if (p >= 1.0) {
        this.autoStroke = null;
        if (!this.hand.isPressed) {
          this.hand.visibleTarget = 0.0;
          this.hand.heightTarget = 1.0;
        }
      }
    }

    // Smooth spring hand kinematics
    const prevX = this.hand.x;
    const prevY = this.hand.y;
    const followRate = this.hand.isPressed ? 24 : 11;
    const f = 1 - Math.exp(-dt * followRate);
    this.hand.x = lerp(this.hand.x, this.hand.targetX, f);
    this.hand.y = lerp(this.hand.y, this.hand.targetY, f);
    this.hand.vx = (this.hand.x - prevX) / dt;
    this.hand.vy = (this.hand.y - prevY) / dt;

    this.hand.visible = lerp(
      this.hand.visible,
      this.hand.visibleTarget,
      1 - Math.exp(-dt * (this.hand.visibleTarget > this.hand.visible ? 14 : 7.5)),
    );
    this.hand.height = lerp(
      this.hand.height,
      this.hand.heightTarget,
      1 - Math.exp(-dt * (this.hand.heightTarget < this.hand.height ? 16 : 9)),
    );

    // Anatomically grounded right-arm angle pointing from viewer's off-screen shoulder toward palm
    const shoulderX = STAGE_W * 0.59;
    const shoulderY = STAGE_H + 540;
    const shoulderAngle = Math.atan2(this.hand.x - shoulderX, Math.max(260, shoulderY - this.hand.y));
    const velTilt = clamp(this.hand.vx * 0.00014, -0.11, 0.11);
    const targetAngle = clamp(shoulderAngle * 0.68 + velTilt - 0.03, -0.36, 0.24);
    this.hand.angle = lerp(this.hand.angle, targetAngle, 1 - Math.exp(-dt * 12));

    // Check contact between palm and Shiba body
    const { u: handU, v: handV } = this._stageToShibaUV(this.hand.x, this.hand.y);
    const bodyW = this._shibaBodyWeight(handU, handV);
    const pressContact = clamp((1.0 - this.hand.height) * this.hand.visible * bodyW, 0, 1);
    this.hand.press = pressContact;
    this.hand.onShiba = pressContact > 0.12;

    const speedPx = Math.hypot(this.hand.vx, this.hand.vy);
    const speedNorm = clamp(speedPx / 620, 0, 1.6);

    // Comfort & breathing dynamics (slower, deeper breaths when being soothed)
    if (pressContact > 0.15) {
      this.comfort = Math.min(1.0, this.comfort + dt * (0.14 + speedNorm * 0.18));
      this.petAccum += dt * (0.5 + speedNorm * 0.7);
      if (this.petAccum > 7.5 && this.sighTimer <= 0) {
        this.petAccum = 0;
        this.sighTimer = 1.45;
        if (this.onSigh) this.onSigh();
      }
    } else {
      this.comfort = Math.max(0.0, this.comfort - dt * 0.07);
      this.petAccum = Math.max(0.0, this.petAccum - dt * 0.35);
    }

    const breathFreq = this.reducedMotion ? 0.0 : lerp(1.75, 1.32, this.comfort);
    this.breathPhase = (this.breathPhase + dt * breathFreq) % (Math.PI * 2);
    if (this.sighTimer > 0) {
      this.sighTimer = Math.max(0, this.sighTimer - dt);
    }

    // 1. Independent Dual-Ear Cartilage & Anticipatory Airplane-Ear Physics
    // Compute 3 anatomical touch points on the hand (palm, fingertips pad, thumb pad)
    // so you can squish an upright ear with just your fingertips AND watch it deform clearly!
    const hScaleNow = 0.72 * (1.0 + this.hand.height * 0.065);
    const hAng = this.hand.angle;
    const hSn = Math.sin(hAng);
    const hCs = Math.cos(hAng);
    const tipDistPx = 152 * hScaleNow;
    const thumbXOff = -82 * hScaleNow;
    const thumbYOff = -28 * hScaleNow;

    const handTouchStage = [
      { x: this.hand.x, y: this.hand.y, rU: 0.066, rV: 0.092, weight: 1.0 },
      {
        x: this.hand.x + hSn * tipDistPx,
        y: this.hand.y - hCs * tipDistPx,
        rU: 0.058,
        rV: 0.088,
        weight: 1.0,
      },
      {
        x: this.hand.x + thumbXOff * hCs - thumbYOff * hSn,
        y: this.hand.y + thumbXOff * hSn + thumbYOff * hCs,
        rU: 0.048,
        rV: 0.072,
        weight: 0.85,
      },
    ];
    const handTouchUV = handTouchStage.map((pt) => {
      const uv = this._stageToShibaUV(pt.x, pt.y);
      return { ...pt, u: uv.u, v: uv.v };
    });

    const handDownStrength = clamp((1.0 - this.hand.height) * this.hand.visible, 0, 1);

    // Detect hover/hand approaching the Shiba's head for anticipatory airplane ears vs upright readiness
    const probeStageX = handDownStrength > 0.15 ? this.hand.x : this.hover.x;
    const probeStageY = handDownStrength > 0.15 ? this.hand.y : this.hover.y;
    const probeActive = handDownStrength > 0.15 || this.hover.over;
    const probeUV = this._stageToShibaUV(probeStageX, probeStageY);
    // Also check fingertips proximity when hand is active
    const tipUV = handTouchUV[1];
    const distHeadPalm = Math.hypot((probeUV.u - SHIBA_ANATOMY.headU) / 0.19, (probeUV.v - SHIBA_ANATOMY.headV) / 0.27);
    const distHeadTip = handDownStrength > 0.15
      ? Math.hypot((tipUV.u - SHIBA_ANATOMY.headU) / 0.19, (tipUV.v - SHIBA_ANATOMY.headV) / 0.27)
      : 99;
    const distHead = Math.min(distHeadPalm, distHeadTip);
    const isNearHead = probeActive && distHead < 1.05;

    // Check if user is approaching directly onto one of the ears (vs crown/forehead)
    const distToEarDirect = (earCfg) => Math.hypot((probeUV.u - earCfg.centerU) / 0.068, (probeUV.v - earCfg.centerV) / 0.095);
    const directEarApproach = probeActive &&
      (distToEarDirect(SHIBA_ANATOMY.earTop) < 0.92 || distToEarDirect(SHIBA_ANATOMY.earBottom) < 0.92);

    if (this.uprightPlayTimer > 0) {
      this.uprightPlayTimer = Math.max(0, this.uprightPlayTimer - dt);
    }

    // In natural "auto" mode: decide on each new approach whether the Shiba folds into
    // airplane ears OR playfully leaves its ears upright to be squished!
    if (isNearHead && !this.wasNearHead) {
      this.autoApproachCount += 1;
      if (this.earMode === "auto") {
        if (this.uprightPlayTimer > 0 || directEarApproach) {
          // Approaching an ear directly or right after ear-squish play -> keep ears upright!
          this.autoWantsAirplane = false;
          this.ears.forEach((e) => {
            e.twitch = Math.max(e.twitch, 0.72);
          });
        } else {
          // Alternate organically between anticipatory airplane ears & playful upright ears
          this.autoWantsAirplane = (this.autoApproachCount % 2 === 1);
          if (this.autoWantsAirplane && this.onEarFold) {
            this.onEarFold();
          } else {
            this.ears.forEach((e) => {
              e.twitch = Math.max(e.twitch, 0.65);
            });
          }
        }
      } else if (this.earMode === "airplane" && this.onEarFold) {
        this.onEarFold();
      }
    }
    this.wasNearHead = isNearHead;

    // Subtle idle ear micro-twitch every ~6-11 seconds (independently on left or right ear!)
    this.nextTwitchAt -= dt;
    if (this.nextTwitchAt <= 0 && !this.reducedMotion) {
      const which = Math.random() < 0.5 ? 0 : 1;
      this.ears[which].twitch = 1.0;
      this.nextTwitchAt = 5.8 + Math.random() * 5.2;
    }

    // Update each ear independently (top/right ear & bottom/left ear)
    let maxEarResistance = 0;
    let earHeadPushU = 0;
    let earHeadPushV = 0;

    for (let ei = 0; ei < this.ears.length; ei++) {
      const ear = this.ears[ei];
      const cfg = ear.cfg;
      ear.twitch = Math.max(0, ear.twitch - dt * 4.8);

      // Compute strongest direct physical contact on THIS ear across palm, fingertips & thumb
      let earContact = 0;
      let bestTouch = null;
      for (let ti = 0; ti < handTouchUV.length; ti++) {
        const tp = handTouchUV[ti];
        const du = (tp.u - cfg.centerU) / tp.rU;
        const dv = (tp.v - cfg.centerV) / tp.rV;
        const d = Math.hypot(du, dv);
        const w = (1.0 - smoothstep(0.32, 1.15, d)) * tp.weight * handDownStrength;
        if (w > earContact) {
          earContact = w;
          bestTouch = tp;
        }
      }

      // A. Voluntary Airplane-Ear Fold target (0 = upright, 1 = folded sleekly backward)
      let volTarget = 0.0;
      const headProx = probeActive ? 1.0 - smoothstep(0.45, 1.15, distHead) : 0.0;

      if (this.earMode === "upright") {
        volTarget = 0.0;
      } else if (this.earMode === "airplane") {
        if (isNearHead) {
          volTarget = clamp(0.74 + headProx * 0.26 + (handDownStrength > 0.2 ? 0.14 : 0), 0, 1.0);
        } else if (pressContact > 0.2) {
          volTarget = 0.35 + this.comfort * 0.45;
        }
      } else {
        // "auto" — authentic Shiba behavior:
        // Sometimes anticipates hand with airplane ears; other times stays proudly upright so you can squish!
        if (this.uprightPlayTimer > 0) {
          volTarget = 0.0;
        } else if (isNearHead && this.autoWantsAirplane) {
          // Anticipatory fold already starts on hover before touching, deepens gently on crown pet!
          volTarget = clamp(0.62 + headProx * 0.32 + (pressContact > 0.2 ? 0.14 : 0), 0, 1.0);
        } else if (pressContact > 0.25 && this.comfort > 0.65 && earContact < 0.15) {
          // Melts softly into relaxed airplane ears after long soothing back/head petting
          volTarget = clamp((this.comfort - 0.6) * 1.4, 0, 0.72);
        } else {
          volTarget = 0.0;
        }
      }

      // If you physically grab/push an ear directly while it was folded, relax voluntary fold slightly
      // so you can still knead & flip it freely!
      if (earContact > 0.22 && volTarget > 0.2) {
        volTarget *= 0.45;
      }

      // Critically damped smooth muscle spring for voluntary airplane-ear folding
      const volStiff = (volTarget > ear.volFold ? 24 : 13) * ear.stiffScale;
      const volDamp = 8.4;
      const volAcc = (volTarget - ear.volFold) * volStiff - ear.volFoldVel * volDamp;
      ear.volFoldVel += volAcc * dt;
      ear.volFold = clamp(ear.volFold + ear.volFoldVel * dt, 0, 1.08);

      // B. Direct Physical Cartilage Ear-Squish & Directional Bend!
      // Stronger & springier when the ear is upright (low volFold)!
      const uprightness = 1.0 - clamp(ear.volFold * 0.65, 0, 0.65);
      const isTouchingEar = earContact > 0.12;

      if (isTouchingEar && bestTouch) {
        // Engaging an upright ear enters playful upright-squish window in auto mode
        if (this.earMode === "auto" && ear.volFold < 0.35) {
          this.uprightPlayTimer = Math.max(this.uprightPlayTimer, 4.8);
        }

        const targetSquash = clamp(earContact * (0.72 + 0.36 * uprightness), 0, 1.05);
        // Velocity-driven fold direction + static contact push (pushing from outside squishes inward!)
        const velPushU = clamp(this.hand.vx / 480, -1.25, 1.25);
        const velPushV = clamp(this.hand.vy / 480, -1.25, 1.25);
        const offsetPushU = clamp((cfg.centerU - bestTouch.u) * 8.5, -0.55, 0.55);
        const offsetPushV = clamp((cfg.centerV - bestTouch.v) * 6.5, -0.55, 0.55);

        const targetBendU = clamp((velPushU * 0.85 + offsetPushU * 0.55) * earContact, -1.15, 1.15);
        const targetBendV = clamp((velPushV * 0.85 + offsetPushV * 0.55) * earContact, -1.15, 1.15);

        // Smooth responsive yielding under palm weight (plush yet firm Shiba ear cartilage!)
        const pressRate = 1 - Math.exp(-dt * 22);
        const prevSq = ear.squash;
        ear.squash = lerp(ear.squash, targetSquash, pressRate);
        ear.squashVel = (ear.squash - prevSq) / dt;
        ear.bendU = lerp(ear.bendU, targetBendU, pressRate);
        ear.bendUVel = (targetBendU - ear.bendU) * 8;
        ear.bendV = lerp(ear.bendV, targetBendV, pressRate);
        ear.bendVVel = (targetBendV - ear.bendV) * 8;
        ear.peakSquash = Math.max(ear.peakSquash, ear.squash);

        if (!ear.wasContact && targetSquash > 0.22 && this.onEarSquish) {
          this.onEarSquish(targetSquash * uprightness);
        }

        maxEarResistance = Math.max(maxEarResistance, earContact * uprightness);
        earHeadPushU += ear.bendU * earContact * 0.004;
        earHeadPushV += ear.bendV * earContact * 0.005;
      } else {
        // Released! Underdamped elastic cartilage spring-back ("ポヨンッ!" bounce upright!)
        if (ear.wasContact && ear.peakSquash > 0.22) {
          // Crisp upward rebound velocity kick right as the fingers slide off the squished ear
          ear.squashVel -= (3.2 + ear.peakSquash * 2.8) * uprightness;
          if (this.onEarBounce) {
            this.onEarBounce(ear.peakSquash * uprightness);
          }
          ear.peakSquash = 0;
        }

        const cartStiff = 165 * ear.stiffScale;
        const cartDamp = 6.2; // deliberately underdamped for an unmistakable "ポヨンッ!" bounce!
        const sqAcc = -ear.squash * cartStiff - ear.squashVel * cartDamp;
        ear.squashVel += sqAcc * dt;
        ear.squash = clamp(ear.squash + ear.squashVel * dt, -0.36, 1.15);

        const bendStiff = 132 * ear.stiffScale;
        const bendDamp = 6.6;
        ear.bendUVel += (-ear.bendU * bendStiff - ear.bendUVel * bendDamp) * dt;
        ear.bendU = clamp(ear.bendU + ear.bendUVel * dt, -1.25, 1.25);
        ear.bendVVel += (-ear.bendV * bendStiff - ear.bendVVel * bendDamp) * dt;
        ear.bendV = clamp(ear.bendV + ear.bendVVel * dt, -1.25, 1.25);
      }

      ear.wasContact = isTouchingEar;
    }

    this.hand.earResistance = lerp(this.hand.earResistance, maxEarResistance, 1 - Math.exp(-dt * 18));

    // Gentle head nestle/yield into palm & ear pressure
    const nearHeadPet = pressContact > 0.12 && handU > 0.08 && handU < 0.43;
    const leanTX = (nearHeadPet ? clamp((handU - SHIBA_ANATOMY.headU) * 0.11, -0.011, 0.011) : 0) + earHeadPushU;
    const leanTY = (nearHeadPet ? clamp((handV - SHIBA_ANATOMY.headV) * 0.14, -0.014, 0.014) : 0) + earHeadPushV;
    this.headLeanX = lerp(this.headLeanX, leanTX, 1 - Math.exp(-dt * 10));
    this.headLeanY = lerp(this.headLeanY, leanTY, 1 - Math.exp(-dt * 10));

    // 2. Curled donut tail (巻き尾) wag dynamics!
    const nearBackOrTail = pressContact > 0.12 && handU > 0.48;
    const nearTailZone = pressContact > 0.12 && handU > 0.66;
    if (nearTailZone) {
      this.tailWagTarget = clamp(0.75 + speedNorm * 0.45, 0.75, 1.15);
    } else if (nearBackOrTail) {
      this.tailWagTarget = clamp(0.38 + speedNorm * 0.36 + this.comfort * 0.2, 0.38, 0.92);
    } else if (pressContact > 0.15) {
      this.tailWagTarget = 0.24 + this.comfort * 0.25;
    } else {
      this.tailWagTarget = 0.035 + this.comfort * 0.09;
    }
    this.tailWagAmp = lerp(
      this.tailWagAmp,
      this.tailWagTarget,
      1 - Math.exp(-dt * (this.tailWagTarget > this.tailWagAmp ? 6.5 : 2.1)),
    );
    const wagRate = this.reducedMotion ? 0.0 : lerp(5.2, 13.5, clamp(this.tailWagAmp, 0, 1));
    this.tailWagPhase = (this.tailWagPhase + dt * wagRate) % (Math.PI * 2);

    // 3. Step 40x24 spring-damper fur squish & tangential stroke-wave field
    const softness = coat.softness || 1.0;
    const springK = 28 / softness;
    const damp = 8.4;
    const pushGain = pressContact > 0.05 ? pressContact * 0.00052 * softness : 0;
    const palmRadU = 0.115 / this.sizeCurrent;
    const palmRadV = 0.175 / (this.sizeCurrent * this.chonkCurrent);

    for (let gy = 0; gy < FIELD_H; gy++) {
      const fv = gy / (FIELD_H - 1);
      const row = gy * FIELD_W;
      for (let gx = 0; gx < FIELD_W; gx++) {
        const fu = gx / (FIELD_W - 1);
        const idx = row + gx;

        // Inject palm pressure & stroke wave around hand UV
        if (pressContact > 0.04) {
          const du = (fu - handU) / palmRadU;
          const dv = (fv - handV) / palmRadV;
          const d2 = du * du + dv * dv;
          if (d2 < 2.8) {
            const w = Math.exp(-d2 * 1.45);
            // Tangential fur pull along stroke vector + slight plush outward bulge around palm rim
            const bulge = w * (1.0 - w) * 0.012 * pressContact;
            this.furVx[idx] += (this.hand.vx * pushGain * w + du * bulge) * 28 * dt;
            this.furVy[idx] += (this.hand.vy * pushGain * w + dv * bulge) * 28 * dt;
            const targetP = w * pressContact;
            if (targetP > this.furPress[idx]) {
              this.furPress[idx] = lerp(this.furPress[idx], targetP, 1 - Math.exp(-dt * 24));
            }
          }
        }

        // Elastic spring-damper return to rest
        const ax = -this.furDx[idx] * springK - this.furVx[idx] * damp;
        const ay = -this.furDy[idx] * springK - this.furVy[idx] * damp;
        this.furVx[idx] += ax * dt;
        this.furVy[idx] += ay * dt;
        this.furDx[idx] = clamp(this.furDx[idx] + this.furVx[idx] * dt, -0.038, 0.038);
        this.furDy[idx] = clamp(this.furDy[idx] + this.furVy[idx] * dt, -0.042, 0.042);
        this.furPress[idx] *= Math.exp(-dt * 4.4);
      }
    }

    return {
      strokeSpeed: speedNorm,
      contactPressure: pressContact,
      breathPhase: this.breathPhase,
      comfort: this.comfort,
      tailWagPos: Math.sin(this.tailWagPhase),
      tailWagAmp: this.tailWagAmp,
      softness,
    };
  }

  _sampleFurField(u, v) {
    const fx = clamp(u * (FIELD_W - 1), 0, FIELD_W - 1.001);
    const fy = clamp(v * (FIELD_H - 1), 0, FIELD_H - 1.001);
    const x0 = fx | 0;
    const y0 = fy | 0;
    const tx = fx - x0;
    const ty = fy - y0;
    const i00 = y0 * FIELD_W + x0;
    const i10 = i00 + 1;
    const i01 = i00 + FIELD_W;
    const i11 = i01 + 1;

    const bilerp = (arr) => {
      const top = arr[i00] * (1 - tx) + arr[i10] * tx;
      const bot = arr[i01] * (1 - tx) + arr[i11] * tx;
      return top * (1 - ty) + bot * ty;
    };
    return [bilerp(this.furDx), bilerp(this.furDy), bilerp(this.furPress)];
  }

  /**
   * Updates all vertices of the 52x32 deformable Shiba Inu mesh.
   */
  _updateShibaMesh(offsetX = 0, offsetY = 0) {
    const scale = this.shibaBox.scale;
    const w = this.shibaDims.width * scale;
    const h = this.shibaDims.height * scale;
    const cx = this.shibaBox.cx + offsetX;
    const cy = this.shibaBox.cy + offsetY;
    const cu = SHIBA_ANATOMY.centerU;
    const cv = SHIBA_ANATOMY.centerV;

    // Breathing + cozy sigh curve
    const breathWave = Math.sin(this.breathPhase);
    const sighPhase = this.sighTimer > 0 ? Math.sin((1.45 - this.sighTimer) / 1.45 * Math.PI) : 0;
    const breathScale = (breathWave * 0.017 + sighPhase * 0.024) * (1 + this.comfort * 0.25);

    // Curled tail wag angle (with subtle trailing tip whip!)
    const wagBase = Math.sin(this.tailWagPhase) * this.tailWagAmp * 0.23;
    const wagTipLag = Math.sin(this.tailWagPhase - 0.55) * this.tailWagAmp * 0.11;

    // Precompute per-ear trigonometry for both independent ears (airplane fold + cartilage squish!)
    const earPre = this.ears.map((e) => {
      const twitchAmt = Math.sin(e.twitch * Math.PI) * 0.22;
      const foldAngle = (e.volFold + twitchAmt) * 0.96; // ~55 deg unmistakable sleek Shiba 飛行機耳 sweep!
      return {
        cfg: e.cfg,
        volFold: e.volFold,
        cosF: Math.cos(foldAngle),
        sinF: Math.sin(foldAngle),
        squash: e.squash,
        bendU: e.bendU,
        bendV: e.bendV,
      };
    });

    const verts = this.shibaVerts;
    let ptr = 0;

    for (let iy = 0; iy <= MESH_ROWS; iy++) {
      const v = iy / MESH_ROWS;
      for (let ix = 0; ix <= MESH_COLS; ix++) {
        const u = ix / MESH_COLS;

        let du = u - cu;
        let dv = v - cv;

        // 1. Non-linear anatomical chonkiness (plumps cheeks, ruff, back & hips while keeping nose & ears crisp)
        const cheekBell = Math.exp(-Math.pow((u - 0.22) / 0.075, 2));
        const torsoBell = smoothstep(0.18, 0.34, u) * (1.0 - smoothstep(0.71, 0.85, u));
        const chonkMask = Math.max(torsoBell, cheekBell * 0.65);
        const yMul = 1.0 + (this.chonkCurrent - 1.0) * (0.14 + 0.86 * chonkMask);
        const xMul = 1.0 + (this.chonkCurrent - 1.0) * 0.06 * torsoBell;
        du *= xMul;
        dv *= yMul;

        // 2. Organic ribcage breathing expansion
        const rbx = (u - SHIBA_ANATOMY.chestU) / 0.23;
        const rby = (v - SHIBA_ANATOMY.chestV) / 0.26;
        const ribEnv = Math.exp(-(rbx * rbx + rby * rby));
        dv += dv * breathScale * ribEnv * 2.1;
        du += (u - SHIBA_ANATOMY.chestU) * breathScale * ribEnv * 0.55;

        // 3. Gentle head nestle/lean into palm & ear pressure
        const headMask = 1.0 - smoothstep(0.28, 0.44, u);
        du += this.headLeanX * headMask;
        dv += this.headLeanY * headMask;

        // 4. Independent Dual-Ear Cartilage Kinematics:
        //    (a) Voluntary sleek backward airplane-ear hinge rotation (飛行機耳)
        //    (b) Direct physical ear-squish pancake flattening + directional tip folding + elastic spring bounce!
        let earCreaseShade = 0;
        if (u > 0.205 && u < 0.325) {
          for (let ei = 0; ei < 2; ei++) {
            const ep = earPre[ei];
            const cfg = ep.cfg;
            const side = cfg.side;
            const lu = u - cfg.baseU;
            const lv = (v - cfg.baseV) * side; // >= 0 going outward from skull base toward ear tip (~0.095)
            if (lv < -0.015 || lv > 0.135) continue;

            // Sculpted triangular ear mask (0 on forehead & mochi cheeks, rising crisply right from ear hinge to 1.0!)
            const tipFrac = clamp(lv / 0.095, 0, 1);
            const outW = smoothstep(-0.003, 0.024, lv);
            const uCenter = -0.006 * tipFrac;
            const uHalf = lerp(0.041, 0.031, tipFrac);
            const uW = 1.0 - smoothstep(uHalf * 0.72, uHalf * 1.16, Math.abs(lu - uCenter));
            const outerW = 1.0 - smoothstep(0.098, 0.134, lv);
            const mask = outW * uW * outerW;
            if (mask <= 0.001) continue;

            // Work in true isotropic pixel space (lx, ly) so rotating & squishing the triangular ear
            // preserves authentic Shiba proportions with zero aspect-ratio shearing!
            const lx = lu * w;
            const ly = lv * h;

            // (a) Voluntary hinge rotation backward toward neck (+lx) + sleek aerodynamic flatten (飛行機耳)
            let nlx = lx * ep.cosF + ly * ep.sinF + ep.volFold * 14.0 * tipFrac;
            let nly = (-lx * ep.sinF + ly * ep.cosF) * (1.0 - ep.volFold * 0.22);

            // (b) Physical ear squish: deep plush pancake compression along protrusion axis + volume-preserving widen
            //     (negative squash during elastic rebound stretches tip briefly taller for a "ポヨンッ!" bounce!)
            const sq = ep.squash;
            nly *= (1.0 - sq * 0.58);
            nlx *= (1.0 + Math.max(-0.16, sq) * 0.28);

            // (c) Direct directional tip fold/kneading under moving fingers (forward, backward, or sideways!)
            const tipWeight = 0.22 + 0.78 * tipFrac;
            nlx += ep.bendU * 48.0 * tipWeight;
            nly += ep.bendV * side * 36.0 * tipWeight;

            du += ((nlx - lx) / w) * mask;
            dv += ((nly - ly) / h) * side * mask;

            // Rich 3D fold crease shadow right along the bent ear base when squished or folded
            const creaseBand = Math.exp(-Math.pow((lv - 0.028) / 0.026, 2)) * uW;
            const foldAmt = Math.max(Math.max(0, sq) * 1.25, ep.volFold * 0.55);
            earCreaseShade = Math.max(earCreaseShade, foldAmt * creaseBand);
          }
        }

        // Convert to stage pixels before tail pivot rotation
        let px = cx + du * w;
        let py = cy + dv * h;

        // 5. Happy Curled Tail Wag (巻き尾フリフリ) rotating cleanly around rump tail root
        if (u > SHIBA_ANATOMY.tailStartU) {
          const tailW = smoothstep(SHIBA_ANATOMY.tailStartU, 0.805, u);
          const tipW = smoothstep(0.825, 0.945, u);
          const theta = (wagBase + wagTipLag * tipW) * tailW;

          const pivX = cx + (SHIBA_ANATOMY.tailPivotU - cu) * w;
          const pivY = cy + (SHIBA_ANATOMY.tailPivotV - cv) * h;
          const rx = px - pivX;
          const ry = py - pivY;
          const cs = Math.cos(theta);
          const sn = Math.sin(theta);
          px = pivX + rx * cs - ry * sn;
          py = pivY + rx * sn + ry * cs;
        }

        // 6. Persistent tactile fur displacement & squish field
        const [fdx, fdy, fpress] = this._sampleFurField(u, v);
        px += fdx * w * 0.72;
        py += fdy * h * 0.72;

        verts[ptr++] = px;
        verts[ptr++] = py;
        verts[ptr++] = u;
        verts[ptr++] = v;
        // Values > 1.0 carry extra 3D ear-crease depth into the Shiba fragment shader
        verts[ptr++] = fpress + earCreaseShade * 0.85;
        verts[ptr++] = clamp(fdx * 36, -1, 1);
        verts[ptr++] = clamp(fdy * 36, -1, 1);
      }
    }
  }

  _bindMeshAttribs(prog, vbo) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const stride = 7 * 4;
    const locPos = gl.getAttribLocation(prog, "aPos");
    const locUv = gl.getAttribLocation(prog, "aUv");
    const locFur = gl.getAttribLocation(prog, "aFur");

    if (locPos >= 0) {
      gl.enableVertexAttribArray(locPos);
      gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, stride, 0);
    }
    if (locUv >= 0) {
      gl.enableVertexAttribArray(locUv);
      gl.vertexAttribPointer(locUv, 2, gl.FLOAT, false, stride, 2 * 4);
    }
    if (locFur >= 0) {
      gl.enableVertexAttribArray(locFur);
      gl.vertexAttribPointer(locFur, 3, gl.FLOAT, false, stride, 4 * 4);
    }
  }

  _setQuadVerts(x0, y0, x1, y1, x2, y2, x3, y3) {
    // 0: TL, 1: TR, 2: BL, 3: BR
    const q = this.quadVerts;
    q[0] = x0; q[1] = y0; q[2] = 0; q[3] = 0; q[4] = 0; q[5] = 0; q[6] = 0;
    q[7] = x1; q[8] = y1; q[9] = 1; q[10] = 0; q[11] = 0; q[12] = 0; q[13] = 0;
    q[14] = x2; q[15] = y2; q[16] = 0; q[17] = 1; q[18] = 0; q[19] = 0; q[20] = 0;
    q[21] = x3; q[22] = y3; q[23] = 1; q[24] = 1; q[25] = 0; q[26] = 0; q[27] = 0;
  }

  /**
   * Builds the articulated hand + curved seamless knit forearm mesh in `this.handVerts`.
   * - Segment 0 (0..HAND_SEAM_PX_Y): rigid 1:1 human hand, fingers, wrist & ribbed cuff (ZERO stretching).
   * - Segments 1..HAND_ARM_SEGS: C1-continuous curved forearm reaching smoothly off the bottom edge
   *   toward the viewer's off-screen right shoulder, sampling the seamless 772px extended knit sleeve at 1:1 scale.
   */
  _updateHandMesh(offsetX = 0, offsetY = 0, extraScale = 1.0) {
    const hScale = 0.72 * extraScale * (1.0 + this.hand.height * 0.065);
    const pressSqX = 1.0 + this.hand.press * 0.022 + this.hand.earResistance * 0.014;
    const pressSqY = 1.0 - this.hand.press * 0.026 - this.hand.earResistance * 0.018;

    const scaleX = hScale * pressSqX;
    const scaleY = hScale * pressSqY;
    const hw = this.handDims.width * scaleX;
    const fullH = this.handDims.height * scaleY;
    const seamY = HAND_SEAM_PX_Y * scaleY;
    const seamV = HAND_SEAM_PX_Y / this.handDims.height;

    // Slight lift shift downward/right as hand hovers off the Shiba
    const px = this.hand.x + offsetX + this.hand.height * 16;
    const py = this.hand.y + offsetY + this.hand.height * 46;

    const pivotX = HAND_PALM_PX_X * scaleX;
    const pivotY = HAND_PALM_PX_Y * scaleY;
    const ang = this.hand.angle;
    const cs = Math.cos(ang);
    const sn = Math.sin(ang);

    const tx = (lx, ly) => px + (lx - pivotX) * cs - (ly - pivotY) * sn;
    const ty = (lx, ly) => py + (lx - pivotX) * sn + (ly - pivotY) * cs;

    const verts = this.handVerts;
    let ptr = 0;
    const writeVert = (x, y, u, v, extDist) => {
      verts[ptr++] = x;
      verts[ptr++] = y;
      verts[ptr++] = u;
      verts[ptr++] = v;
      verts[ptr++] = extDist;
      verts[ptr++] = 0;
      verts[ptr++] = 0;
    };

    // Row 0: Top of rigid hand (v = 0)
    writeVert(tx(0, 0), ty(0, 0), 0, 0, 0);
    writeVert(tx(hw, 0), ty(hw, 0), 1, 0, 0);

    // Row 1: Bottom of rigid hand + ribbed cuff (v = seamV)
    writeVert(tx(0, seamY), ty(0, seamY), 0, seamV, 0);
    writeVert(tx(hw, seamY), ty(hw, seamY), 1, seamV, 0);

    // Curved forearm extension exiting smoothly from cuff centerline (u = HAND_SLEEVE_CENTER_U)
    const p0x = tx(HAND_SLEEVE_CENTER_U * hw, seamY);
    const p0y = ty(HAND_SLEEVE_CENTER_U * hw, seamY);
    // Exact downward tangent exiting the cuff (guarantees C1 continuity with zero kink)
    const t0x = -sn;
    const t0y = cs;

    // Extend seamlessly along the natural forearm up to available extended sleeve length
    const availSleeveLen = Math.max(80, fullH - seamY);
    const minDrop = (STAGE_H + 180) - p0y;
    const reachLen = clamp(minDrop / Math.max(0.65, t0y), 80, availSleeveLen);

    // Viewer's off-screen right elbow/shoulder target gently guides forearm curve
    const shoulderX = clamp(this.hand.x * 0.48 + STAGE_W * 0.44, STAGE_W * 0.34, STAGE_W * 0.88) + offsetX;
    const straightEndX = p0x + t0x * reachLen;
    const p1x = p0x + t0x * reachLen * 0.46;
    const p1y = p0y + t0y * reachLen * 0.46;
    const bendStrength = clamp((reachLen - 110) / 700, 0.08, 0.40);
    const p2x = lerp(straightEndX, shoulderX, bendStrength);
    const p2y = p0y + reachLen;

    let prevCx = p0x;
    let prevCy = p0y;
    let arcLen = 0;
    const leftSpan = HAND_SLEEVE_CENTER_U * hw;
    const rightSpan = (1.0 - HAND_SLEEVE_CENTER_U) * hw;

    for (let i = 1; i <= HAND_ARM_SEGS; i++) {
      const t = i / HAND_ARM_SEGS;
      const omt = 1 - t;

      const cx = omt * omt * p0x + 2 * omt * t * p1x + t * t * p2x;
      const cy = omt * omt * p0y + 2 * omt * t * p1y + t * t * p2y;

      let dtx = 2 * omt * (p1x - p0x) + 2 * t * (p2x - p1x);
      let dty = 2 * omt * (p1y - p0y) + 2 * t * (p2y - p1y);
      const tLen = Math.hypot(dtx, dty) || 1;
      dtx /= tLen;
      dty /= tLen;

      // Right-hand perpendicular normal matching Row 1's +X axis (cs, sn) at t = 0
      const nx = dty;
      const ny = -dtx;

      arcLen += Math.hypot(cx - prevCx, cy - prevCy);
      prevCx = cx;
      prevCy = cy;

      // Exact 1:1 texel density sampling straight down the seamless 1650px forearm texture
      const vCoord = Math.min(0.996, seamV + arcLen / fullH);
      const extFrac = clamp(arcLen / availSleeveLen, 0, 1);

      writeVert(cx - nx * leftSpan, cy - ny * leftSpan, 0, vCoord, extFrac);
      writeVert(cx + nx * rightSpan, cy + ny * rightSpan, 1, vCoord, extFrac);
    }
  }

  render() {
    if (!this.ready || !this.gl) return;
    const gl = this.gl;
    const coatA = this.coats[this.prevCoatIndex];
    const coatB = this.coats[this.activeCoatIndex];
    const texA = this.textures.coats.get(coatA.id) || this.textures.coats.get(this.coats[0].id);
    const texB = this.textures.coats.get(coatB.id) || texA;

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // ------------------------------------------------------------------------
    // PASS 1: Sunlit / Moonlit Linen Cushion Background
    // ------------------------------------------------------------------------
    {
      const prog = this.programs.cushion;
      gl.useProgram(prog);
      this._setQuadVerts(0, 0, STAGE_W, 0, 0, STAGE_H, STAGE_W, STAGE_H);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.quadVerts, gl.DYNAMIC_DRAW);
      this._bindMeshAttribs(prog, this.quadVBO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIBO);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.cushion);
      gl.uniform1i(gl.getUniformLocation(prog, "uTex"), 0);
      gl.uniform2f(gl.getUniformLocation(prog, "uStageSize"), STAGE_W, STAGE_H);
      gl.uniform1f(gl.getUniformLocation(prog, "uMoon"), this.moonCurrent);

      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    // ------------------------------------------------------------------------
    // PASS 2: Dynamic Deformed Shiba Soft Drop Shadow + Contact AO
    // ------------------------------------------------------------------------
    {
      const prog = this.programs.shadow;
      gl.useProgram(prog);
      gl.uniform2f(gl.getUniformLocation(prog, "uStageSize"), STAGE_W, STAGE_H);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texA);
      gl.uniform1i(gl.getUniformLocation(prog, "uTexA"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texB);
      gl.uniform1i(gl.getUniformLocation(prog, "uTexB"), 1);
      gl.uniform1f(gl.getUniformLocation(prog, "uCoatMix"), this.coatMix);

      const sr = lerp(0.18, 0.04, this.moonCurrent);
      const sg = lerp(0.12, 0.07, this.moonCurrent);
      const sb = lerp(0.07, 0.14, this.moonCurrent);
      gl.uniform3f(gl.getUniformLocation(prog, "uShadowColor"), sr, sg, sb);

      // 2a. Broad soft directional shadow (light from top-left -> shadow bottom-right)
      this._updateShibaMesh(14 * this.sizeCurrent, 17 * this.sizeCurrent);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shibaVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.shibaVerts, gl.DYNAMIC_DRAW);
      this._bindMeshAttribs(prog, this.shibaVBO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.shibaIBO);
      gl.uniform2f(gl.getUniformLocation(prog, "uTexelBlur"), 18 / 1280, 18 / 714);
      gl.uniform1f(gl.getUniformLocation(prog, "uOpacity"), lerp(0.28, 0.42, this.moonCurrent));
      gl.drawElements(gl.TRIANGLES, this.shibaIndices.length, gl.UNSIGNED_SHORT, 0);

      // 2b. Tight cozy contact ambient occlusion directly underneath fur & cheeks
      this._updateShibaMesh(4 * this.sizeCurrent, 6 * this.sizeCurrent);
      gl.bufferData(gl.ARRAY_BUFFER, this.shibaVerts, gl.DYNAMIC_DRAW);
      gl.uniform2f(gl.getUniformLocation(prog, "uTexelBlur"), 7 / 1280, 7 / 714);
      gl.uniform1f(gl.getUniformLocation(prog, "uOpacity"), lerp(0.26, 0.34, this.moonCurrent));
      gl.drawElements(gl.TRIANGLES, this.shibaIndices.length, gl.UNSIGNED_SHORT, 0);
    }

    // ------------------------------------------------------------------------
    // PASS 3: Photorealistic Deformable Shiba Inu Mesh
    // ------------------------------------------------------------------------
    {
      const prog = this.programs.shiba;
      gl.useProgram(prog);
      this._updateShibaMesh(0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shibaVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.shibaVerts, gl.DYNAMIC_DRAW);
      this._bindMeshAttribs(prog, this.shibaVBO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.shibaIBO);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texA);
      gl.uniform1i(gl.getUniformLocation(prog, "uTexA"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texB);
      gl.uniform1i(gl.getUniformLocation(prog, "uTexB"), 1);

      const sheen = lerp(coatA.furSheen, coatB.furSheen, this.coatMix);
      gl.uniform2f(gl.getUniformLocation(prog, "uStageSize"), STAGE_W, STAGE_H);
      gl.uniform1f(gl.getUniformLocation(prog, "uCoatMix"), this.coatMix);
      gl.uniform1f(gl.getUniformLocation(prog, "uMoon"), this.moonCurrent);
      gl.uniform1f(gl.getUniformLocation(prog, "uFurSheen"), sheen);

      gl.drawElements(gl.TRIANGLES, this.shibaIndices.length, gl.UNSIGNED_SHORT, 0);
    }

    // ------------------------------------------------------------------------
    // PASS 4: Dynamic Soft Cast Shadow of Hand & Curved Forearm onto Fur + Cushion
    // ------------------------------------------------------------------------
    if (this.hand.visible > 0.01) {
      const prog = this.programs.shadow;
      gl.useProgram(prog);

      const hHeight = this.hand.height;
      const sx = 9 + hHeight * 24;
      const sy = 10 + hHeight * 26;
      this._updateHandMesh(sx, sy, 1.01);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.handVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.handVerts, gl.DYNAMIC_DRAW);
      this._bindMeshAttribs(prog, this.handVBO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.handIBO);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.hand);
      gl.uniform1i(gl.getUniformLocation(prog, "uTexA"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.hand);
      gl.uniform1i(gl.getUniformLocation(prog, "uTexB"), 1);
      gl.uniform1f(gl.getUniformLocation(prog, "uCoatMix"), 0.0);
      gl.uniform2f(gl.getUniformLocation(prog, "uStageSize"), STAGE_W, STAGE_H);

      const blurPx = 10 + hHeight * 18;
      gl.uniform2f(
        gl.getUniformLocation(prog, "uTexelBlur"),
        blurPx / this.handDims.width,
        blurPx / this.handDims.height,
      );
      const sr = lerp(0.16, 0.03, this.moonCurrent);
      const sg = lerp(0.11, 0.06, this.moonCurrent);
      const sb = lerp(0.06, 0.13, this.moonCurrent);
      gl.uniform3f(gl.getUniformLocation(prog, "uShadowColor"), sr, sg, sb);
      const shadowOp = this.hand.visible * lerp(0.32, 0.16, hHeight);
      gl.uniform1f(gl.getUniformLocation(prog, "uOpacity"), shadowOp);

      gl.drawElements(gl.TRIANGLES, this.handIndices.length, gl.UNSIGNED_SHORT, 0);
    }

    // ------------------------------------------------------------------------
    // PASS 5: Articulated Photorealistic Human Hand & Curved Knit Forearm
    // ------------------------------------------------------------------------
    if (this.hand.visible > 0.01) {
      const prog = this.programs.hand;
      gl.useProgram(prog);
      this._updateHandMesh(0, 0, 1.0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.handVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.handVerts, gl.DYNAMIC_DRAW);
      this._bindMeshAttribs(prog, this.handVBO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.handIBO);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.hand);
      gl.uniform1i(gl.getUniformLocation(prog, "uTex"), 0);
      gl.uniform2f(gl.getUniformLocation(prog, "uStageSize"), STAGE_W, STAGE_H);
      gl.uniform1f(gl.getUniformLocation(prog, "uMoon"), this.moonCurrent);
      gl.uniform1f(gl.getUniformLocation(prog, "uAlpha"), this.hand.visible);

      gl.drawElements(gl.TRIANGLES, this.handIndices.length, gl.UNSIGNED_SHORT, 0);
    }
  }
}

export { STAGE_W, STAGE_H };
