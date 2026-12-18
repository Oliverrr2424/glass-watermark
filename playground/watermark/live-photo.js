// The JPEG and QuickTime movie share a fresh asset ID. Rebuild only the
// pairing metadata so hidden fields (especially GPS) cannot leak into exports.
const ascii = text => new TextEncoder().encode(text);
const u16 = n => [n >>> 8 & 255, n & 255];
const u32 = n => [...u16(n >>> 16), ...u16(n)];
const bytes = (...parts) => Uint8Array.from(parts.flatMap(part => Array.from(part)));

export function pairedJpeg(jpeg, id) {
  // Big-endian TIFF with a single Exif IFD containing Apple MakerNote tag 17.
  const maker = bytes(ascii('Apple iOS\0'), u16(1), ascii('MM'), u16(1),
    u16(17), u16(2), u32(37), u32(32), u32(0), ascii(id + '\0'));
  const exif = bytes(ascii('Exif\0\0MM'), u16(42), u32(8),
    u16(1), u16(0x8769), u16(4), u32(1), u32(26), u32(0),
    u16(1), u16(0x927c), u16(7), u32(maker.length), u32(44), u32(0), maker);
  return new Blob([jpeg.slice(0, 2), bytes([0xff, 0xe1], u16(exif.length + 2), exif),
    jpeg.slice(2)], { type: 'image/jpeg' });
}

function box(type, ...parts) {
  const data = bytes(...parts);
  return bytes(u32(8 + data.length), typeof type === 'string' ? ascii(type) : u32(type), data);
}

const full = (type, ...parts) => box(type, u32(0), ...parts);
const stillKey = 'com.apple.quicktime.still-image-time';

function* boxes(data, start = 0, end = data.byteLength) {
  for (let pos = start; pos + 8 <= end;) {
    let size = data.getUint32(pos);
    if (size === 1 && pos + 16 <= end) size = Number(data.getBigUint64(pos + 8));
    if (size < 8 || size > end - pos) break;
    yield { type: String.fromCharCode(...new Uint8Array(data.buffer, pos + 4, 4)), pos, end: pos + size };
    pos += size;
  }
}

function child(data, parent, type) {
  return [...boxes(data, parent.pos + 8, parent.end)].find(item => item.type === type);
}

// iPhone MOVs use an empty edit before the short still-image-time sample.
// Keep that offset if present. Ordinary companion clips use their midpoint.
export function photoTime(buffer) {
  const data = new DataView(buffer);
  const movie = [...boxes(data)].find(b => b.type === 'moov');
  if (!movie) return;
  const header = child(data, movie, 'mvhd');
  if (!header || header.end - header.pos < 32) return;
  const scale = data.getUint32(header.pos + (data.getUint8(header.pos + 8) ? 28 : 20));
  for (const track of boxes(data, movie.pos + 8, movie.end)) {
    if (track.type !== 'trak') continue;
    const edits = child(data, track, 'edts');
    const list = edits && child(data, edits, 'elst');
    if (!list || list.end - list.pos < 36 || !scale) continue;
    if (!new TextDecoder().decode(new Uint8Array(buffer, track.pos, track.end - track.pos)).includes(stillKey)) continue;
    const p = list.pos + 16;
    if (data.getUint8(list.pos + 8)) {
      return data.getBigInt64(p + 8) === -1n ? Number(data.getBigUint64(p)) / scale : 0;
    }
    return data.getInt32(p + 4) === -1 ? data.getUint32(p) / scale : 0;
  }
}

