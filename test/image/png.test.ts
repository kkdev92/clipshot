/**
 * Reading a PNG, and leaving its metadata out, without decoding it
 */

import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { crc32 } from 'zlib';
import { PNG_SIGNATURE } from '../../src/core/constants';
import {
  isFastCompressedPng,
  pngWithoutMetadata,
  readPngDimensions,
  stripPng,
} from '../../src/image/png';
import {
  PARTIAL_PNG_HEADER,
  VALID_JPEG_BUFFER,
  VALID_PNG_BUFFER,
  createPngWithDimensions,
  createPngWithHugeDimensions,
  createPngWithZeroWidth,
} from '../helpers/image-fixtures';

function chunk(type: string, data = Buffer.alloc(0)): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/** The chunks of a PNG, by type. */
function typesIn(png: Buffer): string[] {
  const types: string[] = [];
  for (let at = PNG_SIGNATURE.length; at < png.length; at += 12 + png.readUInt32BE(at)) {
    types.push(png.toString('latin1', at + 4, at + 8));
  }
  return types;
}

/** `VALID_PNG_BUFFER` with more chunks after its header. */
function pngWith(...chunks: Buffer[]): Buffer {
  const afterHeader = PNG_SIGNATURE.length + 25;
  return Buffer.concat([
    VALID_PNG_BUFFER.subarray(0, afterHeader),
    ...chunks,
    VALID_PNG_BUFFER.subarray(afterHeader),
  ]);
}

async function encode(compressionLevel: number): Promise<Buffer> {
  return sharp({ create: { width: 64, height: 64, channels: 3, background: '#3366cc' } })
    .png({ compressionLevel })
    .toBuffer();
}

describe('readPngDimensions', () => {
  it('reads the size from the header', () => {
    expect(readPngDimensions(createPngWithDimensions(1786, 796))).toEqual({ width: 1786, height: 796 });
  });

  it.each([
    ['another format', VALID_JPEG_BUFFER],
    ['a header that ends early', PARTIAL_PNG_HEADER],
    ['no width', createPngWithZeroWidth()],
    ['a size no image has', createPngWithHugeDimensions()],
  ])('knows no size for %s', (_name, data) => {
    expect(readPngDimensions(data)).toBeNull();
  });
});

describe('stripPng', () => {
  it('gives an image without metadata back as it is', () => {
    expect(stripPng(VALID_PNG_BUFFER)?.buffer).toBe(VALID_PNG_BUFFER);
  });

  it('leaves out text, dates, camera data and private chunks, and keeps the image', async () => {
    const image = pngWith(
      chunk('sRGB', Buffer.from([0])),
      chunk('tEXt', Buffer.from('Author\0somebody')),
      chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<x/>')),
      chunk('tIME', Buffer.alloc(7)),
      chunk('eXIf', Buffer.from('MM')),
      chunk('prVt', Buffer.from('private'))
    );

    const stripped = stripPng(image);

    expect(stripped?.dimensions).toEqual({ width: 1, height: 1 });
    expect(typesIn(stripped!.buffer)).toEqual(['IHDR', 'sRGB', 'pHYs', 'IDAT', 'IEND']);
    expect(await sharp(stripped!.buffer).raw().toBuffer()).toEqual(
      await sharp(VALID_PNG_BUFFER).raw().toBuffer()
    );
  });

  it('leaves out what comes after the image', () => {
    const image = Buffer.concat([VALID_PNG_BUFFER, Buffer.from('something else')]);

    expect(stripPng(image)?.buffer).toEqual(VALID_PNG_BUFFER);
  });

  it.each([
    ['another format', VALID_JPEG_BUFFER],
    ['an image cut off in the middle', VALID_PNG_BUFFER.subarray(0, VALID_PNG_BUFFER.length - 14)],
    ['an image without pixels', Buffer.concat([VALID_PNG_BUFFER.subarray(0, 33), chunk('IEND')])],
    ['a chunk a viewer must know, and this does not', pngWith(chunk('XYZz'))],
  ])('leaves %s to a decoder', (_name, data) => {
    expect(stripPng(data)).toBeNull();
  });
});

describe('pngWithoutMetadata', () => {
  it('leaves it out of an image that is too large to be taken as it is', async () => {
    const wide = await sharp({
      create: { width: 16_385, height: 1, channels: 3, background: '#3366cc' },
    })
      .withExif({ IFD0: { Copyright: 'somebody' } })
      .png()
      .toBuffer();
    expect(typesIn(wide)).toContain('eXIf');
    expect(stripPng(wide)).toBeNull();

    const stripped = pngWithoutMetadata(wide)!;

    expect(typesIn(stripped)).not.toContain('eXIf');
    expect(await sharp(stripped).metadata()).toMatchObject({ width: 16_385, height: 1 });
  });

  it('has nothing to say about another format', () => {
    expect(pngWithoutMetadata(VALID_JPEG_BUFFER)).toBeNull();
  });
});

describe('isFastCompressedPng', () => {
  it('tells the quickest compression from the others', async () => {
    expect(isFastCompressedPng(await encode(1))).toBe(true);
    expect(isFastCompressedPng(await encode(6))).toBe(false);
    expect(isFastCompressedPng(await encode(9))).toBe(false);
  });

  it('takes nothing but a PNG for one', () => {
    expect(isFastCompressedPng(VALID_JPEG_BUFFER)).toBe(false);
    expect(isFastCompressedPng(Buffer.concat([VALID_PNG_BUFFER.subarray(0, 33), chunk('IEND')]))).toBe(false);
  });
});
