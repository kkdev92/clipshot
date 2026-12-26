/**
 * Image processor
 *
 * Saves an image as it came where that is what was asked for, and decodes it
 * with Sharp only to convert it, to resize it, or to compress it better.
 */

import * as vscode from 'vscode';
import type {
  ImageFormat,
  ProcessedImage,
  ImageDimensions,
  ResizeMode,
  SavedFormat,
  Logger,
} from '../core/types';
import { LIMITS } from '../core/constants';
import { ImageProcessingError, FileSizeLimitError, toErrorFields } from '../core/errors';
import { detectImageFormat, type DetectedFormat } from './image-format';
import { toImageFile } from './image-file';
import { fingerprintOf } from './fingerprint';
import { PathGenerator } from './path-generator';
import { FileWriter } from './file-writer';
import { jpegWithoutMetadata } from './jpeg';
import {
  hasDeepColors,
  isFastCompressedPng,
  pngWithoutMetadata,
  readPngDimensions,
  stripPng,
} from './png';
import { writeRemoteFile } from './remote-file';
import { documentVariables, resolveDirectory, timeVariables } from './variables';

// Sharp is dynamically imported to handle cases where it's not available

/**
 * Output information returned by Sharp's toBuffer({ resolveWithObject: true })
 */
type OutputInfo = {
  format: string;
  width: number;
  height: number;
  channels: number;
  size: number;
};

/**
 * Sharp instance type for processing pipeline
 */
type SharpInstance = {
  metadata(): Promise<{ autoOrient: ImageDimensions }>;
  autoOrient(): SharpInstance;
  resize(width?: number | null, height?: number | null, options?: {
    fit?: 'contain' | 'cover' | 'fill' | 'inside' | 'outside';
    withoutEnlargement?: boolean;
  }): SharpInstance;
  png(options?: {
    compressionLevel?: number;
    progressive?: boolean;
    palette?: boolean;
  }): SharpInstance;
  jpeg(options?: { quality?: number; progressive?: boolean; mozjpeg?: boolean }): SharpInstance;
  webp(options?: { quality?: number; lossless?: boolean }): SharpInstance;
  toBuffer(): Promise<Buffer>;
  toBuffer(options: { resolveWithObject: true }): Promise<{ data: Buffer; info: OutputInfo }>;
};

type SharpModule = {
  default: ((input: Buffer) => SharpInstance) & {
    cache?: (enabled: boolean) => unknown;
  };
};

let sharpLoad: Promise<SharpModule | null> | null = null;
let sharpLoadError: unknown = null;

/**
 * Try to load Sharp module
 *
 * Every caller waits for the same attempt. A second call made while the first
 * import was still running used to get no module, and so took the path for a
 * Sharp that cannot load.
 */
function loadSharp(): Promise<SharpModule | null> {
  sharpLoad ??= importSharp();
  return sharpLoad;
}

async function importSharp(): Promise<SharpModule | null> {
  try {
    // Dynamic import to handle cases where Sharp is not available. No cast:
    // `bundler` resolution reads sharp's own types, which already match.
    const sharpModule = await import('sharp');

    // Each paste runs a one-shot pipeline that never hits libvips'
    // operation cache; disable it so the long-lived extension host
    // doesn't hold cached operations (up to ~50MB) between pastes.
    try {
      sharpModule.default.cache?.(false);
    } catch {
      // Cache configuration is best-effort
    }

    return sharpModule;
  } catch (error) {
    // Sharp not available - save error for later retrieval
    sharpLoadError = error;
    return null;
  }
}

/**
 * Get the error that occurred when loading Sharp (if any)
 */
export function getSharpLoadError(): unknown {
  return sharpLoadError;
}

/** Width and height of an image as it is shown, or null when nothing can tell. */
export async function measureImage(buffer: Buffer): Promise<ImageDimensions | null> {
  const sharp = await loadSharp();
  if (sharp === null) {
    return readPngDimensions(buffer);
  }
  try {
    return (await sharp.default(buffer).metadata()).autoOrient;
  } catch {
    return null;
  }
}

/**
 * Image processing options
 */
