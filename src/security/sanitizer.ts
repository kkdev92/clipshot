/**
 * Input sanitization utilities for security
 * Prevents command injection and other security vulnerabilities
 */

import * as os from 'os';
import type { Platform } from '../core/types';
import { WINDOWS_RESERVED_NAMES, LIMITS } from '../core/constants';

/**
 * Get current platform
 */
export function getPlatform(): Platform {
  const platform = os.platform();
  if (platform === 'win32' || platform === 'darwin' || platform === 'linux') {
    return platform;
  }
  // Default to linux for other Unix-like systems
  return 'linux';
}

/**
 * Encode a PowerShell script to Base64 for safe execution
 * Uses UTF-16LE encoding as required by PowerShell's -EncodedCommand
 *
 * @param script - The PowerShell script to encode
 * @returns Base64-encoded script
 */
export function encodePowerShellCommand(script: string): string {
  // PowerShell -EncodedCommand expects UTF-16LE (Little Endian Unicode)
  const buffer = Buffer.from(script, 'utf16le');
  return buffer.toString('base64');
}

/**
 * Shorten a string to at most `maxBytes` of UTF-8, whole characters only.
 *
 * Slicing by `length` counts UTF-16 units: it lets a name in a non-Latin
 * script through at three bytes a character, and it can cut an emoji in half,
 * leaving a lone surrogate, which UTF-8 cannot encode.
 *
 * @param value - The string to shorten
 * @param maxBytes - The most UTF-8 bytes the result may take
 * @returns The longest prefix of whole characters that fits
 */
export function truncateUtf8(value: string, maxBytes: number): string {
  let result = '';
  let bytes = 0;
  for (const character of value) {
    const size = Buffer.byteLength(character, 'utf8');
    if (bytes + size > maxBytes) {
      break;
    }
    result += character;
    bytes += size;
  }
  return result;
}

/**
 * Sanitize a file name by removing dangerous characters
 * Works cross-platform
 *
 * @param fileName - The file name to sanitize
 * @returns Sanitized file name
 */
export function sanitizeFileName(fileName: string): string {
  const platform = getPlatform();
  let sanitized = fileName;

  // Remove control characters
  // eslint-disable-next-line no-control-regex
  sanitized = sanitized.replace(/[\x00-\x1f\x7f-\x9f]/g, '');

  // Remove characters that are problematic on any platform
  // This includes Windows-invalid characters and shell metacharacters
  sanitized = sanitized.replace(/[<>:"/\\|?*]/g, '');

  // Platform-specific sanitization
  if (platform === 'win32') {
    // Remove trailing dots and spaces (Windows doesn't allow these)
    sanitized = sanitized.replace(/[.\s]+$/, '');
  }

  // Replace consecutive spaces with single space
  sanitized = sanitized.replace(/\s+/g, ' ').trim();

  // Handle Windows reserved names
  if (platform === 'win32') {
    const upperName = sanitized.toUpperCase().replace(/\.[^.]*$/, ''); // Remove extension
    if (WINDOWS_RESERVED_NAMES.includes(upperName as typeof WINDOWS_RESERVED_NAMES[number])) {
      sanitized = `_${sanitized}`;
    }
  }

  // Truncate to max length, counted in UTF-8 bytes: Linux and macOS file
  // systems limit a name in bytes, not in characters
  if (Buffer.byteLength(sanitized, 'utf8') > LIMITS.MAX_FILE_NAME_LENGTH) {
    // Preserve extension if present
    const lastDot = sanitized.lastIndexOf('.');
    if (lastDot > 0 && lastDot > sanitized.length - 10) {
      const ext = sanitized.slice(lastDot);
      const name = truncateUtf8(
        sanitized.slice(0, lastDot),
        LIMITS.MAX_FILE_NAME_LENGTH - Buffer.byteLength(ext, 'utf8')
      );
      sanitized = name + ext;
    } else {
      sanitized = truncateUtf8(sanitized, LIMITS.MAX_FILE_NAME_LENGTH);
    }
  }

  // If nothing left, use a default name
  if (sanitized.length === 0) {
    sanitized = 'image';
  }

  return sanitized;
}

/**
 * Escape a string for safe use in shell commands
 * Platform-specific escaping
 *
 * @param input - The string to escape
 * @returns Escaped string
 */
export function escapeShellArg(input: string): string {
  const platform = getPlatform();

  if (platform === 'win32') {
    // For Windows cmd.exe, use double quotes and escape special chars
    // This is a fallback - prefer encodePowerShellCommand for PowerShell
    return `"${input.replace(/"/g, '""')}"`;
  } else {
    // For Unix shells, use single quotes (most characters are literal inside single quotes)
    // Only single quotes need to be escaped
    return `'${input.replace(/'/g, "'\\''")}'`;
  }
}
