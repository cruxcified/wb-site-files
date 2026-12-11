// Picture edits for image layers: tone, colour, a three-point curve, sharpening and a vignette.
// They run on the pixels at the size the picture is drawn, so the preview and the 300 ppi export
// get the same edit at their own resolution. The result is cached per layer, so dragging a layer
// around doesn't redo the work; only changing an edit, the crop or the size does.
//
// l.adjust = { exposure (stops), contrast, highlights, shadows, whites, blacks, temp, tint, saturation,
//              curve: { s, m, h } (shadow, midtone and highlight points, -50..50),
//              sharpen (0..200 %), radius (pt), vignette (0..100) }; every value is 0 when untouched.

export const ADJUST_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temp', 'tint', 'saturation', 'sharpen', 'vignette'];

// one-click looks; each sets the whole edit, which can then be fine-tuned
export const LOOKS = {
  none: { name: 'None' },
  moonlit: { name: 'Moonlit', exposure: -.35, contrast: 18, highlights: -10, shadows: -15, blacks: 10, temp: -45, tint: 8, saturation: -35, curve: { s: -6, m: -4, h: 4 }, vignette: 45 },
  noir: { name: 'Noir', contrast: 40, shadows: -20, highlights: 10, saturation: -100, curve: { s: -10, m: 0, h: 10 }, vignette: 35, sharpen: 40 },
  blood: { name: 'Blood moon', exposure: -.2, contrast: 25, shadows: -25, temp: 35, tint: 25, saturation: 10, curve: { s: -8, m: -3, h: 6 }, vignette: 50 },
  cold: { name: 'Cold', contrast: 12, temp: -35, saturation: -15, curve: { s: 0, m: 2, h: 4 } },
  faded: { name: 'Faded print', contrast: -20, blacks: 25, highlights: -15, saturation: -30, temp: 10, curve: { s: 6, m: 2, h: -6 } },
  punch: { name: 'Punchy', contrast: 30, shadows: 10, highlights: -15, saturation: 15, curve: { s: -8, m: 0, h: 8 }, sharpen: 60 },
};
export function look(name, keep = {}) {
  const { name: _, ...v } = LOOKS[name] || {};
  return { ...v, curve: { s: 0, m: 0, h: 0, ...(v.curve || {}) }, radius: keep.radius ?? 1, look: name };
}

export const hasAdjust = l => {
  const a = l.adjust; if (!a) return false;
  return ADJUST_KEYS.some(k => +a[k]) || !!(a.curve && (+a.curve.s || +a.curve.m || +a.curve.h));
};

