/**
 * Studio-grade asset processing pipeline for Pet the Shiba (柴犬撫でシミュレーター).
 *
 * Uses ffmpeg (PNG/WebP decode/encode) + pure Deno TypeScript for:
 *  1. Precision chroma-green removal (including dark green contact shadows)
 *  2. Soft fur/hair alpha matting with zero green or magenta halos via
 *     inward-to-outward foreground RGB color extension (edge bleeding) + neutral despill
 *  3. Exact 1520x936 cushion background crop/encode
 *  4. Circular 128x128 fur swatches for all 7 Shiba Inu coats
 *  5. Normalized bounding-box & anatomical anchor metadata (assets/meta.json)
 *
 * Run: deno run --allow-read --allow-write --allow-run tools/process-assets.ts
 */

interface ImageDataRGBA {
  width: number;
  height: number;
  data: Uint8Array;
}

async function probeSize(inputPath: string): Promise<{ width: number; height: number }> {
  const cmd = new Deno.Command("ffprobe", {
    args: [
      "-v", "error",
      "-select_streams", "v:0",
      "-show_entries", "stream=width,height",
      "-of", "csv=s=x:p=0",
      inputPath,
    ],
    stdout: "piped",
    stderr: "piped",
  });
  const out = await cmd.output();
  if (!out.success) {
    throw new Error(`ffprobe failed on ${inputPath}: ${new TextDecoder().decode(out.stderr)}`);
  }
  const text = new TextDecoder().decode(out.stdout).trim();
  const [w, h] = text.split("x").map(Number);
  if (!w || !h) throw new Error(`Could not parse size "${text}" for ${inputPath}`);
  return { width: w, height: h };
}

async function decodeRGBA(
  inputPath: string,
  targetW?: number,
  targetH?: number,
  cropFilter?: string,
): Promise<ImageDataRGBA> {
  let width: number;
  let height: number;
  const vfParts: string[] = [];
  if (cropFilter) vfParts.push(cropFilter);
  if (targetW && targetH) {
    vfParts.push(`scale=${targetW}:${targetH}:flags=lanczos`);
    width = targetW;
    height = targetH;
  } else {
    const sz = await probeSize(inputPath);
    width = sz.width;
    height = sz.height;
  }

  const args = ["-v", "error", "-i", inputPath];
  if (vfParts.length > 0) args.push("-vf", vfParts.join(","));
  args.push("-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1");

  const cmd = new Deno.Command("ffmpeg", { args, stdout: "piped", stderr: "piped" });
  const out = await cmd.output();
  if (!out.success) {
    throw new Error(`ffmpeg decode failed on ${inputPath}: ${new TextDecoder().decode(out.stderr)}`);
  }
  if (out.stdout.length !== width * height * 4) {
    throw new Error(`RGBA size mismatch for ${inputPath}`);
  }
  return { width, height, data: out.stdout };
}

async function encodeWebP(img: ImageDataRGBA, outputPath: string, quality = 90): Promise<void> {
  const cmd = new Deno.Command("ffmpeg", {
    args: [
      "-v", "error",
      "-y",
      "-f", "rawvideo",
      "-pix_fmt", "rgba",
      "-s", `${img.width}x${img.height}`,
      "-i", "pipe:0",
      "-c:v", "libwebp",
      "-quality", String(quality),
      outputPath,
    ],
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  });
  const child = cmd.spawn();
  const outPromise = child.output();
  const writer = child.stdin.getWriter();
  await writer.write(img.data);
  await writer.close();
  const out = await outPromise;
  if (!out.success) {
    throw new Error(`ffmpeg encodeWebP failed on ${outputPath}: ${new TextDecoder().decode(out.stderr)}`);
  }
}

