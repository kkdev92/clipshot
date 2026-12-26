/**
 * When an image is saved as it came, and when it is written anew
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { randomBytes } from 'crypto';
import sharp, { type Sharp } from 'sharp';
import { createMockLogger } from '@kkdev92/vscode-ext-kit/testing';
import { ImageProcessor, type ImageProcessorOptions } from '../../src/image/image-processor';
import { clearSequenceCache } from '../../src/image/path-generator';
import { isFastCompressedPng } from '../../src/image/png';
import { LIMITS } from '../../src/core/constants';
import { FileSizeLimitError } from '../../src/core/errors';
import type { ProcessedImage } from '../../src/core/types';
import { fileUri } from '../helpers/uri';

const DEFAULTS: ImageProcessorOptions = {
  format: 'png',
  jpegQuality: 80,
  webpQuality: 80,
  maxFileSizeMB: 10,
  resizeMode: 'off',
  maxWidth: null,
  maxHeight: null,
};

/** Every pixel another color, which nothing compresses. */
function noise(width: number, height: number): Sharp {
  return sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } });
}

/** Tiles in a few colors, which compress well when somebody takes the time. */
function tiles(width: number, height: number): Sharp {
  const pixels = Buffer.alloc(width * height * 3);
  for (let at = 0; at < pixels.length; at += 3) {
    const x = (at / 3) % width;
    const y = Math.floor(at / 3 / width);
    pixels.fill(((x >> 2) * 7 + (y >> 2) * 13) % 256, at, at + 3);
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } });
}