// the curve alone, 0..1 in and out, through (0,0), the three points, and (1,1); used for the drawing too
export function curveFn(c = {}) {
  const ys = [0, .25 + (+c.s || 0) / 200, .5 + (+c.m || 0) / 200, .75 + (+c.h || 0) / 200, 1];
  // monotone cubic (Fritsch–Carlson) so the curve never doubles back
  const n = 5, xs = [0, .25, .5, .75, 1], d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / .25);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (!d[i]) { m[i] = m[i + 1] = 0; continue }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i] }
  }
  return x => {
    const i = Math.min(3, Math.max(0, Math.floor(x / .25))), h = .25, t = (x - xs[i]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

const clamp = x => x < 0 ? 0 : x > 1 ? 1 : x;
// tone for one value 0..1: exposure, black and white points, contrast, shadows and highlights, then the curve
function toneFn(a) {
  const ev = 2 ** (+a.exposure || 0), k = 1 + (+a.contrast || 0) / 100 * (a.contrast > 0 ? 1.2 : .8);
  const lo = (+a.blacks || 0) / 100 * .18, hi = 1 + (+a.whites || 0) / 100 * .18;
  const S = (+a.shadows || 0) / 100 * .45, H = (+a.highlights || 0) / 100 * .45, curve = curveFn(a.curve);
  return x => {
    x = clamp(x * ev);
    x = lo + x * (hi - lo);                  // blacks lift or crush the floor, whites the ceiling
    x = .5 + (x - .5) * k;                   // contrast round the middle
    x = clamp(x);
    const w = x * (1 - x);
    x += S * w * (1 - x) * 6.75 + H * w * x * 6.75; // peaks at a third and two thirds
    return clamp(curve(clamp(x)));
  };
}
function luts(a) {
  const tone = toneFn(a), t = (+a.temp || 0) / 100, g = (+a.tint || 0) / 100;
  // warmth pushes red up and blue down; tint pushes green down (magenta) or up
  const mul = [1 + t * .18 + g * .05, 1 - g * .14, 1 - t * .18 + g * .05];
  return mul.map(mu => { const L = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) L[v] = Math.round(tone(v / 255 * mu) * 255); return L });
}

// box blur, three passes ≈ a gaussian; used for the unsharp mask
function blur(src, w, h, r) {
  r = Math.max(1, Math.round(r));
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const pass = (from, to, horiz) => {
    const len = horiz ? w : h, lines = horiz ? h : w, step = horiz ? 1 : w, span = 2 * r + 1;
    for (let line = 0; line < lines; line++) {
      const base = horiz ? line * w : line;
      let acc = from[base] * (r + 1);
      for (let i = 1; i <= r; i++) acc += from[base + Math.min(len - 1, i) * step];
      for (let i = 0; i < len; i++) {
        to[base + i * step] = acc / span;
        acc += from[base + Math.min(len - 1, i + r + 1) * step] - from[base + Math.max(0, i - r) * step];
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, b, true); pass(b, a, false) }
  return a;
}

const cache = new Map(); // layer id -> { key, canvas }
let tainted = false;
export const cantRead = () => tainted; // true once a picture couldn't be read back (another server without CORS)

// The cropped picture at w × h pixels with the layer's edits applied, as a canvas; or null when
// there's nothing to do. ppi turns the sharpening radius, given in points, into pixels.
export function adjusted(img, l, crop, w, h, ppi) {
  if (!hasAdjust(l)) { cache.delete(l.id); return null }
  const cap = 6000 / Math.max(w, h, 6000); // keep a huge layer from exhausting memory
  w = Math.max(1, Math.round(w * cap)); h = Math.max(1, Math.round(h * cap));
  const a = l.adjust, key = [img.src, w, h, crop.x0, crop.y0, crop.x1, crop.y1, JSON.stringify(a)].join('|');
  const hit = cache.get(l.id);
  if (hit?.key === key) return hit.canvas;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  const nw = img.naturalWidth, nh = img.naturalHeight;
  x.drawImage(img, crop.x0 * nw, crop.y0 * nh, (crop.x1 - crop.x0) * nw, (crop.y1 - crop.y0) * nh, 0, 0, w, h);
  let data;
  try { data = x.getImageData(0, 0, w, h) } catch {
    // the browser won't hand back this picture's pixels; show it unedited rather than not at all
    tainted = true; cache.set(l.id, { key, canvas: c }); return c;
  }
  const px = data.data, [R, G, B] = luts(a), sat = 1 + (+a.saturation || 0) / 100;
  for (let i = 0; i < px.length; i += 4) {
    let r = R[px[i]], g = G[px[i + 1]], b = B[px[i + 2]];
    if (sat !== 1) { const y = .299 * r + .587 * g + .114 * b; r = y + (r - y) * sat; g = y + (g - y) * sat; b = y + (b - y) * sat }
    px[i] = r; px[i + 1] = g; px[i + 2] = b;
  }
  const amt = (+a.sharpen || 0) / 100;
  if (amt > 0) {
    // unsharp mask on brightness only, so edges get crisper without colour fringes
    const n = w * h, lum = new Float32Array(n);
    for (let i = 0, j = 0; j < n; i += 4, j++) lum[j] = .299 * px[i] + .587 * px[i + 1] + .114 * px[i + 2];
    const soft = blur(lum, w, h, ((+a.radius || 1) / 72) * ppi * cap / 1.7);
    for (let i = 0, j = 0; j < n; i += 4, j++) {
      const d = lum[j] - soft[j];
      if (d > 2 || d < -2) { const add = d * amt; px[i] += add; px[i + 1] += add; px[i + 2] += add }
    }
  }
  x.putImageData(data, 0, 0);
  const v = (+a.vignette || 0) / 100;
  if (v > 0) {
    const grad = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .25, w / 2, h / 2, Math.hypot(w, h) / 2);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, `rgba(0,0,0,${Math.min(.92, v * .9)})`);
    x.globalCompositeOperation = 'source-atop'; x.fillStyle = grad; x.fillRect(0, 0, w, h);
  }
  cache.set(l.id, { key, canvas: c });
  return c;
}
