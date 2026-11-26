/**
 * Main interactive controller for 柴犬撫でシミュレーター (Pet the Shiba).
 *
 * Wires:
 *  - Pointer / touch / mouse petting onto the WebGL Shiba stage
 *  - Keyboard shortcuts (Space / Enter for gentle back stroke, T for tail scritch)
 *  - Coat selector swatches (7 Shiba Inu coats)
 *  - Accessible native range sliders (size & roundness) with CSS custom property sync
 *  - Two-state Moonlight / Daylight theme toggle following modern color-scheme guidance
 *  - Procedural Shiba tactile sound toggle & Fullscreen toggle
 */

import { SHIBA_COATS, STAGE_ASSETS } from "./coats.js";
import { ShibaAudio } from "./audio.js";
import { ShibaRenderer, STAGE_W, STAGE_H } from "./renderer.js";

const SCHEME_KEY = "shiba-color-scheme";
const COAT_KEY = "shiba-coat-id";
const EAR_MODE_KEY = "shiba-ear-mode";

const viewerEl = document.getElementById("viewer");
const stageEl = document.getElementById("stage");
const canvasEl = document.getElementById("scene");
const choicesEl = document.getElementById("coat-choices");
const toastEl = document.getElementById("coat-toast");
const themeBtn = document.getElementById("theme");
const soundBtn = document.getElementById("sound");
const expandBtn = document.getElementById("expand");
const sizeSlider = document.getElementById("shiba-size");
const widthSlider = document.getElementById("shiba-width");
const earModeInputs = document.querySelectorAll('input[name="ear-mode"]');
const schemeMeta = document.querySelector('meta[name="color-scheme"]');
const themeColorMeta = document.querySelector('meta[name="theme-color"]');

const audio = new ShibaAudio();
const renderer = new ShibaRenderer(canvasEl, SHIBA_COATS, STAGE_ASSETS);
renderer.onSigh = () => audio.triggerSigh();
renderer.onEarSquish = (strength) => audio.triggerEarSquish(strength);
renderer.onEarBounce = (strength) => audio.triggerEarBounce(strength);
renderer.onEarFold = () => audio.triggerEarFold();

let toastTimer = null;
function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("is-visible");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("is-visible");
  }, 1900);
}
function showCoatToast(coat) {
  showToast(`${coat.name} — ${coat.subtitle}`);
}

// ============================================================================
// 1. Two-state Moonlight / Daylight Color-Scheme Override
// ============================================================================

const darkMql = window.matchMedia("(prefers-color-scheme: dark)");

