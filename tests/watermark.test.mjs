import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExifReader from 'exifreader';
import { getDefaultMaterialV2 } from '../src/v2-material.js';
import { watermarkMaterial } from '../playground/watermark/render.js';
import { watermarkText, photoFields } from '../playground/watermark/metadata.js';
import { pairedJpeg, pairedMovie, photoId, photoTime } from '../playground/watermark/live-photo.js';

test('watermark uses the capture clock, equivalent focal length and signed GPS coordinates', () => {
  const fields = photoFields({
    exif: {
      Model: { description: ' iPhone 16 Pro ' },
      FocalLength: { value: [6765, 1000] },
      FocalLengthIn35mmFilm: { value: 24 },
      ExposureTime: { value: [1, 125] },
      FNumber: { value: [89, 50] },
      ISOSpeedRatings: { value: 64 },
      DateTimeOriginal: { description: '2025:09:16 00:12:30' },
      OffsetTimeOriginal: { description: '+08:00' },
    },
    gps: { Latitude: -33.865143, Longitude: 0 },
  });
  assert.deepEqual(watermarkText(fields), {
    model: 'iPhone 16 Pro',
    details: ['24 mm   ƒ/1.78   1/125 s   ISO 64', '2025.09.16  00:12:30   ·   33.86514°S  0.00000°E'],
  });
});

test('missing, invalid and hidden fields leave no separators or invented details', () => {
  assert.equal(watermarkText(photoFields()), null);
  const fields = photoFields({
    exif: {
      FocalLength: { value: [52, 10] }, FNumber: { value: [1, 0] },
      ExposureTime: { value: [3, 2] }, DateTimeOriginal: { description: 'unknown' },
    },
    gps: { Latitude: 96, Longitude: -71 },
  });
  assert.deepEqual(watermarkText(fields), { model: '', details: ['5.2 mm   1.5 s'] });
  assert.deepEqual(watermarkText({ location: '37.00000°N  122.00000°W' }).details, ['37.00000°N  122.00000°W']);
});

test('Live Photo JPEG and MOV share an ID and MOV keeps the key photo time', async () => {
  const id = 'A596FB04-83E4-46C3-B11E-AD04745FCF3F';
  const jpeg = pairedJpeg(new Blob([Uint8Array.of(255, 216, 255, 217)]), id);
  const tags = ExifReader.load(await jpeg.arrayBuffer(), { expanded: true });
  const maker = Buffer.from(tags.exif.MakerNote.value);
  assert.equal(maker.readUInt16BE(16), 17);
  assert.equal(maker.toString('ascii', 32, 68), id);
  assert.equal(tags.gps, undefined);
  assert.equal(photoId(maker), id.toLowerCase());
  assert.equal(photoId(maker.subarray(0, 24)), undefined);

  // Empty video payload and a v0 movie header, as emitted with fastStart off.
  const raw = new ArrayBuffer(124);
  const header = Buffer.from(raw);
  header.writeUInt32BE(8, 0);
  header.write('mdat', 4);
  header.writeUInt32BE(116, 8);
  header.write('moov', 12);
  header.writeUInt32BE(108, 16);
  header.write('mvhd', 20);
  header.writeUInt32BE(600, 36);
  header.writeUInt32BE(1800, 40);
  header.writeUInt32BE(3, 120);
  const movie = await pairedMovie(raw, id, 1.25).arrayBuffer();
  const data = Buffer.from(movie);
  assert.equal(data.readUInt32BE(120), 4);
  assert.ok(data.includes('com.apple.quicktime.content.identifier'));
  assert.ok(data.includes(id));
  assert.equal(photoTime(movie), 1.25);
  assert.equal(data.readUInt32BE(data.indexOf('stco') + 12), data.length - 9);
  assert.equal(photoTime(new ArrayBuffer(0)), undefined);
});

test('only the editor overrides the three transmission settings', () => {
  const base = getDefaultMaterialV2();
  assert.deepEqual([base.refraction, base.edgeReach, base.edgeWidth], [84, 0.14, 0.21]);
  assert.deepEqual(watermarkMaterial, { ...base, refraction: 71, edgeReach: 0.19, edgeWidth: 0.39 });
});
