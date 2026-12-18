import { initPreferences, onLanguageChange, t } from '../i18n.js';
import { photoFields, watermarkText } from './metadata.js';
import { createStamp } from './render.js';
import { hasPhotos, saveToPhotos } from './photos.js';
import { COVER_TIME, exportGif, exportPair, liveResources } from './export.js';
import { photoId } from './live-photo.js';
import { unpack, inspectMovie, isMovie } from './media.js';

const $ = id => document.getElementById(id);
const preview = $('preview');
const detail = document.createElement('canvas');
const video = document.createElement('video');
video.playsInline = true;
video.preload = 'metadata';
const fields = {};
let photo, clip, assetId, filename, stamp, frame;
let weather = 'none';
let weatherStart = 0;

let position = 0.5;
let message = '';

function status(key = '', vars) {
  message = key;
  $('status').textContent = key ? t('watermark.' + key, vars) : '';
}

function localize() {
  document.title = t('watermark.title') + ' · Liquid Glass';
  if (hasPhotos) {
    document.querySelector('[data-i18n="watermark.hint"]').textContent = t('watermark.photosHint');
    $('pair').textContent = t('watermark.photosLive');
    $('pairHint').textContent = t('watermark.photosCopy');
  }
  $('attach').textContent = t(clip ? 'watermark.replace' : 'watermark.attach');
  $('filename').textContent = filename || t('watermark.sample');
  for (const { text } of Object.values(fields)) text.placeholder = t('watermark.missing');
  if (message !== 'progress') status(message);
}

function selectedText() {
  const values = {};
  for (const [key, { check, text }] of Object.entries(fields)) {
    if (check.checked) values[key] = text.value.trim();
  }
  return watermarkText(values);
}

function draw(source, canvas, maxSide, text, time) {
  const width = source.videoWidth || source.naturalWidth || source.width;
  const height = source.videoHeight || source.naturalHeight || source.height;
  const ratio = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.max(1, Math.round(width * ratio));
  const h = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas size unsupported');
  ctx.drawImage(source, 0, 0, w, h);
  return stamp(ctx, text, position, weather, time);
}

function refresh() {
  cancelAnimationFrame(frame);
  if (!photo || $('controls').disabled) return;
  const text = selectedText();
  const { check, text: location } = fields.location;
  $('privacy').hidden = !check.checked || !location.value.trim();
  $('save').disabled = $('gif').disabled = $('pair').disabled = $('zoom').disabled = !text;
  $('gif').hidden = $('pair').hidden = $('pairHint').hidden = !clip && weather === 'none';
  paint(performance.now(), text);
}

