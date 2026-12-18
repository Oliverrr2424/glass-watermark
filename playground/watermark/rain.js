// The simulation is evaluated at the requested media time. A drop's path,
// the beads it collects and the wake it leaves are independent of frame rate.
const fract = x => x - Math.floor(x);
const rand = i => fract(Math.sin(i * 78.233 + 18.7) * 43758.5453);
const clamp = x => Math.max(0, Math.min(1, x));
const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x));

function makePane(width, height) {
  const radius = height / 2;
  const rim = x => radius - Math.sqrt(radius ** 2 - Math.max(0, radius - x, x - width + radius) ** 2);
  const beads = [];
  const paths = [];
  // A few heavy drops, many more fine pinned ones. Give each runnel its
  // own collection area, irregular centre line and release time.
  const count = Math.max(3, Math.round(width / 47));
  for (let i = 0; i < count; i++) {
    const seed = i * 41 + 19;
    const x = radius * 0.5 + (width - radius) * (i + 0.14 + rand(seed) * 0.72) / count;
    const y = rim(x) + 2 + rand(seed + 1) ** 3 * height * 0.46;
    const bottom = height - rim(x);
    const size = 4.4 + 4.8 * rand(seed + 2);
    const bend = 1.5 + rand(seed + 3) * 3.6;
    const line = d => x + bend * Math.sin(d * 0.075 + seed) + 0.87 * Math.sin(d * 0.23 + seed);
    paths.push({
      y, bottom, size, line, seed,
      hitch: 0.26 + rand(seed + 7) * 0.48,
      delay: (i * 0.618 + rand(seed + 4) * 0.19) % 1,
      release: 0.24 + 0.19 * rand(seed + 5),
      speed: 0.17 + 0.19 * rand(seed + 6),
    });
  }
  for (let i = 0; i < width * height / 139; i++) {
    const seed = i * 13 + 703;
    const x = 2 + (width - 4) * rand(seed);
    const edge = rim(x);
    const v = rand(seed + 1);
    const y = edge + (height - 2 * edge) * (i % 5 ? v : v ** 4);
    const size = 0.55 + 3.95 * rand(seed + 2) ** 4.5;
    const path = paths.find(p => y >= p.y && Math.abs(p.line(y - p.y) - x) < p.size * 0.85 + size);
    beads.push({ x, y, size, path, seed });
  }
  return { paths, beads };
}

// A height field lets two touching caps share a curved surface. Use the
// same shape for condensation, a travelling drop and its thinning tail.
function cap(field, stride, scale, x, y, radius, aspect, lean, seed) {
  if (radius * scale < 0.5) return;
  const rx = radius * scale;
  const ry = rx * aspect;
  const cx = x * scale;
  const cy = (y + 12) * scale;
  const start = Math.max(1, Math.floor(cy - ry));
  const end = Math.min(field.length / stride - 2, Math.ceil(cy + ry));
  const asymmetry = Math.sin(seed) * 0.12;
  for (let row = start; row <= end; row++) {
    const v = (row - cy) / ry;
    const span = rx * (1 + v * (aspect > 1.2 ? 0.27 : asymmetry) + 0.046 * Math.sin(v * 7 + seed));
    const center = cx + rx * (lean * v + asymmetry * v * v);
    const half = Math.sqrt(Math.max(0, 1 - v * v)) * span;
    const first = Math.max(1, Math.ceil(center - half));
    const last = Math.min(stride - 2, Math.floor(center + half));
    for (let col = first; col <= last; col++) {
      const u = (col - center) / span;
      const h = rx * (Math.sqrt(Math.max(0, 1.09 - u * u - v * v)) - 0.3);
      const p = row * stride + col;
      const old = field[p];
      field[p] = Math.max(old, h) + Math.min(old, h) * 0.18;
    }
  }
}