async function encodePNG(img: ImageDataRGBA, outputPath: string): Promise<void> {
  const cmd = new Deno.Command("ffmpeg", {
    args: [
      "-v", "error",
      "-y",
      "-f", "rawvideo",
      "-pix_fmt", "rgba",
      "-s", `${img.width}x${img.height}`,
      "-i", "pipe:0",
      "-c:v", "png",
      outputPath,
    ],
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  });
  const child = cmd.spawn();
  const outPromise = child.output();
  const writer = child.stdin.getWriter();
  await writer.write(img.data);
  await writer.close();
  const out = await outPromise;
  if (!out.success) {
    throw new Error(`ffmpeg encodePNG failed on ${outputPath}: ${new TextDecoder().decode(out.stderr)}`);
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function estimateBgColor(img: ImageDataRGBA, skipBottom = false): [number, number, number] {
  const { width, height, data } = img;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const sample = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    if (g > Math.max(r, b) + 35) {
      rs.push(r);
      gs.push(g);
      bs.push(b);
    }
  };

  for (let x = 0; x < width; x += 4) {
    sample(x, 2);
    sample(x, 6);
    if (!skipBottom) {
      sample(x, height - 3);
      sample(x, height - 7);
    }
  }
  for (let y = 0; y < height; y += 4) {
    sample(2, y);
    sample(6, y);
    sample(width - 3, y);
    sample(width - 7, y);
  }
  if (gs.length === 0) return [0, 210, 0];
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(gs.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

interface MatteOptions {
  skipBottomFlood?: boolean;
  /** 'fur' preserves wispy hair softness; 'hand' produces crisp smooth anti-aliased skin/knit edges */
  mode: "fur" | "hand";
  /** Extra slight shrink in px to clean JPEG chroma ringing */
  edgeTighten?: number;
}

/**
 * Separable 1D box/Gaussian-like blur on a Float32Array (radius r).
 */
function blurFloat(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        const sx = clamp(x + k, 0, w - 1);
        sum += src[row + sx];
      }
      tmp[row + x] = sum * inv;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        const sy = clamp(y + k, 0, h - 1);
        sum += tmp[sy * w + x];
      }
      dst[y * w + x] = sum * inv;
    }
  }
  return dst;
}