export interface ImageProcessorOptions {
  /** Width of `${seq3}` in the file name (default 3) */
  sequenceDigits?: number;
  /** Output format */
  format: ImageFormat;
  /** JPEG quality (1-100) */
  jpegQuality: number;
  /** WebP quality (1-100) */
  webpQuality: number;
  /** Whether a WebP image keeps every pixel as it is (default false) */
  webpLossless?: boolean;
  /** Whether a PNG gets no more than 256 colors, where that makes it smaller (default false) */
  pngPalette?: boolean;
  /** Maximum size in MB of the file that is saved */
  maxFileSizeMB: number;
  /** Resize mode */
  resizeMode: ResizeMode;
  /** Maximum width in pixels (null = no limit) */
  maxWidth: number | null;
  /** Maximum height in pixels (null = no limit) */
  maxHeight: number | null;
  /**
   * Whether the image is a file that was copied (default false)
   *
   * Somebody chose the format of such an image, so it stays in it unless the
   * settings name another one. A photo would be several times its size as a
   * PNG, which is what `format` says when nobody has touched the setting.
   */
  isFile?: boolean;
  /**
   * The file that is pasted into, for the variables that name it. Left out for
   * a document without a name, and where there is none.
   */
  document?: vscode.Uri | undefined;
  /**
   * The time for the names (default: now). The images of one paste have it in
   * common, or the numbers in their names would start again with every second.
   */
  date?: Date;
}

/** An image ready to be written, and what it is. */
interface EncodedImage {
  readonly buffer: Buffer;
  /** Null when nothing had to know them. */
  readonly dimensions: ImageDimensions | null;
  readonly format: SavedFormat;
}

/**
 * Formats that a browser shows and that are never decoded here. An animation
 * would stop and a drawing would turn into pixels; the other two Sharp does
 * not read.
 */
const NEVER_DECODED: ReadonlySet<DetectedFormat> = new Set(['gif', 'svg', 'bmp', 'ico']);

/** The format an image is saved in, from what it is and what the settings say. */
function formatToSave(source: DetectedFormat | null, options: ImageProcessorOptions): SavedFormat {
  if (options.isFile !== true || source === null || source === 'tiff') {
    return options.format;
  }
  return NEVER_DECODED.has(source) || options.format === 'png' ? source : options.format;
}

/** @throws FileSizeLimitError if there is more data than that */
function assertSize(data: Buffer, maxSizeMB: number): void {
  const sizeMB = data.length / (1024 * 1024);
  if (sizeMB > maxSizeMB) {
    throw new FileSizeLimitError(sizeMB, maxSizeMB);
  }
}

/** Whether the settings limit the size of an image at all. */
function isBounded(options: ImageProcessorOptions): boolean {
  return options.resizeMode === 'fit' && (options.maxWidth !== null || options.maxHeight !== null);
}

/** Whether an image of this size has to be made smaller. */
function exceedsBounds(size: ImageDimensions, options: ImageProcessorOptions): boolean {
  return (
    isBounded(options) &&
    ((options.maxWidth !== null && size.width > options.maxWidth) ||
      (options.maxHeight !== null && size.height > options.maxHeight))
  );
}

/**
 * Image processor class
 */
export class ImageProcessor {
  private readonly folder: vscode.Uri;
  private readonly pathGenerator = new PathGenerator();
  private readonly logger?: Logger;

  /**
   * @param folder - The workspace folder that images are saved in
   * @param logger - Logger instance
   */
  constructor(folder: vscode.Uri, logger?: Logger) {
    this.folder = folder;
    this.logger = logger;
  }