function deposit(pane, field, stride, scale, phase) {
  const put = (...args) => cap(field, stride, scale, ...args);
  field.fill(0);
  for (const p of pane.paths) {
    const age = fract(phase + p.delay);
    const slide = clamp((age - p.release) / p.speed);
    const travel = p.bottom - p.y;
    // Surface tension pins the contact line until enough water gathers.
    // A local hitch interrupts the acceleration part-way down the pane.
    const t = p.hitch;
    const distance = travel * (t * smooth(slide / (t + 0.05))
      + (1 - t) * smooth((slide - t) / (1 - t)));
    p.age = age;
    p.distance = distance;
    p.volume = 0;
  }
  for (const b of pane.beads) {
    const { x, y, size, path, seed } = b;
    const age = fract(phase + rand(seed + 7));
    let amount = 0.72 + 0.28 * smooth(age * 8) * (1 - smooth((age - 0.45) / 0.55));
    if (path) {
      const passed = path.distance - (y - path.y);
      const collected = smooth((passed + size * 2) / (size * 3));
      path.volume += collected * size ** 3;
      amount *= 1 - collected * (1 - smooth((path.age - 0.74) / 0.26));
    }
    put(x, y, size * amount, 0.76 + rand(seed + 3) * 0.46, 0.21 * Math.sin(seed), seed);
  }
  for (const p of pane.paths) {
    const { age, distance, line, y, size, release, speed, seed } = p;
    const slide = clamp((age - release) / speed);
    const exit = clamp((age - release - speed - 0.038) / 0.084);
    const growth = smooth(age / release);
    const radius = Math.cbrt((size * (0.46 + 0.54 * growth)) ** 3 + p.volume);
    const x = line(distance);
    const cy = y + distance + exit * exit * 46;
    const velocity = Math.sin(Math.PI * (slide < p.hitch
      ? slide / p.hitch : (slide - p.hitch) / (1 - p.hitch))) ** 2;
    // A smaller neighbouring drop joins the pinned head before release.
    const join = smooth((age / release - 0.48) * 2.1);
    put(x + size * (1.23 - join), y + 1, size * 0.49 * smooth(age * 12) * (1 - join),
      0.86, 0.08, seed + 1);
    const fade = smooth(age * 36) * (1 - smooth(exit));
    put(x, cy, radius * fade, 0.91 + 0.68 * velocity + 0.87 * exit, 0.13 * Math.sin(distance / 9), seed);
    // Thin film breaks up into smaller droplets behind the moving head.
    const drying = 1 - smooth((age - release - speed) / (1 - release - speed));
    for (let d = 0; d < distance; d += 1.55) {
      const neck = Math.exp((d - distance) / (size * 2.2));
      const residue = 0.067 + rand(seed + d) ** 6 * 0.25;
      const wet = size * (residue + (0.48 - residue) * neck * (1 - exit)) * drying;
      put(line(d), y + d, wet, 1.55, 0, seed + d);
    }
  }
}