function rgbToHueSat(r: number, g: number, b: number): [number, number] {
  const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
  const d = max - min;
  if (d < 1e-3 || max < 1) return [0, 0];
  const s = d / max;
  let h = 0;
  if (max === r) {
    h = 60 * (((g - b) / d) % 6);
  } else if (max === g) {
    h = 60 * ((b - r) / d + 2);
  } else {
    h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return [h, s];
}

/**
 * VFX-grade chroma-green alpha matting + hue-aware olive-spill suppression
 * + foreground color bleed (inpainting) + neutral despill.
 */
function matteChromaGreen(img: ImageDataRGBA, opts: MatteOptions): {
  result: ImageDataRGBA;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
} {
  const { skipBottomFlood = false, mode, edgeTighten = mode === "hand" ? 1.25 : 0.9 } = opts;
  const { width, height, data } = img;
  const n = width * height;
  const [bgR, bgG, bgB] = estimateBgColor(img, skipBottomFlood);
  const bgExcess = Math.max(80, bgG - Math.max(bgR, bgB));

  // Step 1: Compute continuous greenness AND olive/chartreuse spill score for every pixel.
  const greenScore = new Float32Array(n);
  const oliveSpill = new Float32Array(n);
  const rawExcess = new Float32Array(n);
  const isClearBg = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const rbMax = r > b ? r : b;
    const rbMid = 0.56 * r + 0.44 * b;
    const exMax = g - rbMax;
    const exMid = g - rbMid;
    rawExcess[i] = exMax;

    const [hue, sat] = rgbToHueSat(r, g, b);
    // Warm fur & human skin live in hue 0..44 deg (or low-sat cream/black/grey).
    // Any green-screen blend pulls hue into 46..175 deg with noticeable saturation.
    const olive =
      smoothstep(45, 62, hue) *
      (1 - smoothstep(168, 186, hue)) *
      smoothstep(0.10, 0.28, sat);
    oliveSpill[i] = olive;

    const relG = exMax > 0 ? exMax / (g + 22) : 0;
    const absScore = clamp((exMax - 2) / (bgExcess * 0.46), 0, 1);
    const relScore = smoothstep(0.09, 0.38, relG) * smoothstep(2, 16, exMax);
    const midScore = mode === "fur"
      ? clamp((exMid - 12) / (bgExcess * 0.52), 0, 1) * smoothstep(0, 8, exMax)
      : 0;

    const gs = Math.max(absScore, relScore, midScore);
    greenScore[i] = gs;

    if (gs > 0.56 || exMax > bgExcess * 0.38 || (olive > 0.85 && exMax > 8)) {
      isClearBg[i] = 1;
    }
  }

  // Step 2: Flood fill exterior green + detect enclosed strong green pockets (tail loop, finger gaps)
  const bgMask = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qHead = 0, qTail = 0;
  const push = (idx: number) => {
    if (bgMask[idx] || !isClearBg[idx]) return;
    bgMask[idx] = 1;
    queue[qTail++] = idx;
  };
  for (let x = 0; x < width; x++) {
    push(x);
    if (!skipBottomFlood) push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + (width - 1));
  }
  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % width;
    const cy = (cur / width) | 0;
    if (cx > 0) push(cur - 1);
    if (cx + 1 < width) push(cur + 1);
    if (cy > 0) push(cur - width);
    if (cy + 1 < height) push(cur + width);
  }
  for (let i = 0; i < n; i++) {
    if (!bgMask[i] && greenScore[i] > 0.72) {
      bgMask[i] = 1;
    }
  }

  // Step 3: Distance transform from bgMask
  const distBg = new Uint16Array(n);
  const INF = 9999;
  for (let i = 0; i < n; i++) distBg[i] = bgMask[i] ? 0 : INF;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      let d = distBg[i];
      if (d === 0) continue;
      if (x > 0 && distBg[i - 1] + 1 < d) d = distBg[i - 1] + 1;
      if (y > 0 && distBg[i - width] + 1 < d) d = distBg[i - width] + 1;
      distBg[i] = d;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width;
    for (let x = width - 1; x >= 0; x--) {
      const i = row + x;
      let d = distBg[i];
      if (d === 0) continue;
      if (x + 1 < width && distBg[i + 1] + 1 < d) d = distBg[i + 1] + 1;
      if (y + 1 < height && distBg[i + width] + 1 < d) d = distBg[i + width] + 1;
      distBg[i] = d;
    }
  }

  // Step 4: Build continuous soft alpha matte incorporating olive-green halo attenuation
  const fringeDepth = mode === "fur" ? 20 : 10;
  const alphaRaw = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const d = distBg[i];
    if (d === 0) {
      alphaRaw[i] = 0;
    } else if (d > fringeDepth) {
      alphaRaw[i] = 1;
    } else {
      // Combine direct green score with olive halo contamination near the border
      const borderProx = 1 - smoothstep(2, fringeDepth, d);
      const gs = Math.max(greenScore[i], oliveSpill[i] * (mode === "fur" ? 0.62 : 0.75) * borderProx);
      const lo = mode === "hand" ? 0.05 : 0.07;
      const hi = mode === "hand" ? 0.36 : 0.50;
      let a = 1 - smoothstep(lo, hi, gs);
      if (d <= 2 && gs > 0.03) {
        a *= clamp((d - edgeTighten * 0.5) / 1.8, 0, 1);
      }
      if (gs < 0.03 && d >= 4) a = 1;
      alphaRaw[i] = clamp(a, 0, 1);
    }
  }

  const alpha = blurFloat(alphaRaw, width, height, 1);

  if (mode === "hand") {
    for (let i = 0; i < n; i++) {
      alpha[i] = smoothstep(0.22, 0.88, alpha[i]);
    }
  } else {
    for (let i = 0; i < n; i++) {
      if (alpha[i] < 0.06) {
        alpha[i] = 0;
      } else {
        const blended = distBg[i] >= 6 ? Math.max(alphaRaw[i], alpha[i]) : alpha[i];
        alpha[i] = smoothstep(0.08, 0.90, blended);
      }
    }
  }

  // Step 5: Foreground RGB Decontamination via Safe Despill + Deep Outward Interior Color Diffusion!
  // Crucially: exclude olive-contaminated fringe pixels from being trusted donors!
  const fgR = new Float32Array(n);
  const fgG = new Float32Array(n);
  const fgB = new Float32Array(n);
  const trust = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const p = i * 4;
    let r = data[p];
    let g = data[p + 1];
    let b = data[p + 2];

    const rbMax = r > b ? r : b;
    const rbWarm = 0.68 * r + 0.32 * b;
    const gCap = mode === "fur" ? Math.max(rbWarm, rbMax * 0.94) : rbMax;
    if (g > gCap) g = gCap;

    // Gentle olive hue pull-down if pixel still sits in yellow-green
    if (oliveSpill[i] > 0.05 && distBg[i] <= fringeDepth) {
      const targetG = 0.65 * r + 0.35 * b;
      if (g > targetG) {
        g = g + (targetG - g) * oliveSpill[i] * 0.85;
      }
    }

    fgR[i] = r;
    fgG[i] = g;
    fgB[i] = b;

    const minInteriorDist = mode === "hand" ? 5 : 9;
    if (
      alpha[i] >= 0.98 &&
      rawExcess[i] <= 2 &&
      oliveSpill[i] < 0.06 &&
      distBg[i] >= minInteriorDist
    ) {
      trust[i] = 1.0;
    } else {
      trust[i] = 0.0;
    }
  }

  // Diffuse clean interior fur/skin RGB outward across the entire 18px fur fringe!
  const diffR = new Float32Array(fgR);
  const diffG = new Float32Array(fgG);
  const diffB = new Float32Array(fgB);
  const diffW = new Float32Array(trust);
  const nextR = new Float32Array(n);
  const nextG = new Float32Array(n);
  const nextB = new Float32Array(n);
  const nextW = new Float32Array(n);

  const PASSES = mode === "fur" ? 20 : 10;
  for (let pass = 0; pass < PASSES; pass++) {
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const i = row + x;
        if (diffW[i] >= 0.99) {
          nextR[i] = diffR[i];
          nextG[i] = diffG[i];
          nextB[i] = diffB[i];
          nextW[i] = 1.0;
          continue;
        }
        if (alpha[i] <= 0.002 && distBg[i] === 0) {
          nextW[i] = 0;
          continue;
        }
        let sr = 0, sg = 0, sb = 0, sw = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          const nrow = ny * width;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const ni = nrow + nx;
            const w = diffW[ni] * (dx === 0 || dy === 0 ? 1.0 : 0.7);
            if (w > 0) {
              sr += diffR[ni] * w;
              sg += diffG[ni] * w;
              sb += diffB[ni] * w;
              sw += w;
            }
          }
        }
        if (sw > 0.001) {
          nextR[i] = sr / sw;
          nextG[i] = sg / sw;
          nextB[i] = sb / sw;
          nextW[i] = Math.min(1, sw / 3.2);
        } else {
          nextR[i] = diffR[i];
          nextG[i] = diffG[i];
          nextB[i] = diffB[i];
          nextW[i] = diffW[i];
        }
      }
    }
    diffR.set(nextR);
    diffG.set(nextG);
    diffB.set(nextB);
    diffW.set(nextW);
  }

  // Step 6: Compose final RGBA output — zero green, zero olive, zero magenta!
  const out = new Uint8Array(n * 4);
  let minX = width, minY = height, maxX = 0, maxY = 0;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      const p = i * 4;
      const a = alpha[i];
      if (a <= 0.008) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const spillAmt = Math.max(
        smoothstep(-2, 10, rawExcess[i]),
        oliveSpill[i] * (distBg[i] <= fringeDepth ? 1.0 : 0.35),
      );
      const edgeAmt = 1 - smoothstep(0.55, 0.98, a);
      const rimAmt = mode === "fur" ? 1 - smoothstep(2, 9, distBg[i]) : 0;
      const replaceW = diffW[i] > 0.05 ? Math.max(spillAmt, edgeAmt, rimAmt * 0.85) : 0;

      const r = fgR[i] * (1 - replaceW) + diffR[i] * replaceW;
      const g = fgG[i] * (1 - replaceW) + diffG[i] * replaceW;
      const b = fgB[i] * (1 - replaceW) + diffB[i] * replaceW;

      out[p] = Math.round(clamp(r, 0, 255));
      out[p + 1] = Math.round(clamp(g, 0, 255));
      out[p + 2] = Math.round(clamp(b, 0, 255));
      out[p + 3] = Math.round(clamp(a * 255, 0, 255));

      if (a > 0.25) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  return {
    result: { width, height, data: out },
    bbox: { minX, minY, maxX, maxY },
  };
}