  /**
   * Process and save an image
   *
   * @param imageBuffer - Raw image data
   * @param saveDirectory - Directory to save to, from the workspace folder;
   *   can contain variables
   * @param fileNamePattern - File name pattern
   * @param options - Processing options
   * @returns Processed image result
   */
  async processAndSave(
    imageBuffer: Buffer,
    saveDirectory: string,
    fileNamePattern: string,
    options: ImageProcessorOptions
  ): Promise<ProcessedImage> {
    this.logger?.debug('Starting image processing', {
      inputSize: imageBuffer.length,
      format: options.format,
      resizeMode: options.resizeMode,
    });

    const date = options.date ?? new Date();
    const document = documentVariables(options.document, this.folder);
    const directory = resolveDirectory(saveDirectory, { ...document, ...timeVariables(date) });

    // What the settings limit is the file that is saved, and an image can get
    // much smaller on the way. This is only to not decode just anything.
    assertSize(imageBuffer, LIMITS.MAX_FILE_SIZE_MB);

    // Process the image
    const { buffer: processedBuffer, dimensions, format } = await this.encode(imageBuffer, options);

    this.logger?.debug('Image processed', {
      outputSize: processedBuffer.length,
      dimensions,
    });

    assertSize(processedBuffer, options.maxFileSizeMB);

    // Generate the file names to try, in order, with the extension of the
    // format actually written
    const fileNames = this.pathGenerator.generateFileNames(
      fileNamePattern,
      format,
      date,
      options.sequenceDigits,
      {
        documentBaseName: document.documentBaseName || 'image',
        documentFileName: document.documentFileName || 'image',
        documentExtName: document.documentExtName,
      }
    );

    // Write the file, under the first of the names that is free
    const target = vscode.Uri.joinPath(this.folder, directory, fileNames(0));
    const file = toImageFile(await this.write(target, processedBuffer, fileNames), this.folder);

    this.logger?.debug('Image file written', {
      path: file.relativePath,
      size: processedBuffer.length,
    });

    return {
      ...file,
      fileSize: processedBuffer.length,
      fingerprint: fingerprintOf(processedBuffer),
      format,
      dimensions,
    };
  }

  /** @returns The address the image was written to */
  private async write(
    target: vscode.Uri,
    data: Buffer,
    nextName: (attempt: number) => string
  ): Promise<vscode.Uri> {
    if (this.folder.scheme !== 'file') {
      return writeRemoteFile(this.folder, target, data, nextName);
    }
    const writer = new FileWriter(this.folder.fsPath);
    const { absolutePath } = await writer.writeAtomic(target.fsPath, data, { nextName });
    return vscode.Uri.file(absolutePath);
  }

  /**
   * Turn an image into the bytes to save
   *
   * An image is decoded for a reason only: another format, a smaller size, or
   * a better compression. When Sharp cannot load, it is saved as it came,
   * whatever was asked for.
   *
   * @param buffer - Raw image data buffer
   * @param options - Processing options (format, quality, size)
   */
  private async encode(buffer: Buffer, options: ImageProcessorOptions): Promise<EncodedImage> {
    const source = detectImageFormat(buffer);
    const format = formatToSave(source, options);

    const received = source === format ? this.takeAsReceived(buffer, format, options) : null;
    if (received !== null && !(await this.mustShrink(received, options))) {
      const isWorthwhile =
        options.isFile !== true &&
        format === 'png' &&
        (options.pngPalette === true ||
          (isFastCompressedPng(received.buffer) && !hasDeepColors(received.buffer)));
      return isWorthwhile ? this.compressAgain(received, options) : received;
    }

    const sharp = await loadSharp();
    if (sharp === null) {
      this.reportMissingSharp();
      return received ?? this.processWithoutSharp(buffer, source, options);
    }
    return this.processWithSharp(sharp, buffer, {
      ...options,
      format: format === 'jpeg' || format === 'webp' ? format : options.format,
    });
  }

  /**
   * An image that is in the right format already, without decoding it
   *
   * A copied file is saved byte for byte. An image that came as data has its
   * metadata left out: a PNG by leaving it out of the copy, a JPEG or WebP
   * image, which returns null here, by being written with the quality of the
   * settings.
   */
  private takeAsReceived(
    buffer: Buffer,
    format: SavedFormat,
    options: ImageProcessorOptions
  ): EncodedImage | null {
    if (options.isFile === true) {
      return { buffer, dimensions: readPngDimensions(buffer), format };
    }
    const png = format === 'png' ? stripPng(buffer) : null;
    return png === null ? null : { ...png, format };
  }