// Finite differences give the surface normal. Trace a ray through water
// (n = 1.333) to a downsampled copy of the actual scene. Convex drops invert
// distant features. Grazing rays pick up progressively more reflection.
function shade(field, stride, rgba, scene, scale, originX, originY, imageWidth, imageHeight) {
  const eta = 1 / 1.333;
  const shadowOffset = Math.round(1.2 * scale) * stride;
  rgba.fill(0);
  for (let i = stride; i < field.length - stride; i++) {
    const h = field[i];
    if (!h) {
      const above = i >= shadowOffset ? field[i - shadowOffset] : 0;
      if (above > 0) rgba[i * 4 + 3] = Math.min(65, above * 34 / scale);
      continue;
    }
    const dx = (field[i - 1] - field[i + 1]) * 0.5;
    const dy = (field[i - stride] - field[i + stride]) * 0.5;
    const nz = 1 / Math.sqrt(1 + dx * dx + dy * dy);
    const nx = dx * nz, ny = dy * nz;
    const bend = Math.sqrt(1 - eta * eta * (1 - nz * nz)) - eta * nz;
    const reach = bend / (eta + bend * nz);
    const u = (originX + i % stride) / imageWidth;
    const v = (originY + Math.floor(i / stride)) / imageHeight;
    const tx = clamp(u * 0.58 + 0.21 - nx * reach * 1.67);
    const ty = clamp(v * 0.34 + 0.34 - ny * reach * 2.45);
    const offset = (Math.round(ty * 127) * 192 + Math.round(tx * 191)) * 4;
    const facing = Math.max(0, -nx * 0.32 - ny * 0.60 + nz * 0.73);
    const specular = Math.pow(facing, 86) * 214 + Math.pow(facing, 16) * 29;
    const fresnel = 0.02 + 0.98 * (1 - nz) ** 5;
    const rim = smooth(h / (1.35 * scale));
    const focus = smooth((ny - 0.21) * 3.4) * (1 - smooth((ny - 0.6) * 3.5));
    const light = 0.43 + 0.5 * rim + 0.24 * focus - 0.26 * Math.max(0, -ny);
    const gloss = specular + 33 * focus + fresnel * 235;
    for (let c = 0; c < 3; c++) {
      const channel = scene[offset + c] * light * (1 - fresnel) + gloss;
      rgba[i * 4 + c] = channel < 210 ? channel : 255 - 45 / (1 + (channel - 210) / 55);
    }
    rgba[i * 4 + 3] = Math.round(247 * smooth(h * 1.35));
  }
}

// Very short exposure traces, terminating at the instant the corresponding
// drop lands. The soft edges keep distant rain out of focus behind the pane.
function arrivals(ctx, pane, phase) {
  for (const { seed, y: hit, line, delay } of pane.paths) {
    const remaining = 1 - fract(phase + delay);
    if (remaining > 0.051) continue;
    const y = hit - remaining * 3200;
    const x = line(0) + remaining * 340;
    const length = 21 + rand(seed + 14) * 26;
    const trace = ctx.createLinearGradient(x, y, x, y - length);
    trace.addColorStop(0, 'rgba(230,244,254,0)');
    trace.addColorStop(0.25, 'rgba(230,244,254,.35)');
    trace.addColorStop(1, 'rgba(230,244,254,0)');
    ctx.lineWidth = 0.8 + rand(seed) * 0.85;
    ctx.globalAlpha = 1 - smooth(remaining * 22);
    ctx.strokeStyle = trace;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + length * 0.106, y - length);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

let cache;
export function rain(ctx, width, height, phase) {
  const transform = ctx.getTransform();
  const scale = Math.max(2, Math.min(4, Math.ceil(transform.a * 1.45)));
  const stride = Math.ceil(width * scale);
  const rows = Math.ceil((height + 52) * scale);
  if (!cache || cache.width !== width || cache.height !== height || cache.scale !== scale) {
    const layer = document.createElement('canvas');
    layer.width = stride;
    layer.height = rows;
    const env = document.createElement('canvas');
    env.width = 192;
    env.height = 128;
    cache = { width, height, scale, pane: makePane(width, height), layer,
      image: new ImageData(stride, rows), field: new Float32Array(stride * rows),
      probe: env.getContext('2d', { willReadFrequently: true }) };
  }
  const { pane, layer, image, field, probe } = cache;
  const ratio = scale / transform.a;
  probe.globalCompositeOperation = 'copy';
  probe.drawImage(ctx.canvas, 0, 0, 192, 128);
  const scene = probe.getImageData(0, 0, 192, 128).data;
  deposit(pane, field, stride, scale, phase);
  shade(field, stride, image.data, scene, scale, transform.e * ratio, transform.f * ratio - 12 * scale,
    ctx.canvas.width * ratio, ctx.canvas.height * ratio);
  layer.getContext('2d').putImageData(image, 0, 0);
  arrivals(ctx, pane, phase);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(layer, 0, -12, stride / scale, rows / scale);
}
