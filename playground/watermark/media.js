import { photoTime } from './live-photo.js';

export const loadMedia = () => import('../../node_modules/mediabunny/dist/bundles/mediabunny.min.mjs');
export const isMovie = file => /\.(mov|mp4)$/i.test(file.name) || file.type.startsWith('video/');

export async function unpack(file) {
  // Filter before inflating. Ignore Finder sidecars and unrelated files.
  const { unzipSync } = await import('../../node_modules/fflate/esm/browser.js');
  let total = 0;
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter({ name, originalSize }) {
      if (/(^|\/)(__MACOSX\/|\.)/.test(name) || !/\.(jpe?g|heic|heif|mov|mp4)$/i.test(name)) return false;
      total += originalSize;
      if (total > 256 * 1024 * 1024) throw new Error('Archive too large');
      return true;
    },
  });
  return Object.entries(entries).map(([path, bytes]) => {
    const name = path.split('/').at(-1);
    const type = /\.mov$/i.test(name) ? 'video/quicktime' : /\.mp4$/i.test(name) ? 'video/mp4'
      : /\.hei[cf]$/i.test(name) ? 'image/heic' : 'image/jpeg';
    return new File([bytes], name, { type });
  });
}

export async function movieInput(file) {
  const { Input, BlobSource, QTFF, MP4 } = await loadMedia();
  return new Input({ source: new BlobSource(file), formats: [QTFF, MP4] });
}

export async function inspectMovie(file) {
  const input = await movieInput(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('Missing video track');
    const duration = await track.getDurationFromMetadata() ?? await track.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('Missing video duration');
    const tags = await input.getMetadataTags();
    const id = tags.raw?.['com.apple.quicktime.content.identifier'];
    const time = photoTime(await file.arrayBuffer()) ?? duration / 2;
    return { file, duration, time, id: typeof id === 'string' ? id.toLowerCase() : null };
  } finally {
    input.dispose();
  }
}