  /** Whether an image that could be saved as it is has to be made smaller first. */
  private async mustShrink(image: EncodedImage, options: ImageProcessorOptions): Promise<boolean> {
    if (!isBounded(options) || NEVER_DECODED.has(image.format)) {
      return false;
    }
    if (image.dimensions === null && (await loadSharp()) === null) {
      this.reportMissingSharp();
    }
    const size = image.dimensions ?? (await measureImage(image.buffer));
    return size !== null && exceedsBounds(size, options);
  }

  /** Compresses a PNG better than it came, and keeps the smaller of the two. */
  private async compressAgain(
    received: EncodedImage,
    options: ImageProcessorOptions
  ): Promise<EncodedImage> {
    const sharp = await loadSharp();
    if (sharp === null) {
      return received;
    }
    try {
      const again = await this.processWithSharp(sharp, received.buffer, options);
      return again.buffer.length < received.buffer.length ? again : received;
    } catch (error) {
      // What came can be saved, so a second pass that fails is no reason to
      // fail the paste
      this.logger?.warn('Could not compress the image again', toErrorFields(error));
      return received;
    }
  }

  /** Says why nothing is converted or resized, and what Sharp failed on. */
  private reportMissingSharp(): void {
    this.logger?.warn('Sharp is not available - resize and format conversion will be skipped');
    const loadError = getSharpLoadError();
    if (loadError !== null && loadError !== undefined) {
      this.logger?.error('Sharp failed to load', loadError, { context: 'sharp-load' });
    }
  }

  /**
   * Process image using Sharp library
   *
   * Uses an efficient single-pipeline approach:
   * 1. Create Sharp instance with input buffer
   * 2. Apply resize if mode='fit' and dimensions specified
   * 3. Apply format conversion with quality settings
   * 4. Output buffer with metadata in one operation using toBuffer({ resolveWithObject: true })
   *
   * ## Resize Behavior
   * - mode='off': No resize applied, original dimensions preserved
   * - mode='fit': Fits image within maxWidth/maxHeight bounds
   *   - Maintains aspect ratio using 'inside' fit
   *   - Does NOT upscale images smaller than bounds (withoutEnlargement: true)
   *   - If only maxWidth specified: constrains width, height scales proportionally
   *   - If only maxHeight specified: constrains height, width scales proportionally
   *   - If both specified: constrains to fit within both bounds
   *
   * ## Why 'inside' fit mode?
   * - 'inside': Image fits entirely within bounds, preserving aspect ratio (chosen)
   * - 'contain': Same as 'inside' but may add padding (not wanted)
   * - 'cover': Fills bounds but may crop (not wanted for screenshots)
   * - 'fill': Stretches to fit, distorts aspect ratio (not wanted)
   *
   * ## Dimension Rounding
   * Final dimensions may vary ±1 pixel due to aspect ratio calculation rounding.
   * Sharp handles this internally to maintain integer pixel dimensions.
   *
   * @param sharp - Sharp module reference
   * @param buffer - Raw image data buffer
   * @param options - Processing options including format, quality, and resize settings
   * @returns Processed buffer and FINAL dimensions (post-resize, post-format-conversion)
   * @throws ImageProcessingError with context about processing failure
   */
  private async processWithSharp(
    sharp: SharpModule,
    buffer: Buffer,
    options: ImageProcessorOptions
  ): Promise<EncodedImage> {
    try {
      // Create single Sharp pipeline for efficient processing. A photo says
      // which way up it is in its metadata, which is not written: turn it first.
      let pipeline = sharp.default(buffer).autoOrient();

      // Apply resize if mode is 'fit' and dimensions are specified
      if (options.resizeMode === 'fit' && (options.maxWidth !== null || options.maxHeight !== null)) {
        pipeline = pipeline.resize(
          options.maxWidth ?? undefined,
          options.maxHeight ?? undefined,
          {
            fit: 'inside',           // Maintain aspect ratio, fit within bounds
            withoutEnlargement: true // Don't upscale small images
          }
        );
      }

      // Apply format conversion
      pipeline = this.applyFormatConversion(pipeline, options);

      // Get processed buffer with output info (includes final dimensions)
      // This is more efficient than calling metadata() separately
      const { data: processedBuffer, info } = await pipeline.toBuffer({ resolveWithObject: true });

      // Extract final dimensions from output info
      const dimensions: ImageDimensions | null =
        info.width > 0 && info.height > 0
          ? { width: info.width, height: info.height }
          : null;

      return { buffer: processedBuffer, dimensions, format: options.format };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new ImageProcessingError(
        `Sharp processing failed: ${errorMessage} (format: ${options.format}, resize: ${options.resizeMode})`
      );
    }
  }