function paint(now, text) {
  const playing = !video.paused && video.readyState >= 2;
  const source = playing ? video : photo;
  const time = playing ? video.currentTime : (now - weatherStart) / 1000;
  if (text && preview.classList.contains('zoomed')) {
    drawDetail(source, text, time);
  } else {
    draw(source, preview, 1800, text, time);
  }
  if (!video.paused || (weather !== 'none' && text)) {
    function tick(timestamp) {
      if (timestamp - now >= 1000 / 30 - 1) paint(timestamp, text);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
}

function drawDetail(source, text, time) {
  // Inspect a crop of the actual render without changing the export geometry.
  const { left, top, w, h } = draw(source, detail, 1800, text, time);
  const width = Math.min(detail.width, Math.ceil(w + h * 1.5));
  const height = Math.min(detail.height, Math.ceil(h * 3.15));
  const x = Math.max(0, Math.min(detail.width - width, left + (w - width) / 2));
  const y = Math.min(detail.height - height, top + (h - height) / 2);
  if (preview.width !== width || preview.height !== height) {
    preview.width = width;
    preview.height = height;
  }
  preview.getContext('2d').drawImage(detail, x, y, width, height, 0, 0, width, height);
}

function setClip(next) {
  if (video.src) URL.revokeObjectURL(video.src);
  video.removeAttribute('src');
  clip = next;
  if (clip) video.src = URL.createObjectURL(clip.file);
  video.load();
  $('clipName').textContent = clip?.file.name || '';
  $('play').hidden = $('remove').hidden = !clip;
  $('companion').hidden = !filename;
  if (hasPhotos) {
    document.body.classList.toggle('live', Boolean(clip));
    $('attach').hidden = Boolean(clip);
  }
  localize();
}

function showPhoto(image, values, file, companion, id) {
  photo?.close?.();
  preview.classList.remove('zoomed');
  $('zoom').setAttribute('aria-pressed', 'false');
  photo = image;
  assetId = id;
  filename = file?.name;
  setClip(companion);
  weatherStart = performance.now();
  $('dimensions').textContent = photo.width + ' × ' + photo.height;
  for (const [key, { text, check }] of Object.entries(fields)) {
    text.value = values[key];
    check.checked = Boolean(text.value);
  }
  status(selectedText() ? '' : 'empty');
  refresh();
}

async function decodePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch (error) {
    if (!/\.(heic|heif)$/i.test(file.name) && !/^image\/hei[cf]/.test(file.type)) throw error;
    const { heicTo } = await import('../../node_modules/heic-to/dist/heic-to.js');
    return heicTo({ blob: file, type: 'bitmap' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function open(files) {
  if ($('controls').disabled || !files.length) return;
  stop();
  busy(true);
  status('loading');
  const archive = files.length === 1 && /\.(zip|livp)$/i.test(files[0].name);
  let errorKey = archive ? 'badArchive' : 'failed';
  try {
    if (archive) files = await unpack(files[0]);
    const photos = files.filter(file => !isMovie(file));
    const movies = files.filter(isMovie);
    const attach = !archive && !photos.length && movies.length === 1 && filename;
    if (archive && (photos.length !== 1 || movies.length !== 1)) return status('badArchive');
    if (!attach && (photos.length !== 1 || movies.length > 1)) return status('invalid');
    errorKey = 'badClip';
    const companion = movies.length ? await inspectMovie(movies[0]) : null;
    errorKey = 'failed';
    const file = photos[0];
    const metadata = attach ? null : await file.arrayBuffer().then(buffer =>
      ExifReader.load(new Uint8Array(buffer), { expanded: true, includeTags: { exif: true, gps: true } })
    ).catch(() => ({}));
    const id = attach ? assetId : photoId(metadata.exif?.MakerNote?.value);
    if (id && companion?.id && id !== companion.id) return status('mismatch');
    if (attach) {
      setClip(companion);
      status();
    } else {
      showPhoto(await decodePhoto(file), photoFields(metadata), file, companion, id);
    }
  } catch (error) {
    console.error(error);
    status(errorKey);
  } finally {
    busy(false);
  }
}

function busy(value) {
  $('controls').disabled = $('play').disabled = $('zoom').disabled = value;
  if (value) cancelAnimationFrame(frame);
  else refresh();
}

function stop() {
  cancelAnimationFrame(frame);
  video.pause();
  $('play').setAttribute('aria-pressed', 'false');
  refresh();
}

async function play() {
  if (!video.paused) return stop();
  status();
  video.currentTime = 0;
  try {
    await video.play();
    $('play').setAttribute('aria-pressed', 'true');
    refresh();
  } catch (error) {
    if (error.name !== 'AbortError') status('videoError');
  }
}

async function save(format) {
  stop();
  busy(true);
  status('preparing');
  const canvas = document.createElement('canvas');
  try {
    const text = selectedText();
    const name = filename ? filename.replace(/\.[^.]*$/, '').replace(/[\\/]/g, '_') + '-glass' : 'Liquid Glass';
    const render = (ctx, time) => stamp(ctx, text, position, weather, time);
    const progress = value => status('progress', { percent: Math.round(value * 100) });
    let blob, movie;
    if (format === 'gif') {
      blob = await exportGif(photo, clip, render, progress);
    } else {
      const time = format === 'zip' ? clip?.time ?? COVER_TIME : (performance.now() - weatherStart) / 1000;
      // Keep very large camera stills within the iOS canvas area limit.
      const limit = hasPhotos && photo.width * photo.height > 16777216 ? 4096 : Infinity;
      draw(photo, canvas, limit, text, time);
      const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.96));
      canvas.width = canvas.height = 0;
      if (!jpeg) throw new Error('JPEG encoding failed');
      if (format === 'live') {
        ({ still: blob, movie } = await liveResources(jpeg, photo, clip, render, progress));
      } else {
        blob = format === 'zip' ? await exportPair(jpeg, photo, clip, name, render, progress) : jpeg;
      }
    }
    if (hasPhotos) {
      status('photosSaving');
      await saveToPhotos(blob, movie);
      status('photosSaved');
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name + '.' + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    status();
  } catch (error) {
    console.error(error);
    if (message === 'photosSaving') status(String(error).includes('denied') ? 'photosDenied' : 'photosError');
    else status({ live: 'photosEncode', zip: 'pairError', gif: 'gifError', jpg: 'exportError' }[format]);
  } finally {
    busy(false);
  }
}

for (const key of Object.keys(photoFields())) {
  const row = document.createElement('div');
  row.innerHTML = `<label><span data-i18n="watermark.${key}"></span><input type="checkbox"></label>
    <input type="text" id="${key}" maxlength="64" data-i18n-aria="watermark.${key}" autocomplete="off">`;
  $('fields').append(row);
  const check = row.querySelector('input');
  const text = $(key);
  fields[key] = { text, check };
  check.addEventListener('change', refresh);
  text.addEventListener('input', () => {
    check.checked = Boolean(text.value.trim());
    if (message === 'empty' && selectedText()) status();
    refresh();
  });
}
for (const button of document.querySelectorAll('[data-pos]')) {
  button.addEventListener('click', () => {
    position = Number(button.dataset.pos);
    for (const item of $('position').children) item.setAttribute('aria-pressed', String(item === button));
    refresh();
  });
}
for (const button of $('weather').children) {
  button.addEventListener('click', () => {
    weather = button.dataset.weather;
    weatherStart = performance.now();
    for (const item of $('weather').children) item.setAttribute('aria-pressed', String(item === button));
    refresh();
  });
}
$('choose').onclick = () => $('files').click();
$('attach').onclick = () => $('movieFile').click();
$('remove').onclick = () => {
  stop();
  setClip(null);
  status();
  refresh();
};
$('files').onchange = $('movieFile').onchange = event => {
  open([...event.target.files]);
  event.target.value = '';
};
document.ondragover = event => event.preventDefault();
document.ondrop = event => {
  event.preventDefault();
  open([...event.dataTransfer.files]);
};
preview.onclick = $('zoom').onclick = () => {
  if ($('zoom').disabled) return;
  $('zoom').setAttribute('aria-pressed', String(preview.classList.toggle('zoomed')));
  refresh();
};
$('play').onclick = play;
video.onended = stop;
$('save').onclick = () => save('jpg');
$('pair').onclick = () => save(hasPhotos ? 'live' : 'zip');
$('gif').onclick = () => save('gif');
initPreferences();
onLanguageChange(localize);
localize();
try {
  stamp = createStamp();
} catch {
  busy(true);
  status('unsupported');
}
if (stamp) {
  const sample = new Image();
  sample.onload = () => {
    if (!photo && !$('controls').disabled) showPhoto(sample, {
      model: 'iPhone 16 Pro', camera: '24 mm   ƒ/1.78   1/320 s   ISO 64',
      date: '2025.06.14  18:42:07', location: '46.52861°N  12.04972°E',
    });
  };
  sample.src = $('sample').href;
}