function getStoredScheme() {
  try {
    const val = localStorage.getItem(SCHEME_KEY);
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

function getEffectiveScheme() {
  const stored = getStoredScheme();
  if (stored) return stored;
  return darkMql.matches ? "dark" : "light";
}

function syncColorScheme(immediate = false) {
  const stored = getStoredScheme();
  schemeMeta.content = stored ?? "light dark";
  const effective = getEffectiveScheme();
  const isDark = effective === "dark";

  themeColorMeta.content = isDark ? "#101722" : "#fbf5ec";
  themeBtn.setAttribute(
    "aria-label",
    isDark ? "日だまりモードに戻す" : "月明かりモードに切り替え",
  );
  themeBtn.title = isDark ? "日だまりモード" : "月明かりモード";
  renderer.setMoonlight(isDark, immediate);
}

themeBtn.addEventListener("click", () => {
  const currentRendered = getEffectiveScheme();
  const target = currentRendered === "dark" ? "light" : "dark";
  const systemPref = darkMql.matches ? "dark" : "light";

  try {
    if (target === systemPref) {
      // Revert to following the OS preference instead of pinning it
      localStorage.removeItem(SCHEME_KEY);
    } else {
      localStorage.setItem(SCHEME_KEY, target);
    }
  } catch {
    // Still apply theme even when storage is unavailable
    schemeMeta.content = target;
    themeColorMeta.content = target === "dark" ? "#101722" : "#fbf5ec";
    renderer.setMoonlight(target === "dark", false);
    return;
  }
  syncColorScheme(false);
});

// Keep theme in sync when OS scheme changes (never delete a stored explicit override!)
darkMql.addEventListener("change", () => syncColorScheme(false));
window.addEventListener("storage", (e) => {
  if (e.key === SCHEME_KEY) syncColorScheme(false);
});

// ============================================================================
// 2. Coat Selector Swatches
// ============================================================================

const coatButtons = [];

function updateCoatButtons(activeIndex) {
  coatButtons.forEach((btn, i) => {
    btn.setAttribute("aria-pressed", String(i === activeIndex));
  });
}

SHIBA_COATS.forEach((coat, index) => {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "coat";
  btn.dataset.coat = coat.id;
  btn.style.backgroundImage = `url("${coat.swatch}")`;
  btn.setAttribute("aria-label", coat.name);
  btn.setAttribute("aria-pressed", String(index === 0));
  btn.title = `${coat.name}（${coat.subtitle}）`;

  const check = document.createElement("span");
  check.className = "coat-check";
  check.setAttribute("aria-hidden", "true");
  check.innerHTML = `<svg width="11" height="11"><use href="#icon-check"/></svg>`;
  btn.appendChild(check);

  btn.addEventListener("click", () => {
    updateCoatButtons(index);
    renderer.selectCoat(index, true);
    showCoatToast(coat);
    try {
      localStorage.setItem(COAT_KEY, coat.id);
    } catch {}
  });

  choicesEl.appendChild(btn);
  coatButtons.push(btn);
});

// ============================================================================
// 3. Accessible Physique Sliders (with CSS custom property sync + Safari fallback)
// ============================================================================

function formatSizeText(val) {
  const v = Number(val);
  const pct = Math.round(v <= 5 ? 66 + (v / 5) * 34 : 100 + ((v - 5) / 5) * 16);
  const label = v <= 2 ? "豆柴サイズ" : v >= 8 ? "大きめ柴" : "標準";
  return `${pct}%（${label}）`;
}

function formatWidthText(val) {
  const v = Number(val);
  const pct = Math.round(v <= 5 ? 82 + (v / 5) * 18 : 100 + ((v - 5) / 5) * 36);
  const label = v <= 2 ? "すっきり" : v >= 8 ? "もちもち" : "標準";
  return `${pct}%（${label}）`;
}

function syncSlider(slider, formatter, applyFn) {
  slider.style.setProperty("--attr-min", slider.min || "0");
  slider.style.setProperty("--attr-max", slider.max || "10");
  slider.style.setProperty("--control-value", slider.value);
  slider.setAttribute("aria-valuetext", formatter(slider.value));
  applyFn(slider.value);
}

const syncSize = () => syncSlider(sizeSlider, formatSizeText, (v) => renderer.setSizeSlider(v));
const syncWidth = () => syncSlider(widthSlider, formatWidthText, (v) => renderer.setWidthSlider(v));

sizeSlider.addEventListener("input", syncSize);
widthSlider.addEventListener("input", syncWidth);

// Double-click either slider to snap back to 100% standard
sizeSlider.addEventListener("dblclick", () => {
  sizeSlider.value = "5";
  syncSize();
});
widthSlider.addEventListener("dblclick", () => {
  widthSlider.value = "5";
  syncWidth();
});

// Ear attitude selector (おまかせ / 飛行機耳 / 立ち耳)
const EAR_MODE_TOASTS = {
  auto: "耳の反応: おまかせ（気まぐれ飛行機耳 & 立ち耳）",
  airplane: "耳の反応: 飛行機耳（近づくと後ろへペタン）",
  upright: "耳の反応: 立ち耳（指先でぷにゅっと押しつぶせます）",
};

function applyEarMode(mode, announce = false) {
  const valid = mode === "airplane" || mode === "upright" ? mode : "auto";
  renderer.setEarMode(valid);
  earModeInputs.forEach((input) => {
    input.checked = input.value === valid;
  });
  if (announce) {
    showToast(EAR_MODE_TOASTS[valid]);
  }
}

earModeInputs.forEach((input) => {
  input.addEventListener("change", () => {
    if (!input.checked) return;
    applyEarMode(input.value, true);
    try {
      localStorage.setItem(EAR_MODE_KEY, input.value);
    } catch {}
  });
});

// ============================================================================
// 4. Sound & Fullscreen Toggles
// ============================================================================

let soundOn = false;
soundBtn.addEventListener("click", async () => {
  soundOn = !soundOn;
  soundBtn.setAttribute("aria-checked", String(soundOn));
  await audio.setEnabled(soundOn);
});

function syncFullscreenState() {
  const isFull = Boolean(document.fullscreenElement) || viewerEl.classList.contains("is-full");
  expandBtn.setAttribute("aria-pressed", String(isFull));
  expandBtn.setAttribute("aria-label", isFull ? "全画面を解除する" : "全画面にする");
  expandBtn.title = isFull ? "全画面を解除" : "全画面表示";
  renderer.resize();
}

expandBtn.addEventListener("click", async () => {
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {});
    viewerEl.classList.remove("is-full");
  } else if (viewerEl.requestFullscreen) {
    try {
      await viewerEl.requestFullscreen();
    } catch {
      viewerEl.classList.toggle("is-full");
    }
  } else {
    viewerEl.classList.toggle("is-full");
  }
  syncFullscreenState();
});

