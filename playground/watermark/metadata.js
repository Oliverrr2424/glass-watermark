// ExifReader exposes raw TIFF rationals as [numerator, denominator].
function positive(tag) {
  const raw = tag?.value;
  const n = Array.isArray(raw) ? raw[0] / (raw.length === 1 ? 1 : raw[1]) : raw;
  return Number.isFinite(n) && n > 0 ? n : null;
}

function coordinate(n, limit, directions) {
  if (!Number.isFinite(n) || Math.abs(n) > limit) return '';
  return Math.abs(n).toFixed(5) + '°' + directions[Number(n < 0)];
}

export function photoFields({ exif = {}, gps = {} } = {}) {
  const lat = coordinate(gps.Latitude, 90, 'NS');
  const lon = coordinate(gps.Longitude, 180, 'EW');
  // Keep the photographer's local wall time, even across time zones.
  const date = exif.DateTimeOriginal?.description || exif.DateTimeDigitized?.description;
  const match = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/.exec(date);
  const mm = positive(exif.FocalLengthIn35mmFilm) || positive(exif.FocalLength);
  const aperture = positive(exif.FNumber);
  const seconds = positive(exif.ExposureTime);
  const iso = positive(exif.ISOSpeedRatings);
  const shutter = seconds && seconds <= 0.5
    ? '1/' + Math.round(1 / seconds) : seconds && Number(seconds.toFixed(3));
  return {
    model: exif.Model?.description?.trim().slice(0, 64) || '',
    camera: [
      mm && Number(mm.toFixed(1)) + ' mm',
      aperture && 'ƒ/' + Number(aperture.toFixed(2)),
      shutter && shutter + ' s',
      iso && 'ISO ' + iso,
    ].filter(Boolean).join('   '),
    date: match ? match.slice(1, 4).join('.') + '  ' + match[4] : '',
    location: lat && lon ? lat + '  ' + lon : '',
  };
}

export function watermarkText({ model = '', camera, date, location }) {
  const details = [camera, [date, location].filter(Boolean).join('   ·   ')].filter(Boolean);
  return model || details.length ? { model, details } : null;
}