function cropSquare(
  img: ImageDataRGBA,
  cxNorm: number,
  cyNorm: number,
  sizeFrac: number,
  outSize = 128,
): ImageDataRGBA {
  const srcSize = Math.max(16, Math.round(Math.min(img.width, img.height) * sizeFrac));
  const sx0 = clamp(Math.round(img.width * cxNorm - srcSize / 2), 0, img.width - srcSize);
  const sy0 = clamp(Math.round(img.height * cyNorm - srcSize / 2), 0, img.height - srcSize);
  const out = new Uint8Array(outSize * outSize * 4);

  for (let y = 0; y < outSize; y++) {
    const sy = sy0 + (y + 0.5) * (srcSize / outSize) - 0.5;
    const y0 = clamp(Math.floor(sy), 0, img.height - 1);
    const y1 = clamp(y0 + 1, 0, img.height - 1);
    const fy = sy - y0;

    for (let x = 0; x < outSize; x++) {
      const sx = sx0 + (x + 0.5) * (srcSize / outSize) - 0.5;
      const x0 = clamp(Math.floor(sx), 0, img.width - 1);
      const x1 = clamp(x0 + 1, 0, img.width - 1);
      const fx = sx - x0;

      const p00 = (y0 * img.width + x0) * 4;
      const p10 = (y0 * img.width + x1) * 4;
      const p01 = (y1 * img.width + x0) * 4;
      const p11 = (y1 * img.width + x1) * 4;
      const dp = (y * outSize + x) * 4;

      for (let c = 0; c < 4; c++) {
        const v0 = img.data[p00 + c] * (1 - fx) + img.data[p10 + c] * fx;
        const v1 = img.data[p01 + c] * (1 - fx) + img.data[p11 + c] * fx;
        out[dp + c] = Math.round(v0 * (1 - fy) + v1 * fy);
      }
      out[dp + 3] = 255;
    }
  }
  return { width: outSize, height: outSize, data: out };
}