document.addEventListener("fullscreenchange", syncFullscreenState);

// ============================================================================
// 5. Pointer, Touch & Keyboard Petting Interaction
// ============================================================================

let activePointerId = null;

function eventToStageCoords(ev) {
  const rect = stageEl.getBoundingClientRect();
  const sx = ((ev.clientX - rect.left) / rect.width) * STAGE_W;
  const sy = ((ev.clientY - rect.top) / rect.height) * STAGE_H;
  return [sx, sy];
}

stageEl.addEventListener("pointerenter", (ev) => {
  stageEl.dataset.over = "true";
  const [sx, sy] = eventToStageCoords(ev);
  renderer.pointerHover(sx, sy, true);
});

stageEl.addEventListener("pointerleave", () => {
  delete stageEl.dataset.over;
  renderer.pointerHover(0, 0, false);
});

stageEl.addEventListener("pointerdown", (ev) => {
  // Ignore clicks on the floating moonlight button inside #stage
  if (ev.target.closest("button")) return;
  if (ev.button !== 0 && ev.pointerType === "mouse") return;

  activePointerId = ev.pointerId;
  stageEl.setPointerCapture(ev.pointerId);
  stageEl.dataset.pressed = "true";

  const [sx, sy] = eventToStageCoords(ev);
  renderer.pointerHover(sx, sy, true);
  renderer.pointerDown(sx, sy);

  // Resume Web Audio context if sound toggle is active
  if (soundOn) audio.setEnabled(true);
});

stageEl.addEventListener("pointermove", (ev) => {
  const [sx, sy] = eventToStageCoords(ev);
  renderer.pointerHover(sx, sy, true);
  if (activePointerId !== ev.pointerId) return;
  renderer.pointerMove(sx, sy, true);
});

function releasePointer(ev) {
  if (activePointerId !== ev.pointerId) return;
  activePointerId = null;
  delete stageEl.dataset.pressed;
  renderer.pointerUp();
}

stageEl.addEventListener("pointerup", releasePointer);
stageEl.addEventListener("pointercancel", releasePointer);

stageEl.addEventListener("keydown", (ev) => {
  if (ev.target !== stageEl) return;
  if (ev.key === " " || ev.key === "Enter") {
    ev.preventDefault();
    delete stageEl.dataset.pressed;
    renderer.pointerUp();
    renderer.triggerAutoStroke("back");
  } else if (ev.key === "t" || ev.key === "T") {
    ev.preventDefault();
    delete stageEl.dataset.pressed;
    renderer.pointerUp();
    renderer.triggerAutoStroke("tail");
  } else if (ev.key === "h" || ev.key === "H") {
    ev.preventDefault();
    delete stageEl.dataset.pressed;
    renderer.pointerUp();
    renderer.triggerAutoStroke("head");
  } else if (ev.key === "e" || ev.key === "E") {
    ev.preventDefault();
    delete stageEl.dataset.pressed;
    renderer.pointerUp();
    renderer.triggerAutoStroke("earSquish");
  }
});

// ============================================================================
// 6. Boot & Main 60fps Loop
// ============================================================================

async function boot() {
  syncColorScheme(true);
  syncSize();
  syncWidth();

  await renderer.init();

  // Restore last selected coat & ear attitude if saved
  let initialIndex = 0;
  try {
    const savedCoat = localStorage.getItem(COAT_KEY);
    const idx = SHIBA_COATS.findIndex((c) => c.id === savedCoat);
    if (idx >= 0) initialIndex = idx;
    const savedEarMode = localStorage.getItem(EAR_MODE_KEY);
    if (savedEarMode) applyEarMode(savedEarMode, false);
  } catch {}

  updateCoatButtons(initialIndex);
  if (initialIndex !== 0) {
    await renderer.selectCoat(initialIndex, false);
    renderer.coatMix = 1.0;
  }

  // Resize observer keeps canvas sharp on viewport & fullscreen changes
  const ro = new ResizeObserver(() => renderer.resize());
  ro.observe(stageEl);

  // Gentle greeting stroke shortly after opening
  if (!renderer.reducedMotion) {
    setTimeout(() => {
      if (!renderer.hand.isPressed) {
        renderer.triggerAutoStroke("back");
      }
    }, 360);
  }

  let lastTime = performance.now();
  function frame(now) {
    const dt = (now - lastTime) / 1000;
    lastTime = now;

    const physicsState = renderer.step(dt);
    renderer.render();
    audio.update(physicsState);

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error("Failed to initialize Pet the Shiba:", err);
});
