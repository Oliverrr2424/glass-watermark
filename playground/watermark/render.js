import { LiquidGlassWebGLV2, getDefaultMaterialV2 } from '../../src/v2.js';
import { paintWeather } from './weather.js';

export const watermarkMaterial = Object.freeze({
  ...getDefaultMaterialV2(), refraction: 71, edgeReach: 0.19, edgeWidth: 0.39,
});

const font = '-apple-system, BlinkMacSystemFont, system-ui, sans-serif';

// Measure in a common coordinate system so the still and lower-resolution
// movie have the same footprint, even when their pixel sizes differ.
function layout(ctx, { model, details }) {
  ctx.font = '600 25px ' + font;
  const modelWidth = ctx.measureText(model).width;
  ctx.font = '500 14px ' + font;
  const detailWidth = Math.max(0, ...details.map(line => ctx.measureText(line).width));
  const gap = model && details.length ? 26 : 0;
  const pad = details.length > 1 ? 36 : 30;
  const height = details.length > 1 ? 76 : 61;
  const width = Math.max(height * 1.65, pad * 2 + modelWidth + gap + detailWidth);
  return { width, height, modelWidth, gap, start: (width - modelWidth - gap - detailWidth) / 2 };
}

// Refract only a padded crop around the pill. A full-resolution phone photo
// needn't occupy the renderer's entire texture pyramid on every frame.
export function createStamp() {
  const crop = document.createElement('canvas');
  const surface = document.createElement('canvas');
  const probe = document.createElement('canvas');
  probe.width = 12;
  probe.height = 2;
  const sample = probe.getContext('2d', { willReadFrequently: true });
  const glass = new LiquidGlassWebGLV2(surface, {
    autoResize: false, autoStart: false, compositeMode: 'overlay',
    material: watermarkMaterial,
  });
  function stamp(ctx, text, position, weather = 'none', time = 0) {
    if (!text) return;
    const { width, height } = ctx.canvas;
    const short = Math.min(width, height);
    const margin = short * 0.04;
    ctx.save();
    const box = layout(ctx, text);
    const scale = Math.min(short / 1000, (width - 2 * margin) / box.width);
    const w = box.width * scale;
    const h = box.height * scale;
    const left = margin + (width - 2 * margin - w) * position;
    const top = height - margin - h;
    const x = Math.max(0, Math.floor(left - h));
    const y = Math.max(0, Math.floor(top - h));
    const cw = Math.min(width - x, Math.ceil(w + 2 * h));
    const ch = height - y;
    if (crop.width !== cw || crop.height !== ch || !glass.elements.length) {
      crop.width = surface.width = cw;
      crop.height = surface.height = ch;
      glass.setBackdrop(crop, { update: 'live', autoStart: false, shouldRender: false });
    }
    crop.getContext('2d').drawImage(ctx.canvas, x, y, cw, ch, 0, 0, cw, ch);
    glass.setElements([{ shape: 'pill', x: left - x, y: top - y, w, h, tintTone: 'light' }], false);
    glass.render({ dpr: 1 });
    if (glass.contextLost) throw new Error('WebGL context lost');
    ctx.drawImage(surface, x, y);

    // Adjust ink, never the glass. Sample the photo behind each text column.
    sample.drawImage(crop, left - x, top - y + h * 0.23, w, h * 0.54, 0, 0, 12, 2);
    const pixels = sample.getImageData(0, 0, 12, 2).data;
    function ink(from, to) {
      let luma = 0, count = 0;
      for (let i = 0; i < 24; i++) {
        const u = (i % 12 + 0.5) * box.width / 12;
        if (u < from || u > to) continue;
        luma += pixels[i * 4] * 0.21 + pixels[i * 4 + 1] * 0.72 + pixels[i * 4 + 2] * 0.07;
        count++;
      }
      const dark = luma > count * 146;
      ctx.fillStyle = dark ? '#111419' : '#fff';
      ctx.shadowColor = dark ? 'rgba(255,255,255,.8)' : 'rgba(0,0,0,.85)';
      ctx.shadowBlur = 3.5 * scale;
    }
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    paintWeather(ctx, box.width, box.height, weather, time);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const middle = box.height / 2;
    const right = box.start + box.modelWidth + box.gap;
    if (text.model) {
      ink(0, right);
      ctx.font = '600 25px ' + font;
      ctx.fillText(text.model, box.start, middle);
    }
    if (text.details.length) {
      ink(right, box.width);
      ctx.font = '500 14px ' + font;
      text.details.forEach((line, i) => {
        ctx.fillText(line, right, middle + (i - (text.details.length - 1) / 2) * 22);
      });
    }
    ctx.restore();
    return { left, top, w, h };
  }
  return stamp;
}