describe('Encoding an image', () => {
  let root: string;

  async function save(
    image: Buffer,
    options: Partial<ImageProcessorOptions> = {}
  ): Promise<ProcessedImage & { bytes: Buffer }> {
    const result = await new ImageProcessor(fileUri(root), createMockLogger(vi)).processAndSave(
      image,
      '.clipshot',
      'image_${seq3}',
      { ...DEFAULTS, ...options }
    );
    return { ...result, bytes: await fs.readFile(result.absolutePath) };
  }

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'clipshot-encoding-'));
    clearSequenceCache();
  });

  afterEach(async () => {
    clearSequenceCache();
    await fs.rm(root, { recursive: true, force: true });
  });

  describe('that came as data', () => {
    it('saves a PNG as it came', async () => {
      const image = await tiles(40, 20).png().toBuffer();

      const result = await save(image);

      expect(result.bytes).toEqual(image);
      expect(result.dimensions).toEqual({ width: 40, height: 20 });
    });

    it('leaves the metadata of a PNG out', async () => {
      const image = await tiles(40, 20)
        .withExif({ IFD0: { Copyright: 'somebody' } })
        .png()
        .toBuffer();
      expect(image.includes('somebody')).toBe(true);

      const { bytes } = await save(image);

      expect(bytes.includes('somebody')).toBe(false);
      expect(await sharp(bytes).raw().toBuffer()).toEqual(await tiles(40, 20).raw().toBuffer());
    });

    it('turns a PNG the way up that its metadata says, before that is left out', async () => {
      const image = await tiles(40, 20).withMetadata({ orientation: 6 }).png().toBuffer();

      const { bytes, dimensions } = await save(image);

      expect(dimensions).toEqual({ width: 20, height: 40 });
      expect(await sharp(bytes).raw().toBuffer()).toEqual(
        await sharp(await tiles(40, 20).png().toBuffer()).rotate(90).raw().toBuffer()
      );
      expect((await sharp(bytes).metadata()).orientation).toBeUndefined();
    });

    it('does not take colors away from a PNG with 16 bits for each', async () => {
      const deep = Buffer.from(new Uint16Array(64 * 32 * 3).map((_, at) => at * 7).buffer);
      const image = await sharp(deep, { raw: { width: 64, height: 32, channels: 3, depth: 'ushort' } } as never)
        .toColourspace('rgb16')
        .png({ compressionLevel: 1 })
        .toBuffer();
      expect(isFastCompressedPng(image)).toBe(true);
      expect((await sharp(image).metadata()).depth).toBe('ushort');

      expect((await save(image)).bytes.equals(image)).toBe(true);
    });

    it('compresses a PNG again that was written in a hurry', async () => {
      const image = await tiles(400, 300).png({ compressionLevel: 1 }).toBuffer();
      expect(isFastCompressedPng(image)).toBe(true);

      const { bytes, dimensions } = await save(image);

      expect(bytes.length).toBeLessThan(image.length);
      expect(dimensions).toEqual({ width: 400, height: 300 });
      expect(await sharp(bytes).raw().toBuffer()).toEqual(await tiles(400, 300).raw().toBuffer());
    });

    it('keeps what came when compressing again makes it no smaller', async () => {
      // 16 colors take four bits a pixel. Written anew, each one takes 24.
      const noise = randomBytes(64 * 64).map((value) => (value % 16) * 16);
      const image = await sharp(noise, { raw: { width: 64, height: 64, channels: 1 } })
        .png({ palette: true, colours: 16, compressionLevel: 1 })
        .toBuffer();
      expect(isFastCompressedPng(image)).toBe(true);

      expect((await save(image)).bytes).toEqual(image);
    });

    it('gives a PNG 256 colors at most, on request', async () => {
      const image = await noise(64, 64).png().toBuffer();

      const { bytes, format } = await save(image, { pngPalette: true });

      expect(format).toBe('png');
      expect(bytes.length).toBeLessThan(image.length / 2);
      expect((await sharp(bytes).metadata()).isPalette).toBe(true);
    });

    it('keeps the colors when fewer of them make the file no smaller', async () => {
      const image = await tiles(4, 4).png().toBuffer();

      expect((await save(image, { pngPalette: true })).bytes).toEqual(image);
    });

    it('keeps every pixel of a WebP image, on request', async () => {
      const image = await noise(64, 64).png().toBuffer();
      const pixels = await sharp(image).raw().toBuffer();

      const lossless = await save(image, { format: 'webp', webpLossless: true });
      const lossy = await save(image, { format: 'webp' });

      expect(await sharp(lossless.bytes).raw().toBuffer()).toEqual(pixels);
      expect(await sharp(lossy.bytes).raw().toBuffer()).not.toEqual(pixels);
    });

    it('converts a JPEG image to the format of the settings', async () => {
      const image = await tiles(40, 20).jpeg().toBuffer();

      expect((await save(image)).format).toBe('png');
      expect((await save(image, { format: 'webp' })).format).toBe('webp');
    });

    it('turns a photo the way up its metadata says, before that is gone', async () => {
      const image = await tiles(40, 20).withMetadata({ orientation: 6 }).jpeg().toBuffer();

      const { bytes, dimensions } = await save(image);

      expect(dimensions).toEqual({ width: 20, height: 40 });
      expect((await sharp(bytes).metadata()).orientation).toBeUndefined();
    });
  });

  describe('that came as a file', () => {
    it.each(['png', 'jpeg', 'webp', 'avif', 'gif'] as const)(
      'saves a %s file as it is, metadata included',
      async (format) => {
        const image = await tiles(40, 20)
          .withExif({ IFD0: { Copyright: 'somebody' } })
          .toFormat(format)
          .toBuffer();

        const result = await save(image, { isFile: true });

        expect(result.bytes).toEqual(image);
        expect(result.fileName).toBe(`image_001.${format}`);
      }
    );

    it('does not compress a PNG file again', async () => {
      const image = await tiles(400, 300).png({ compressionLevel: 1 }).toBuffer();

      expect((await save(image, { isFile: true })).bytes).toEqual(image);
    });

    it('leaves the colors of a PNG file alone', async () => {
      const image = await noise(64, 64).png().toBuffer();

      expect((await save(image, { isFile: true, pngPalette: true })).bytes).toEqual(image);
    });

    it('converts a TIFF file, which no browser shows', async () => {
      const image = await tiles(40, 20).tiff().toBuffer();

      const { bytes, fileName } = await save(image, { isFile: true });

      expect(fileName).toBe('image_001.png');
      expect((await sharp(bytes).metadata()).format).toBe('png');
    });

    it('makes one smaller that is over the limits, in its own format', async () => {
      const image = await tiles(40, 20).withMetadata({ orientation: 6 }).jpeg().toBuffer();

      const { dimensions, format } = await save(image, {
        isFile: true,
        resizeMode: 'fit',
        maxWidth: 1000,
        maxHeight: 30,
      });

      // Shown upright it is 20 by 40, and the height is what is over
      expect(dimensions).toEqual({ width: 15, height: 30 });
      expect(format).toBe('jpeg');
    });

    it('goes by the height and the width that a PNG is shown with', async () => {
      const image = await tiles(40, 20).withMetadata({ orientation: 6 }).png().toBuffer();
      const within = (maxWidth: number, maxHeight: number): ReturnType<typeof save> =>
        save(image, { isFile: true, resizeMode: 'fit', maxWidth, maxHeight });

      expect((await within(1000, 30)).dimensions).toEqual({ width: 15, height: 30 });

      const { bytes, dimensions } = await within(30, 60);
      expect(bytes).toEqual(image);
      expect(dimensions).toEqual({ width: 20, height: 40 });
    });

    it('leaves one alone that is within them', async () => {
      const image = await tiles(40, 20).jpeg().toBuffer();

      const { bytes } = await save(image, {
        isFile: true,
        resizeMode: 'fit',
        maxWidth: 40,
        maxHeight: 40,
      });

      expect(bytes).toEqual(image);
    });
  });

  describe('that is large', () => {
    it('takes it when the file that is saved is within the limit', async () => {
      const image = await noise(700, 700).png().toBuffer();
      expect(image.length).toBeGreaterThan(1024 * 1024);

      const { fileSize } = await save(image, {
        maxFileSizeMB: 1,
        resizeMode: 'fit',
        maxWidth: 100,
      });

      expect(fileSize).toBeLessThan(1024 * 1024);
    });

    it('refuses it when that file is over the limit, and saves nothing', async () => {
      const image = await noise(700, 700).png().toBuffer();

      await expect(save(image, { maxFileSizeMB: 1 })).rejects.toThrow(FileSizeLimitError);
      expect(await fs.readdir(root)).toEqual([]);
    });

    it('does not decode just anything to find that out', async () => {
      const image = Buffer.alloc((LIMITS.MAX_FILE_SIZE_MB + 1) * 1024 * 1024);

      await expect(save(image)).rejects.toThrow(FileSizeLimitError);
    });
  });

  describe('prepare', () => {
    it.each([
      ['nothing', {}, 0],
      ['a conversion', { format: 'webp' }, 1],
      ['fewer colors', { pngPalette: true }, 1],
      ['a limit', { resizeMode: 'fit', maxWidth: 100 }, 1],
      ['limits that are turned off', { resizeMode: 'off', maxWidth: 100 }, 0],
    ] as const)('loads Sharp ahead of %s', (_name, options, times) => {
      const processor = new ImageProcessor(fileUri(root));
      const load = vi.spyOn(processor, 'isSharpAvailable');

      processor.prepare({ ...DEFAULTS, ...options });

      expect(load).toHaveBeenCalledTimes(times);
    });
  });
});
