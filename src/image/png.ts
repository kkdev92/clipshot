/**
 * What can be read from, and taken out of, a PNG without decoding it
 *
 * A PNG is a signature followed by chunks: a length, a type of four letters,
 * the data and a checksum. An image from the clipboard is usually one already,
 * and saving it as it came is far quicker than decoding it and writing it
 * again, most of all for the picture of a whole screen.
 *
 * @see https://www.w3.org/TR/png-3/
 */

import { LIMITS, PNG_SIGNATURE } from '../core/constants';
import type { ImageDimensions } from '../core/types';
import { orientationIn } from './exif';

/** Length and type before the data of a chunk, checksum after it. */
const CHUNK_OVERHEAD = 12;

/**
 * The chunks a viewer needs to draw the still image as it is meant to look
 *
 * Everything else goes: text, dates, the camera's data, thumbnails and private
 * chunks. An image that is decoded and written again loses those as well, so
 * what a saved image says about its origin does not depend on which way it
 * took. The frames of an animated PNG are not here for the same reason.
 */
const KEPT_CHUNKS: ReadonlySet<string> = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'cHRM',
  'gAMA',
  'iCCP',
  'sBIT',
  'sRGB',
  'cICP',
  'mDCV',
  'cLLI',
  'pHYs',
]);

interface Chunk {
  readonly type: string;
  /** Where the chunk starts, and where the next one does. */
  readonly start: number;
  readonly end: number;
}

/** A PNG as it can be saved. */
export interface StrippedPng {
  readonly buffer: Buffer;
  readonly dimensions: ImageDimensions;
}

function isPng(buffer: Buffer): boolean {
  return buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
}

/**
 * The chunks up to and including IEND, or null when the file does not have the
 * shape of a PNG: a length that runs past the end, or no IEND.
 */
function readChunks(buffer: Buffer): readonly Chunk[] | null {
  const chunks: Chunk[] = [];
  let start = PNG_SIGNATURE.length;
  while (start + CHUNK_OVERHEAD <= buffer.length) {
    const end = start + CHUNK_OVERHEAD + buffer.readUInt32BE(start);
    if (end > buffer.length) {
      return null;
    }
    const type = buffer.toString('latin1', start + 4, start + 8);
    chunks.push({ type, start, end });
    if (type === 'IEND') {
      return chunks;
    }
    start = end;
  }
  return null;
}

/** Which way up the image is, which a PNG can say in the same words as a photo. */
function orientationOf(buffer: Buffer): number {
  const exif = readChunks(buffer)?.find(({ type }) => type === 'eXIf');
  return exif === undefined ? 1 : orientationIn(buffer.subarray(exif.start + 8, exif.end - 4));
}

/**
 * Width and height of the image as it is shown
 *
 * @param buffer - Image data
 * @returns The dimensions, or null when the data is not a PNG or names a size
 *   outside what ClipShot handles
 */
export function readPngDimensions(buffer: Buffer): ImageDimensions | null {
  // Signature, length and type of IHDR, then width and height
  if (buffer.length < 24 || !isPng(buffer)) {
    return null;
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const isInRange = (size: number): boolean => size > 0 && size <= LIMITS.MAX_IMAGE_DIMENSION;
  if (!isInRange(width) || !isInRange(height)) {
    return null;
  }
  // From 5 to 8 it lies on its side
  const orientation = orientationOf(buffer);
  return orientation >= 5 && orientation <= 8 ? { width: height, height: width } : { width, height };
}

/**
 * The same image without its metadata, ready to be saved as it is
 *
 * @param buffer - Image data
 * @returns The image, or null when it is not a PNG that can be taken as it is:
 *   it is damaged, too large, not the right way up without its metadata, or
 *   holds a chunk that a decoder must understand and this function does not
 */
export function stripPng(buffer: Buffer): StrippedPng | null {
  const dimensions = orientationOf(buffer) === 1 ? readPngDimensions(buffer) : null;
  const stripped = dimensions && pngWithoutMetadata(buffer);
  return stripped && { buffer: stripped, dimensions };
}

/**
 * A PNG without its metadata, however large the image is
 *
 * The compressed pixels are copied, not touched.
 *
 * @returns null when the file is damaged, or holds a chunk that a decoder must
 *   understand and this function does not
 */
export function pngWithoutMetadata(buffer: Buffer): Buffer | null {
  const chunks = isPng(buffer) ? readChunks(buffer) : null;
  if (chunks === null || chunks[0]?.type !== 'IHDR' || !chunks.some((chunk) => chunk.type === 'IDAT')) {
    return null;
  }
  // A capital first letter marks a chunk without which the image cannot be
  // shown. Leaving an unknown one out would change the image.
  if (chunks.some((chunk) => /^[A-Z]/.test(chunk.type) && !KEPT_CHUNKS.has(chunk.type))) {
    return null;
  }
  const kept = chunks.filter((chunk) => KEPT_CHUNKS.has(chunk.type));
  const last = chunks[chunks.length - 1];
  if (kept.length === chunks.length && last?.end === buffer.length) {
    return buffer;
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    ...kept.map((chunk) => buffer.subarray(chunk.start, chunk.end)),
  ]);
}

/** Whether there are 16 bits for each color of a pixel, where Sharp writes 8. */
export function hasDeepColors(buffer: Buffer): boolean {
  // After the signature, the length and type of IHDR, and the two sizes
  return isPng(buffer) && buffer[24] === 16;
}

/**
 * Whether the pixels were compressed for speed rather than for size
 *
 * An application that puts plain pixels on the clipboard leaves the PNG to
 * whoever reads them, and VS Code's browser engine writes it as quickly as it
 * can. The compressed data says so in its header: two bits hold the level, and
 * zero stands for the fastest. Such an image is about half the size once it is
 * compressed again.
 *
 * @param buffer - A PNG
 */
export function isFastCompressedPng(buffer: Buffer): boolean {
  const first = readChunks(buffer)?.find((chunk) => chunk.type === 'IDAT' && chunk.end - chunk.start > CHUNK_OVERHEAD + 1);
  if (first === undefined) {
    return false;
  }
  const flags = buffer[first.start + 9];
  return flags !== undefined && flags >> 6 === 0;
}