function stillTrack(trackId, scale, start, duration, offset) {
  // A boxed metadata (mebx) sample with one signed 8-bit value, timed by
  // the track's edit list. All times are in movie timescale units.
  const identity = bytes(u32(65536), u32(0), u32(0), u32(0), u32(65536),
    u32(0), u32(0), u32(0), u32(0x40000000));
  const entry = box('mebx', u32(0), u32(1), box('keys', box(1,
    box('keyd', ascii('mdta' + stillKey)), full('dtyp', u32(65)))));
  const table = box('stbl',
    full('stsd', u32(1), entry),
    full('stts', u32(1), u32(1), u32(duration)),
    full('stsc', u32(1), u32(1), u32(1), u32(1)),
    full('stsz', u32(9), u32(1)),
    full('stco', u32(1), u32(offset)));
  const handler = type => full('hdlr', ascii(type + 'appl'), u32(0), u32(0), [0]);
  return box('trak',
    box('tkhd', u32(15), u32(0), u32(0), u32(trackId), u32(0), u32(start + duration),
      new Uint8Array(16), identity, u32(0), u32(0)),
    box('edts', full('elst', u32(2), u32(start), u32(-1), u32(65536), u32(duration), u32(0), u32(65536))),
    box('mdia',
      full('mdhd', u32(0), u32(0), u32(scale), u32(duration), u32(0x55c40000)),
      handler('mhlrmeta'),
      box('minf', box('gmhd', full('gmin', u32(0x408000), u32(0x80008000), u32(0))),
        handler('dhlralis'), box('dinf', full('dref', u32(1), box('alis', u32(1)))), table)));
}

export function pairedMovie(buffer, id, time) {
  // Mediabunny emits an unfragmented movie with moov last (fastStart: false).
  // Grow it in place and append a separate mdat, keeping A/V offsets intact.
  const data = new DataView(buffer);
  const movie = [...boxes(data)].at(-1);
  if (movie?.type !== 'moov' || movie.end !== buffer.byteLength) throw new Error('Unexpected MOV layout');
  const header = child(data, movie, 'mvhd');
  if (!header || data.getUint8(header.pos + 8)) throw new Error('Unexpected movie header');
  const scale = data.getUint32(header.pos + 20);
  const length = data.getUint32(header.pos + 24);
  const trackId = data.getUint32(header.end - 4);
  const duration = Math.max(1, Math.min(length, Math.round(scale / 30)));
  const start = Math.max(0, Math.min(length - duration, Math.round(time == null ? length / 2 : time * scale)));
  const meta = box('meta', full('hdlr', u32(0), ascii('mdta'), new Uint8Array(14)),
    full('keys', u32(1), box('mdta', ascii('com.apple.quicktime.content.identifier'))),
    box('ilst', box(1, box('data', u32(1), u32(0), ascii(id)))));
  const track = stillTrack(trackId, scale, start, duration, 0);
  const total = buffer.byteLength + track.length + meta.length;
  // The final field in the track is the single chunk offset (stco).
  new DataView(track.buffer).setUint32(track.length - 4, total + 8);
  data.setUint32(header.end - 4, trackId + 1);
  data.setUint32(movie.pos, total - movie.pos);
  return new Blob([buffer, track, meta, box('mdat', box(1, [0]))], { type: 'video/quicktime' });
}

// Apple MakerNote offsets are relative to the start of the note. Other
// entries can contain unrelated UUIDs, so only read the asset identifier.
export function photoId(note) {
  if (!note?.length) return;
  const bytes = Uint8Array.from(note);
  if (bytes.length < 18 || new TextDecoder().decode(bytes.subarray(0, 9)) !== 'Apple iOS') return;
  const data = new DataView(bytes.buffer);
  const le = data.getUint16(12) === 0x4949;
  const count = data.getUint16(14, le);
  for (let i = 0, p = 16; i < count && p + 12 <= bytes.length; i++, p += 12) {
    if (data.getUint16(p, le) !== 17 || data.getUint16(p + 2, le) !== 2) continue;
    const start = data.getUint32(p + 8, le);
    const end = start + data.getUint32(p + 4, le);
    if (end > bytes.length) return;
    return new TextDecoder().decode(bytes.subarray(start, end)).replace(/\0+$/, '').toLowerCase();
  }
}