  /**
   * Apply format conversion to Sharp pipeline
   *
   * @param pipeline - Sharp pipeline instance
   * @param options - Processing options with format and quality settings
   * @returns Sharp pipeline with format conversion applied
   */
  private applyFormatConversion(
    pipeline: SharpInstance,
    options: ImageProcessorOptions
  ): SharpInstance {
    switch (options.format) {
      case 'png':
        return pipeline.png({
          compressionLevel: 6,
          progressive: false,
          palette: options.pngPalette === true,
        });
      case 'webp':
        return pipeline.webp(
          options.webpLossless === true ? { lossless: true } : { quality: options.webpQuality }
        );
      case 'jpeg':
      default:
        return pipeline.jpeg({
          quality: options.jpegQuality,
          progressive: true,
          mozjpeg: true,
        });
    }
  }

  /**
   * Fallback processing without Sharp library
   *
   * When Sharp is unavailable (e.g., ARM64 without prebuilt binaries),
   * this method provides basic functionality:
   * - Validates the buffer contains a valid image
   * - Extracts PNG dimensions from header if possible
   * - Saves the image without format conversion, in the format it is in: a
   *   file as it is, and a PNG or JPEG that came as data without its metadata
   *
   * Note: Format conversion and resize are NOT available in this mode, which
   * the caller has logged.
   *
   * @param buffer - Raw image data buffer
   * @param source - The format it is in
   * @param options - Processing options (format conversion/resize not supported)
   * @returns The image, extracted dimensions (if PNG), and its format
   * @throws ImageProcessingError if buffer is not a valid image, or not one
   *   that can be saved without decoding it
   */
  private processWithoutSharp(
    buffer: Buffer,
    source: DetectedFormat | null,
    options: ImageProcessorOptions
  ): EncodedImage {
    if (source === null) {
      throw new ImageProcessingError(
        'Invalid image data',
        vscode.l10n.t('The clipboard data is not a valid image')
      );
    }

    const image = this.withoutDecoding(buffer, source, options);
    if (source === 'tiff' || image === null) {
      throw new ImageProcessingError(
        `Sharp is not available, and the image is ${source.toUpperCase()}`,
        vscode.l10n.t(
          'This image has to be converted to be saved, and the bundled sharp binary did not load'
        )
      );
    }
    // It is saved as the format it is in: named for the requested format, a PNG
    // would sit behind a .jpeg extension
    if (source !== options.format) {
      this.logger?.warn(`Saving the image as ${source}: converting it to ${options.format} needs Sharp`);
    }
    return { buffer: image, dimensions: readPngDimensions(image), format: source };
  }

  /** What is saved of an image as it is, or null when it has to be converted. */
  private withoutDecoding(
    buffer: Buffer,
    source: DetectedFormat,
    { isFile }: ImageProcessorOptions
  ): Buffer | null {
    if (isFile === true) {
      return source === 'bmp' ? null : buffer;
    }
    switch (source) {
      case 'png':
        return pngWithoutMetadata(buffer);
      case 'jpeg':
        return jpegWithoutMetadata(buffer);
      default:
        return null;
    }
  }

  /**
   * Start loading Sharp when no image can be saved without it
   *
   * Loading takes a moment, and so does a clipboard tool: they can run at the
   * same time. With settings that leave most images as they are, there is
   * nothing to load it for.
   */
  prepare(options: ImageProcessorOptions): void {
    if (options.format !== 'png' || options.pngPalette === true || isBounded(options)) {
      void this.isSharpAvailable();
    }
  }

  /**
   * Check if Sharp is available
   */
  async isSharpAvailable(): Promise<boolean> {
    const sharp = await loadSharp();
    return sharp !== null;
  }
}
