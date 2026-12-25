/**
 * Reading a JPEG file without decoding the image
 *
 * It is a row of segments: a marker, a length and the data. The pixels follow
 * the marker SOS, without a length, up to the next marker.
 * https://www.w3.org/Graphics/JPEG/itu-t81.pdf, annex B
 */

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const COMMENT = 0xfe;
/** The first and the last of the 16 markers that applications have for themselves. */
const APP0 = 0xe0;
const APP15 = 0xef;

const EXIF = 'Exif\0\0';
/** What says how to read the pixels, by the marker it comes with. */
const PARTS_OF_THE_IMAGE: Readonly<Record<number, string>> = {
  0xe0: 'JFIF\0',
  0xe2: 'ICC_PROFILE\0',
  0xee: 'Adobe',
};

/** The tag in Exif for which way up a photo is. */
const ORIENTATION = 0x0112;

/**
 * A JPEG without its metadata
 *
 * The compressed pixels are copied, not touched. Which way up the image is
 * stays: without that, a photo lies on its side.
 *
 * @returns null when the file does not have the shape of one
 */
export function jpegWithoutMetadata(buffer: Buffer): Buffer | null {
  const kept: Buffer[] = [buffer.subarray(0, 2)];
  let hasPixels = false;
  let start = 2;
  while (start + 4 <= buffer.length) {
    const marker = buffer.readUInt8(start + 1);
    if (buffer[start] !== 0xff || marker === SOI) {
      return null;
    }
    if (marker === 0xff) {
      // Any number of these can come before a marker
      start += 1;
      continue;
    }
    if (marker === EOI) {
      // What comes after it is no part of the image, such as the film of a photo
      break;
    }
    const dataEnd = start + 2 + buffer.readUInt16BE(start + 2);
    if (dataEnd > buffer.length) {
      return null;
    }
    const data = buffer.subarray(start + 4, dataEnd);
    const end = marker === SOS ? endOfPixels(buffer, dataEnd) : dataEnd;
    if (isPartOfTheImage(marker, data)) {
      kept.push(buffer.subarray(start, end));
    } else if (marker === 0xe1 && startsWith(data, EXIF)) {
      kept.push(exifOf(orientationIn(data.subarray(EXIF.length))));
    }
    hasPixels ||= marker === SOS;
    start = end;
  }
  return hasPixels ? Buffer.concat([...kept, Buffer.from([0xff, EOI])]) : null;
}

function isPartOfTheImage(marker: number, data: Buffer): boolean {
  if (marker < APP0 || marker > APP15) {
    return marker !== COMMENT;
  }
  const name = PARTS_OF_THE_IMAGE[marker];
  return name !== undefined && startsWith(data, name);
}

function endOfPixels(buffer: Buffer, start: number): number {
  for (let at = buffer.indexOf(0xff, start); at >= 0; at = buffer.indexOf(0xff, at + 1)) {
    const next = buffer[at + 1];
    // A zero stands for the byte itself, and markers for a restart are in between
    if (next !== undefined && next !== 0 && next !== 0xff && (next < 0xd0 || next > 0xd7)) {
      return at;
    }
  }
  return buffer.length;
}

/** @param tiff - What Exif is in: a TIFF file without an image */
function orientationIn(tiff: Buffer): number {
  const isLittle = startsWith(tiff, 'II');
  const short = (at: number): number =>
    at + 2 > tiff.length ? 0 : isLittle ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
  const long = (at: number): number =>
    at + 4 > tiff.length ? 0 : isLittle ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at);

  const directory = long(4);
  for (let index = 0; index < short(directory); index += 1) {
    const entry = directory + 2 + index * 12;
    if (short(entry) === ORIENTATION) {
      return short(entry + 8);
    }
  }
  return 1;
}

/** A segment of Exif that says nothing else, or nothing for an image the right way up. */
function exifOf(orientation: number): Buffer {
  if (orientation < 2 || orientation > 8) {
    return Buffer.alloc(0);
  }
  const tiff = Buffer.alloc(26);
  tiff.write('MM');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  // One entry: the tag, the type for a short number, how many of them, and it
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(ORIENTATION, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);
  const head = Buffer.from([0xff, 0xe1, 0, 2 + EXIF.length + tiff.length]);
  return Buffer.concat([head, Buffer.from(EXIF, 'latin1'), tiff]);
}

function startsWith(buffer: Buffer, text: string): boolean {
  return buffer.toString('latin1', 0, text.length) === text;
}
