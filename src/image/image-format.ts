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

/** How much of a text file is looked at for the `<svg` tag. */
const SVG_SAMPLE_BYTES = 4096;

function startsWith(buffer: Buffer, signature: Buffer): boolean {
  return buffer.subarray(0, signature.length).equals(signature);
}

function hasText(buffer: Buffer, text: string, offset = 0): boolean {
  return buffer.toString('latin1', offset, offset + text.length) === text;
}

/** An XML declaration, comments and a doctype can all come before the tag. */
function isSvg(buffer: Buffer): boolean {
  const sample = buffer.toString('utf8', 0, SVG_SAMPLE_BYTES).replace(/^\uFEFF/, '').trimStart();
  return sample.startsWith('<') && /<svg[\s>]/i.test(sample);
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
