/**
 * Which way up a photo is, as its metadata says it
 */

/** The tag in Exif for that. */
export const ORIENTATION = 0x0112;

/**
 * Reads it out of Exif, which is a TIFF file without an image
 *
 * @returns 1 for an image that is the right way up, or that says nothing else
 */
export function orientationIn(tiff: Buffer): number {
  const isLittle = tiff.toString('latin1', 0, 2) === 'II';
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
