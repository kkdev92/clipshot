/**
 * Leaving the metadata out of a JPEG, without decoding it
 */

import { describe, it, expect } from 'vitest';
import sharp, { type JpegOptions } from 'sharp';
import { jpegWithoutMetadata } from '../../src/image/jpeg';
import { VALID_PNG_BUFFER } from '../helpers/image-fixtures';

function segment(marker: number, data: string | Buffer): Buffer {
  const content = typeof data === 'string' ? Buffer.from(data, 'latin1') : data;
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(content.length + 2, 2);
  return Buffer.concat([head, content]);
}

/** Noise, so that there is a 0xff in the pixels as well. */
async function encode(options: JpegOptions = {}, orientation?: number): Promise<Buffer> {
  const [width, height] = [64, 48];
  const pixels = Buffer.from(
    Array.from({ length: width * height * 3 }, (_, index) => (index * 7919 + (index >> 3) * 104729) % 256)
  );
  const image = sharp(pixels, { raw: { width, height, channels: 3 } });
  return (orientation === undefined ? image : image.withMetadata({ orientation }))
    .jpeg(options)
    .toBuffer();
}

/** An image with more segments right after its start. */
function withSegments(image: Buffer, ...segments: Buffer[]): Buffer {
  return Buffer.concat([image.subarray(0, 2), ...segments, image.subarray(2)]);
}

async function pixelsOf(image: Buffer): Promise<Buffer> {
  return sharp(image).raw().toBuffer();
}

describe('jpegWithoutMetadata', () => {
  it.each<[string, JpegOptions]>([
    ['a plain one', {}],
    ['a progressive one', { progressive: true }],
    ['a small one', { quality: 10, chromaSubsampling: '4:4:4' }],
  ])('gives %s without metadata back as it is', async (_case, options) => {
    const image = await encode(options);

    expect(jpegWithoutMetadata(image)?.equals(image)).toBe(true);
  });

  it('leaves out what a camera or an editor writes, and what comes after the image', async () => {
    const image = await encode();
    const signed = Buffer.concat([
      withSegments(
        image,
        segment(0xe1, 'Exif\0\0II*\0secret'),
        segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0secret'),
        segment(0xe2, 'MPF\0secret'),
        segment(0xed, 'Photoshop 3.0\0secret'),
        segment(0xfe, 'secret'),
        segment(0xe5, 'secret')
      ),
      Buffer.from('secret'),
    ]);

    expect(jpegWithoutMetadata(signed)?.equals(image)).toBe(true);
  });

  it('keeps what says how to read the pixels', async () => {
    const image = withSegments(
      await encode(),
      segment(0xe2, 'ICC_PROFILE\0\u0001\u0001profile'),
      segment(0xee, 'Adobe\0d\0\0\0\0\u0001')
    );

    expect(jpegWithoutMetadata(image)?.equals(image)).toBe(true);
  });

  it.each([1, 3, 6, 8])('keeps which way up a photo is: %i', async (orientation) => {
    const photo = await encode({}, orientation);

    const stripped = jpegWithoutMetadata(withSegments(photo, segment(0xfe, 'secret')))!;

    expect((await sharp(stripped).metadata()).orientation ?? 1).toBe(orientation);
    expect(stripped.includes('secret')).toBe(false);
    expect(await pixelsOf(stripped)).toEqual(await pixelsOf(photo));
  });

  it('reads that in the byte order of either side', async () => {
    const little = Buffer.from('49492a0008000000010012010300010000000600000000000000', 'hex');
    const photo = withSegments(
      await encode(),
      segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), little]))
    );

    expect((await sharp(jpegWithoutMetadata(photo)!).metadata()).orientation).toBe(6);
  });

  it.each([
    ['another format', () => Promise.resolve(VALID_PNG_BUFFER)],
    ['a segment that is longer than the file', async () => (await encode()).subarray(0, 30)],
    ['a file without pixels', async () => (await encode()).subarray(0, 20)],
    ['two images in a row', async () => withSegments(await encode(), await encode())],
  ])('does not know what to do with %s', async (_case, create) => {
    expect(jpegWithoutMetadata(await create())).toBeNull();
  });
});
