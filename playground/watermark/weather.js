import { rain } from './rain.js';

// All weather is a function of media time, independent of playback speed.
export const LOOP_SECONDS = 4;
const tau = 2 * Math.PI;
const clamp = x => Math.max(0, Math.min(1, x));
const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
const fract = x => x - Math.floor(x);
const noise = i => fract(Math.sin(i * 78.233 + 18.7) * 43758.5453);

function rim(x, width, radius) {
  const dx = Math.max(0, radius - x, x - width + radius);
  return radius - Math.sqrt(Math.max(0, radius * radius - dx * dx));
}

// Irregular in-focus clusters and softer flakes either side of the focal
// plane. Pre-render the kernels once instead of blurring each flake per frame.
function makeFlakes() {
  return Array.from({ length: 12 }, (_, i) => {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 48;
    const c = tile.getContext('2d');
    const blur = i < 4 ? 1.4 : i < 8 ? 4 : 8;
    for (let j = 0; j < 9; j++) {
      const x = 24 + (noise(i * 12 + j) - 0.5) * 14;
      const y = 24 + (noise(81 + i * 12 + j) - 0.5) * 11;
      const size = blur + 3 + noise(j + i) * 6;
      const color = c.createRadialGradient(x, y, 0, x, y, size);
      color.addColorStop(0, 'rgba(255,255,255,.95)');
      color.addColorStop(0.45, i < 4 ? 'rgba(247,251,255,.81)' : 'rgba(241,249,255,.37)');
      color.addColorStop(1, 'rgba(226,242,255,0)');
      c.fillStyle = color;
      c.fillRect(0, 0, 48, 48);
    }
    return tile;
  });
}

let flakes;
function snow(ctx, width, r, t) {
  flakes ??= makeFlakes();
  // The cap stays put across media times. Unequal clumps break up its
  // silhouette at several scales, with less snow on the sloping ends.
  const depth = x => {
    const edge = smooth(Math.min(x, width - x) / (r * 0.88));
    const clump = x / 13;
    const i = Math.floor(clump);
    const drift = noise(i) + (noise(i + 1) - noise(i)) * smooth(clump - i);
    return edge * (2.3 + 3.1 * drift + 0.95 * Math.sin(x / 23)
      + 0.83 * Math.sin(x / 5.3) + 0.55 * Math.cos(x / 2.3));
  };
  const crest = x => rim(x, width, r) - depth(x);
  const count = Math.ceil(width / 4.3);
  for (let i = 0; i < count; i++) {
    const x = 2 + noise(i) * (width - 4);
    const layer = i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0;
    const fall = fract(t * (1 + (i % 3)) / LOOP_SECONDS + noise(i + 760));
    const distance = (1 - fall) * (115 + 90 * noise(i + 300));
    const drift = Math.sin(fall * 7 + i) * 14 + 16 + 7 * Math.sin(t * tau / LOOP_SECONDS + x / 100);
    const size = 3.1 + noise(i + 42) ** 2 * 7.3 + layer * 2.2;
    ctx.globalAlpha = smooth(fall * 1.85) * (0.59 + 0.41 * noise(i + 33)) * (1 - layer * 0.23);
    ctx.save();
    ctx.translate(x - drift * (1 - fall), crest(x) - distance);
    ctx.rotate(fall * (3 + noise(i) * 6) + i);
    ctx.drawImage(flakes[layer * 4 + i % 4], -size / 2, -size / 2, size, size);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  const bank = new Path2D();
  const inset = r * 0.13;
  bank.moveTo(inset, crest(inset));
  for (let x = inset; x < width - inset; x += 1.4) {
    bank.lineTo(x, crest(x) - noise(x) * 1.8);
  }
  const base = x => rim(x, width, r) + 2 + 1.35 * Math.sin(x / 12) + noise(x) * 1.65;
  for (let x = width - inset; x >= inset; x -= 1.6) bank.lineTo(x, base(x));
  bank.closePath();
  const fill = ctx.createLinearGradient(0, -6, 0, 6);
  fill.addColorStop(0, '#fafdff');
  fill.addColorStop(0.52, '#e8f3fa');
  fill.addColorStop(1, '#a2bcd1');
  ctx.shadowColor = 'rgba(23,51,83,.42)';
  ctx.shadowBlur = ctx.getTransform().a * 4;
  ctx.shadowOffsetY = ctx.getTransform().a * 2;
  ctx.fillStyle = fill;
  ctx.fill(bank);
  ctx.shadowColor = 'transparent';
  // Scatter grains through the depth of the bank. The upper facets catch
  // light and the compacted underside picks up the colour of the glass.
  for (let i = 0; i < count * 5; i++) {
    const x = inset + noise(i + 1) * (width - inset * 2);
    const v = noise(i + 199) ** 1.65;
    const y = crest(x) * (1 - v) + base(x) * v;
    const size = 1.1 + noise(i + 171) ** 2 * Math.min(8.4, depth(x) * 1.1);
    ctx.globalAlpha = (0.25 + 0.72 * noise(i + 117)) * (1 - v * 0.65);
    ctx.drawImage(flakes[i % 4], x - size * 0.6, y - size * 0.5, size * 1.2, size);
  }
}

export function paintWeather(ctx, width, height, weather, seconds) {
  if (weather === 'none') return;
  ctx.save();
  const t = seconds % LOOP_SECONDS;
  if (weather === 'snow') snow(ctx, width, height / 2, t);
  if (weather === 'rain') rain(ctx, width, height, t / LOOP_SECONDS);
  ctx.restore();
}
