/**
 * Telling image formats apart by their first bytes
 *
 * Names are not to be trusted here: a clipboard gives none, and the extension
 * of a copied file can be wrong.
 */

import { JPEG_SIGNATURE, PNG_SIGNATURE } from '../core/constants';
import type { SavedFormat } from '../core/types';

/** What an image can turn out to be. TIFF is converted, never saved. */
export type DetectedFormat = SavedFormat | 'tiff';

const TIFF_SIGNATURES = [Buffer.from('II*\0', 'latin1'), Buffer.from('MM\0*', 'latin1')];
const ICO_SIGNATURE = Buffer.from([0x00, 0x00, 0x01, 0x00]);

const BYTE_ORDER_MARK = Buffer.from([0xef, 0xbb, 0xbf]);

/** What XML has for white space: space, tab, line feed and carriage return. */
const WHITE_SPACE: ReadonlySet<number | undefined> = new Set([0x20, 0x09, 0x0a, 0x0d]);

/** What can come before the first tag of an XML file, by how it begins and ends. */
const BEFORE_FIRST_TAG = [
  ['<?', '?>'],
  ['<!--', '-->'],
] as const;

/** The first tag of an SVG image, or its doctype, which has the name of that tag in it. */
const SVG_TAG = /^<(?:!DOCTYPE\s+)?(?:[\w.-]+:)?svg[\s/>[]/i;

/** As much as it takes to know that tag. */
const TAG_BYTES = 200;

function startsWith(buffer: Buffer, signature: Buffer): boolean {
  return buffer.subarray(0, signature.length).equals(signature);
}

function hasText(buffer: Buffer, text: string, offset = 0): boolean {
  return buffer.toString('latin1', offset, offset + text.length) === text;
}

/**
 * Whether a file is an SVG image
 *
 * The first tag tells. An XML declaration and comments can come before it, and
 * nothing limits their length: some drawings begin with a whole license.
 */
function isSvg(buffer: Buffer): boolean {
  let at = startsWith(buffer, BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0;
  for (;;) {
    while (WHITE_SPACE.has(buffer[at])) {
      at += 1;
    }
    const skipped = BEFORE_FIRST_TAG.find(([start]) => hasText(buffer, start, at));
    if (skipped === undefined) {
      return SVG_TAG.test(buffer.toString('latin1', at, at + TAG_BYTES));
    }
    const [start, end] = skipped;
    const found = buffer.indexOf(end, at + start.length);
    if (found === -1) {
      return false;
    }
    at = found + end.length;
  }
}

/**
 * The format of an image
 *
 * @param buffer - Image data
 * @returns The format, or null when it is none that ClipShot knows
 */
export function detectImageFormat(buffer: Buffer): DetectedFormat | null {
  if (startsWith(buffer, PNG_SIGNATURE)) {
    return 'png';
  }
  if (startsWith(buffer, JPEG_SIGNATURE)) {
    return 'jpeg';
  }
  if (hasText(buffer, 'GIF8')) {
    return 'gif';
  }
  if (hasText(buffer, 'RIFF') && hasText(buffer, 'WEBP', 8)) {
    return 'webp';
  }
  if (hasText(buffer, 'ftypavif', 4) || hasText(buffer, 'ftypavis', 4)) {
    return 'avif';
  }
  if (TIFF_SIGNATURES.some((signature) => startsWith(buffer, signature))) {
    return 'tiff';
  }
  if (hasText(buffer, 'BM')) {
    return 'bmp';
  }
  if (startsWith(buffer, ICO_SIGNATURE)) {
    return 'ico';
  }
  return isSvg(buffer) ? 'svg' : null;
}
