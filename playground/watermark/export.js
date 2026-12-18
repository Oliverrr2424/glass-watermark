import { pairedJpeg, pairedMovie } from './live-photo.js';
import { loadMedia, movieInput } from './media.js';
import { LOOP_SECONDS } from './weather.js';

export const COVER_TIME = 1.5;

function resize(canvas, width, height, maxSide) {
  const factor = Math.min(1, maxSide / Math.max(width, height));
  canvas.width = Math.max(2, Math.round(width * factor / 2) * 2);
  canvas.height = Math.max(2, Math.round(height * factor / 2) * 2);
}

async function transcode(output, clip, stamp, progress) {
  const { Conversion, QUALITY_HIGH } = await loadMedia();
  const input = await movieInput(clip.file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  try {
    const conversion = await Conversion.init({
      input, output, tracks: 'primary', tags: {},
      video: {
        codec: 'avc', quality: QUALITY_HIGH, allowTransformationMetadata: false,
        process(sample) {
          if (canvas.width !== sample.displayWidth || canvas.height !== sample.displayHeight) {
            canvas.width = sample.displayWidth;
            canvas.height = sample.displayHeight;
          }
          sample.draw(ctx, 0, 0);
          stamp(ctx, sample.timestamp);
          return canvas;
        },
      },
    });
    const tracks = conversion.utilizedTracks;
    if (!conversion.isValid || !tracks.some(t => t.isVideoTrack())) throw new Error('Video codec unavailable');
    if (await input.getPrimaryAudioTrack() && !tracks.some(t => t.isAudioTrack())) {
      throw new Error('Audio codec unavailable');
    }
    conversion.onProgress = progress;
    await conversion.execute();
  } finally {
    input.dispose();
    canvas.width = canvas.height = 0;
  }
}

// A still with animated weather can itself become a three-second Live Photo.
async function animate(output, photo, stamp, progress) {
  const { CanvasSource, QUALITY_HIGH } = await loadMedia();
  const canvas = document.createElement('canvas');
  resize(canvas, photo.width, photo.height, 1920);
  const ctx = canvas.getContext('2d');
  const source = new CanvasSource(canvas, { codec: 'avc', quality: QUALITY_HIGH });
  output.addVideoTrack(source, { frameRate: 30 });
  await output.start();
  try {
    for (let i = 0; i < 90; i++) {
      ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
      stamp(ctx, i / 30);
      await source.add(i / 30, 1 / 30);
      progress((i + 1) / 90);
    }
    await output.finalize();
  } catch (error) {
    await output.cancel();
    throw error;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function liveResources(jpeg, photo, clip, stamp, progress) {
  const { Output, BufferTarget, MovOutputFormat } = await loadMedia();
  const output = new Output({ format: new MovOutputFormat({ fastStart: false }), target: new BufferTarget() });
  if (clip) await transcode(output, clip, stamp, progress);
  else await animate(output, photo, stamp, progress);
  const id = crypto.randomUUID().toUpperCase();
  const movie = pairedMovie(output.target.buffer, id, clip?.time ?? COVER_TIME);
  return { still: pairedJpeg(jpeg, id), movie };
}

export async function exportPair(jpeg, photo, clip, name, stamp, progress) {
  const { zipSync } = await import('../../node_modules/fflate/esm/browser.js');
  const { still, movie } = await liveResources(jpeg, photo, clip, stamp, progress);
  const archive = zipSync({
    [name + '.jpg']: new Uint8Array(await still.arrayBuffer()),
    [name + '.mov']: new Uint8Array(await movie.arrayBuffer()),
  }, { level: 0 });
  return new Blob([archive], { type: 'application/zip' });
}

export async function exportGif(photo, clip, stamp, progress) {
  const { GIFEncoder, quantize, applyPalette } = await import('../../node_modules/gifenc/dist/gifenc.esm.js');
  const gif = GIFEncoder();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const duration = clip?.duration ?? LOOP_SECONDS;
  const frameCount = Math.ceil(duration * 15);
  const times = Array.from({ length: frameCount }, (_, i) => i * duration / frameCount);
  const input = clip && await movieInput(clip.file);
  try {
    let frames;
    if (input) {
      const { CanvasSink } = await loadMedia();
      const track = await input.getPrimaryVideoTrack();
      const start = Math.max(0, await track.getFirstTimestamp());
      const sink = new CanvasSink(track, { poolSize: 2 });
      frames = sink.canvasesAtTimestamps(times.map(t => t + start));
    }
    let palette, previous;
    for (const [i, time] of times.entries()) {
      const image = frames ? (await frames.next()).value?.canvas : photo;
      if (!image) throw new Error('Missing animation frame');
      if (!i) resize(canvas, image.width, image.height, clip ? 960 : 1280);
      const { width, height } = canvas;
      ctx.drawImage(image, 0, 0, width, height);
      stamp(ctx, time);
      const { data } = ctx.getImageData(0, 0, width, height);
      // A fixed palette avoids flicker in static areas as the weather moves.
      if (!palette || clip) palette = [...quantize(data, 252), [255, 255, 255], [213, 234, 249], [15, 18, 22]];
      const indices = applyPalette(data, palette);
      // With a still background only the weather needs to be encoded again.
      // Keep the previous canvas (disposal 1) and skip unchanged pixels.
      const delta = Boolean(previous);
      if (delta) {
        for (let n = 0; n < indices.length; n++) {
          if (indices[n] === previous[n]) indices[n] = palette.length;
          else previous[n] = indices[n];
        }
      } else if (!clip) previous = indices;
      const delay = 10 * (Math.round((times[i + 1] ?? duration) * 100) - Math.round(time * 100));
      gif.writeFrame(indices, width, height, {
        palette: delta ? null : [...palette, [0, 0, 0]], delay, repeat: 0,
        transparent: delta, transparentIndex: palette.length, dispose: 1,
      });
      progress((i + 1) / frameCount);
      if (i % 3 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    gif.finish();
    return new Blob([gif.bytes()], { type: 'image/gif' });
  } finally {
    input?.dispose();
    canvas.width = canvas.height = 0;
  }
}
