// Dev-only fixture generator. Requires ImageMagick `magick` and npm `piexifjs`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import piexif from 'piexifjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const base = path.join(dir, 'base.jpg');
const withExif = path.join(dir, 'with-exif.jpg');
const tooBig = path.join(dir, 'too-big.jpg');
const heic = path.join(dir, 'fake.heic');

// 4000x3000 with Orientation=6 (rotate 90 CW) + GPS. from-image should yield
// 3000x4000, which downscales to 1200x1600 (longest side 1600).
execFileSync('magick', [
  '-size', '4000x3000',
  'gradient:#204080-#e0a060',
  '-quality', '92',
  base,
]);

const exif = {
  '0th': {
    [piexif.ImageIFD.Orientation]: 6,
    [piexif.ImageIFD.Make]: 'KellerkindPoC',
    [piexif.ImageIFD.Model]: 'EXIF-GPS-TEST',
  },
  Exif: {
    [piexif.ExifIFD.DateTimeOriginal]: '2026:11:29 12:00:00',
  },
  GPS: {
    [piexif.GPSIFD.GPSLatitudeRef]: 'N',
    [piexif.GPSIFD.GPSLatitude]: [[52, 1], [31, 1], [1234, 100]],
    [piexif.GPSIFD.GPSLongitudeRef]: 'E',
    [piexif.GPSIFD.GPSLongitude]: [[13, 1], [24, 1], [5678, 100]],
  },
};
const jpegBinary = fs.readFileSync(base).toString('binary');
fs.writeFileSync(withExif, Buffer.from(piexif.insert(piexif.dump(exif), jpegBinary), 'binary'));

// Random noise at quality 100 gives a real JPEG larger than 8 MiB; the browser
// must reject it before attempting decode.
execFileSync('magick', [
  '-size', '4000x3000',
  'xc:', '+noise', 'Random',
  '-quality', '100',
  tooBig,
]);

// Minimal ISO-BMFF HEIC signature (ftyp + heic brand). The guard must reject it
// by magic bytes before decoding, even if the file is renamed to .jpg.
const ftyp = Buffer.alloc(24);
ftyp.writeUInt32BE(24, 0);
ftyp.write('ftyp', 4, 'latin1');
ftyp.write('heic', 8, 'latin1');
ftyp.writeUInt32BE(0, 12);
ftyp.write('heicmif1', 16, 'latin1');
fs.writeFileSync(heic, ftyp);

for (const f of [base, withExif, tooBig, heic]) {
  console.log(`${path.basename(f)}: ${fs.statSync(f).size} bytes`);
}
