/**
 * Custom error classes for ClipShot extension
 *
 * Each has two texts. `message` is for the log, and is always English.
 * `userMessage` is for a notification, in the language of VS Code.
 */

import * as vscode from 'vscode';

/**
 * Base error class for extension-specific errors
 */
export class ClipShotError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly userMessage?: string
  ) {
    super(message);
    this.name = 'ClipShotError';
    // Restore prototype chain (needed for instanceof checks with custom Error classes)
    Object.setPrototypeOf(this, ClipShotError.prototype);
  }
}

/**
 * Error thrown when clipboard operations fail
 */
export class ClipboardError extends ClipShotError {
  constructor(message: string, userMessage?: string) {
    super(message, 'CLIPBOARD_ERROR', userMessage ?? vscode.l10n.t('Failed to read clipboard'));
    this.name = 'ClipboardError';
    Object.setPrototypeOf(this, ClipboardError.prototype);
  }
}

/**
 * Error thrown when no image is found in clipboard
 */
export class NoImageError extends ClipShotError {
  constructor() {
    super('No image found in clipboard', 'NO_IMAGE', vscode.l10n.t('No image in clipboard'));
    this.name = 'NoImageError';
    Object.setPrototypeOf(this, NoImageError.prototype);
  }
}

/**
 * Error thrown when image processing fails
 */
export class ImageProcessingError extends ClipShotError {
  constructor(message: string, userMessage?: string) {
    super(message, 'IMAGE_PROCESSING_ERROR', userMessage ?? vscode.l10n.t('Failed to process image'));
    this.name = 'ImageProcessingError';
    Object.setPrototypeOf(this, ImageProcessingError.prototype);
  }
}

/**
 * Error thrown when file operations fail
 */
export class FileOperationError extends ClipShotError {
  constructor(message: string, userMessage?: string) {
    super(message, 'FILE_OPERATION_ERROR', userMessage ?? vscode.l10n.t('Failed to save image'));
    this.name = 'FileOperationError';
    Object.setPrototypeOf(this, FileOperationError.prototype);
  }
}

/**
 * Error thrown when configuration validation fails
 */
export class ConfigurationError extends ClipShotError {
  constructor(
    message: string,
    public readonly invalidFields: string[],
    userMessage?: string
  ) {
    super(message, 'CONFIGURATION_ERROR', userMessage ?? vscode.l10n.t('Invalid configuration'));
    this.name = 'ConfigurationError';
    Object.setPrototypeOf(this, ConfigurationError.prototype);
  }
}

/**
 * Error thrown when path validation fails (security)
 */
export class PathValidationError extends ClipShotError {
  constructor(message: string, userMessage?: string) {
    super(message, 'PATH_VALIDATION_ERROR', userMessage ?? vscode.l10n.t('Invalid path'));
    this.name = 'PathValidationError';
    Object.setPrototypeOf(this, PathValidationError.prototype);
  }
}

/**
 * Error thrown when file size exceeds limit
 */
export class FileSizeLimitError extends ClipShotError {
  constructor(actualSizeMB: number, maxSizeMB: number) {
    super(
      `File size ${actualSizeMB.toFixed(2)}MB exceeds limit ${maxSizeMB}MB`,
      'FILE_SIZE_LIMIT',
      vscode.l10n.t('Image too large ({0}MB > {1}MB)', actualSizeMB.toFixed(1), maxSizeMB)
    );
    this.name = 'FileSizeLimitError';
    Object.setPrototypeOf(this, FileSizeLimitError.prototype);
  }
}

/**
 * Error thrown when platform is not supported
 */
export class PlatformNotSupportedError extends ClipShotError {
  constructor(platform: string) {
    super(
      `Platform '${platform}' is not supported`,
      'PLATFORM_NOT_SUPPORTED',
      vscode.l10n.t('This platform ({0}) is not supported', platform)
    );
    this.name = 'PlatformNotSupportedError';
    Object.setPrototypeOf(this, PlatformNotSupportedError.prototype);
  }
}

/** Whether VS Code has found nothing at an address, and not failed to look. */
export function isFileNotFound(error: unknown): boolean {
  return (error as Partial<vscode.FileSystemError> | undefined)?.code === 'FileNotFound';
}

/**
 * Error thrown when there is no folder an image could go into
 */
export class NoWorkspaceError extends ClipShotError {
  /**
   * @param isInDocument - Whether the paste goes into a document, which would
   *   have a folder if it was saved
   */
  constructor(isInDocument = false) {
    super(
      'No workspace folder is open',
      'NO_WORKSPACE',
      isInDocument
        ? vscode.l10n.t(
            'There is no folder for the image. Save this document first, or open a folder'
          )
        : vscode.l10n.t('There is no folder for the image. Open one first')
    );
    this.name = 'NoWorkspaceError';
    Object.setPrototypeOf(this, NoWorkspaceError.prototype);
  }
}

/**
 * Type guard to check if an error is a ClipShotError
 */
export function isClipShotError(error: unknown): error is ClipShotError {
  return error instanceof ClipShotError;
}

/**
 * Convert an unknown thrown value into structured logger fields
 *
 * `logger.error()` accepts an unknown directly, but the other levels take
 * (message, fields), so a caught error logged as a warning still has to be
 * normalized before it can be attached to the entry.
 *
 * @param error - The caught value
 * @returns Fields describing the error, ready to pass as the logger's second argument
 */
export function toErrorFields(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      error: error.message,
      errorName: error.name,
      ...(error.stack !== undefined && { stack: error.stack }),
    };
  }
  return { error: String(error) };
}

/**
 * Get user-friendly error message from any error
 */
export function getUserErrorMessage(error: unknown): string {
  if (isClipShotError(error)) {
    return error.userMessage ?? error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return vscode.l10n.t('An unknown error occurred');
}
