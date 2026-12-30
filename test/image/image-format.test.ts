/**
 * Telling image formats apart by their first bytes
 */

import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { detectImageFormat } from '../../src/image/image-format';
import {
  EMPTY_BUFFER,
  INVALID_IMAGE_BUFFER,
  SHORT_BUFFER,
  VALID_BMP_BUFFER,
  VALID_GIF_BUFFER,
} from '../helpers/image-fixtures';

describe('detectImageFormat', () => {
  it.each(['png', 'jpeg', 'webp', 'avif', 'tiff', 'gif'] as const)('knows a %s image', async (format) => {
    const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#3366cc' } })
      .toFormat(format)
      .toBuffer();

    expect(detectImageFormat(image)).toBe(format);
  });

  it.each([
    ['a GIF animation', VALID_GIF_BUFFER, 'gif'],
    ['a bitmap', VALID_BMP_BUFFER, 'bmp'],
    ['an icon', Buffer.from([0, 0, 1, 0, 1, 0, 16, 16]), 'ico'],
    ['a TIFF in the other byte order', Buffer.from('MM\0*\0\0\0\b', 'latin1'), 'tiff'],
    ['an animated AVIF', Buffer.from('\0\0\0\x20ftypavis', 'latin1'), 'avif'],
  ])('knows %s', (_name, data, format) => {
    expect(detectImageFormat(data)).toBe(format);
  });

  it.each([
    ['the plain tag', '<svg xmlns="http://www.w3.org/2000/svg"/>'],
    ['a declaration, a comment and a doctype before it', '<?xml version="1.0"?>\n<!-- drawn by hand -->\n<!DOCTYPE svg>\n<svg width="1"/>'],
    ['a byte order mark before it', `${String.fromCharCode(0xfeff)}\n<svg>`],
    ['a comment of some length before it', `<!-- ${'license '.repeat(1000)} -->\n<svg width="1"/>`],
    ['many comments before it', `<?xml version="1.0"?>${'<!-- a -->\n'.repeat(1000)}<svg>`],
    [
      'a doctype with entities before it',
      `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "svg11.dtd" [${'<!ENTITY a "b">'.repeat(500)}]><svg>`,
    ],
    ['a tag with the prefix of a namespace', '<s:svg xmlns:s="http://www.w3.org/2000/svg"/>'],
  ])('knows an SVG image from %s', (_name, text) => {
    expect(detectImageFormat(Buffer.from(text, 'utf8'))).toBe('svg');
  });

  it.each([
    ['nothing', EMPTY_BUFFER],
    ['the start of a PNG', SHORT_BUFFER],
    ['random bytes', INVALID_IMAGE_BUFFER],
    ['a web page', Buffer.from('<!DOCTYPE html><html><p>svg</p></html>')],
    ['text about SVG', Buffer.from('An <svg> tag')],
    ['a web page with a drawing in it', Buffer.from('<!DOCTYPE html><html><svg></svg></html>')],
    ['a document with the tag in a comment', Buffer.from('<!-- <svg> --><html></html>')],
    ['a comment that never ends', Buffer.from(`<!-- <svg> ${'-'.repeat(5000)}`)],
    ['a tag that only begins like it', Buffer.from('<svgfoo>')],
    ['another RIFF file', Buffer.from('RIFF\0\0\0\0WAVE', 'latin1')],
  ])('takes %s for no image', (_name, data) => {
    expect(detectImageFormat(data)).toBeNull();
  });
});