function compositePreview(
  bg: ImageDataRGBA,
  fg: ImageDataRGBA,
  dx: number,
  dy: number,
  scale = 1.0,
): ImageDataRGBA {
  const out = new Uint8Array(bg.data);
  const dw = Math.round(fg.width * scale);
  const dh = Math.round(fg.height * scale);

  // First pass: soft natural drop shadow offset bottom-right (matching top-left sunlight)
  for (let y = 0; y < dh; y++) {
    const by = dy + y + 12;
    if (by < 0 || by >= bg.height) continue;
    const fy = Math.min(fg.height - 1, Math.floor(y / scale));
    for (let x = 0; x < dw; x++) {
      const bx = dx + x + 10;
      if (bx < 0 || bx >= bg.width) continue;
      const fx = Math.min(fg.width - 1, Math.floor(x / scale));
      const a = fg.data[(fy * fg.width + fx) * 4 + 3] / 255;
      if (a <= 0) continue;
      const dp = (by * bg.width + bx) * 4;
      const shade = 1 - a * 0.24;
      out[dp] = Math.round(out[dp] * shade);
      out[dp + 1] = Math.round(out[dp + 1] * shade * 0.99);
      out[dp + 2] = Math.round(out[dp + 2] * shade * 0.97);
    }
  }

  // Second pass: alpha-composite foreground
  for (let y = 0; y < dh; y++) {
    const by = dy + y;
    if (by < 0 || by >= bg.height) continue;
    const fy = Math.min(fg.height - 1, Math.floor(y / scale));
    for (let x = 0; x < dw; x++) {
      const bx = dx + x;
      if (bx < 0 || bx >= bg.width) continue;
      const fx = Math.min(fg.width - 1, Math.floor(x / scale));
      const sp = (fy * fg.width + fx) * 4;
      const a = fg.data[sp + 3] / 255;
      if (a <= 0) continue;
      const dp = (by * bg.width + bx) * 4;
      const inv = 1 - a;
      out[dp] = Math.round(fg.data[sp] * a + out[dp] * inv);
      out[dp + 1] = Math.round(fg.data[sp + 1] * a + out[dp + 1] * inv);
      out[dp + 2] = Math.round(fg.data[sp + 2] * a + out[dp + 2] * inv);
    }
  }
  return { width: bg.width, height: bg.height, data: out };
}

const RAW_DIR = "assets/raw";
const OUT_DIR = "assets/processed";
const SWATCH_DIR = "assets/swatches";

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch {
    return false;
  }
}

async function findRaw(stem: string): Promise<string | null> {
  for (const ext of ["jpg", "jpeg", "png", "webp"]) {
    const p = `${RAW_DIR}/${stem}.${ext}`;
    if (await exists(p)) return p;
  }
  return null;
}

