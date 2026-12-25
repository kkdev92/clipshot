/**
 * Saving when Sharp cannot load
 *
 * Nothing can be converted or resized then, so the image is saved at the size
 * and in the format the clipboard gave it in, and named for that. Its metadata
 * is left out all the same, unless it is a file.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { createMockLogger } from '@kkdev92/vscode-ext-kit/testing';
import { ImageProcessor, type ImageProcessorOptions } from '../../src/image/image-processor';
import { clearSequenceCache } from '../../src/image/path-generator';
import type { ImageFormat, SavedFormat } from '../../src/core/types';
import { fileUri } from '../helpers/uri';

vi.mock('sharp', () => {
  throw new Error('native module unavailable');
});

const OWNER = 'somebody';

/** An image in the given format, made with the real Sharp the test has. */
async function imageIn(format: SavedFormat, isSigned = false): Promise<Buffer> {
  const { default: sharp } = await vi.importActual<typeof import('sharp')>('sharp');
  const image = sharp({ create: { width: 2, height: 2, channels: 3, background: '#ff0000' } });
  return (isSigned ? image.withExif({ IFD0: { Copyright: OWNER } }) : image)
    .toFormat(format as ImageFormat)
    .toBuffer();
}

function optionsFor(format: ImageFormat): ImageProcessorOptions {
  return {
    format,
    jpegQuality: 80,
    webpQuality: 80,
    maxFileSizeMB: 10,
    resizeMode: 'off',
    maxWidth: null,
    maxHeight: null,
  };
}

describe('Saving without Sharp', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'clipshot-fallback-'));
    clearSequenceCache();
  });

  afterEach(async () => {
    clearSequenceCache();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('cannot load Sharp in this test file', async () => {
    expect(await new ImageProcessor(fileUri(root)).isSharpAvailable()).toBe(false);
  });

  it.each([
    // [clipboard image, requested format, saved as]
    ['png', 'png', 'png'],
    ['jpeg', 'jpeg', 'jpeg'],
    ['png', 'jpeg', 'png'],
    ['png', 'webp', 'png'],
    ['jpeg', 'png', 'jpeg'],
  ] as const)('saves a %s image, with %s asked for, as %s', async (input, requested, saved) => {
    const image = await imageIn(input);
    const logger = createMockLogger(vi);

    const result = await new ImageProcessor(fileUri(root), logger).processAndSave(
      image,
      '.clipshot',
      'image_${seq3}',
      optionsFor(requested)
    );

    expect(result.format).toBe(saved);
    expect(result.fileName).toBe(`image_001.${saved}`);
    expect(await fs.readFile(result.absolutePath)).toEqual(image);
    if (saved !== requested) {
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('needs Sharp'));
    }
  });

  it.each([
    ['png', false],
    ['jpeg', false],
    ['png', true],
    ['jpeg', true],
    ['webp', true],
    ['gif', true],
  ] as const)('saves the metadata of a %s image only with a file (%s)', async (format, isFile) => {
    const image = await imageIn(format, true);

    const { absolutePath } = await new ImageProcessor(fileUri(root)).processAndSave(
      image,
      '.clipshot',
      'image_${seq3}',
      { ...optionsFor('png'), isFile }
    );

    const saved = await fs.readFile(absolutePath);
    if (isFile) {
      expect(saved).toEqual(image);
    } else {
      expect(image.includes(OWNER)).toBe(true);
      expect(saved.includes(OWNER)).toBe(false);
    }
  });

  // The metadata cannot be told from the rest there, and a bitmap is nothing
  // that somebody who asked for a PNG wants
  it.each([
    ['BMP', () => Promise.resolve(Buffer.concat([Buffer.from('BM'), Buffer.alloc(62)]))],
    ['WEBP', () => imageIn('webp')],
    ['GIF', () => imageIn('gif')],
  ])('refuses a %s image, and writes nothing', async (format, create) => {
    await expect(
      new ImageProcessor(fileUri(root)).processAndSave(
        await create(),
        '.clipshot',
        'image_${seq3}',
        optionsFor('png')
      )
    ).rejects.toThrow(`the image is ${format}`);

    expect(await fs.readdir(root)).toEqual([]);
  });
});