async function main() {
  await Deno.mkdir(OUT_DIR, { recursive: true });
  await Deno.mkdir(SWATCH_DIR, { recursive: true });

  const meta: Record<string, unknown> = {
    stage: { width: 1520, height: 936 },
    coats: {},
  };

  // 1. Cushion background -> exact 1520x936
  const bgPath = await findRaw("cushion_bg");
  let bgImg: ImageDataRGBA | null = null;
  if (bgPath) {
    const src = await probeSize(bgPath);
    const targetAspect = 1520 / 936;
    const srcAspect = src.width / src.height;
    let crop: string | undefined;
    if (Math.abs(srcAspect - targetAspect) > 0.01) {
      if (srcAspect > targetAspect) {
        const cw = Math.round(src.height * targetAspect);
        const cx = Math.round((src.width - cw) / 2);
        crop = `crop=${cw}:${src.height}:${cx}:0`;
      } else {
        const ch = Math.round(src.width / targetAspect);
        const cy = Math.round((src.height - ch) / 2);
        crop = `crop=${src.width}:${ch}:0:${cy}`;
      }
    }
    bgImg = await decodeRGBA(bgPath, 1520, 936, crop);
    await encodeWebP(bgImg, `${OUT_DIR}/cushion_bg.webp`, 91);
    console.log("Processed cushion_bg.webp (1520x936)");
  }

  // 2. Hand sprite
  const handPath = await findRaw("hand_raw");
  if (handPath) {
    const src = await probeSize(handPath);
    const targetH = 900;
    const targetW = Math.round((src.width / src.height) * targetH);
    const handRaw = await decodeRGBA(handPath, targetW, targetH);
    const { result, bbox } = matteChromaGreen(handRaw, {
      skipBottomFlood: true,
      mode: "hand",
    });
    await encodeWebP(result, `${OUT_DIR}/hand.webp`, 92);
    await encodePNG(result, `${OUT_DIR}/hand_preview.png`);
    meta.hand = {
      width: result.width,
      height: result.height,
      bbox,
      palmNorm: {
        x: (bbox.minX + (bbox.maxX - bbox.minX) * 0.52) / result.width,
        y: (bbox.minY + (bbox.maxY - bbox.minY) * 0.30) / result.height,
      },
    };
    console.log(`Processed hand.webp (${result.width}x${result.height}), bbox=`, bbox);
  }

  // 3. All 7 Shiba Inu coats
  const coatFiles: Array<{ id: string; stem: string; swatchCenter: [number, number] }> = [
    { id: "aka", stem: "shiba_aka_raw", swatchCenter: [0.46, 0.48] },
    { id: "kuro", stem: "shiba_kuro_raw", swatchCenter: [0.38, 0.45] },
    { id: "shiro", stem: "shiba_shiro_raw", swatchCenter: [0.48, 0.50] },
    { id: "goma", stem: "shiba_goma_raw", swatchCenter: [0.54, 0.50] },
    { id: "kurogoma", stem: "shiba_kurogoma_raw", swatchCenter: [0.48, 0.48] },
    { id: "cream", stem: "shiba_cream_raw", swatchCenter: [0.48, 0.50] },
    { id: "mofu", stem: "shiba_mofu_raw", swatchCenter: [0.36, 0.46] },
  ];

  const coatsMeta: Record<string, unknown> = {};
  for (const coat of coatFiles) {
    const rawPath = await findRaw(coat.stem);
    if (!rawPath) continue;
    const src = await probeSize(rawPath);
    const targetW = 1280;
    const targetH = Math.round((src.height / src.width) * targetW);
    const shibaRaw = await decodeRGBA(rawPath, targetW, targetH);
    const { result, bbox } = matteChromaGreen(shibaRaw, {
      skipBottomFlood: false,
      mode: "fur",
    });
    await encodeWebP(result, `${OUT_DIR}/shiba_${coat.id}.webp`, 91);

    // Rich fur texture swatch crop
    const cx = (bbox.minX + (bbox.maxX - bbox.minX) * coat.swatchCenter[0]) / result.width;
    const cy = (bbox.minY + (bbox.maxY - bbox.minY) * coat.swatchCenter[1]) / result.height;
    const swatch = cropSquare(result, cx, cy, 0.21, 128);
    await encodeWebP(swatch, `${SWATCH_DIR}/${coat.id}.webp`, 90);

    coatsMeta[coat.id] = {
      width: result.width,
      height: result.height,
      bbox,
    };
    console.log(`Processed shiba_${coat.id}.webp (${result.width}x${result.height}), bbox=`, bbox);

    if (coat.id === "aka" && bgImg) {
      const preview = compositePreview(
        bgImg,
        result,
        Math.round((bgImg.width - result.width * 0.88) / 2) + 18,
        Math.round((bgImg.height - result.height * 0.88) / 2) + 8,
        0.88,
      );
      await encodePNG(preview, `${OUT_DIR}/composite_preview.png`);
    }
  }

  meta.coats = coatsMeta;
  await Deno.writeTextFile("assets/meta.json", JSON.stringify(meta, null, 2));
  console.log("Wrote assets/meta.json");
}

main();
