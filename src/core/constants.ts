/**
 * Constants for ClipShot extension
 */

import type { ResizePreset } from './types';

/**
 * Extension identifier used for configuration and commands
 */
export const EXTENSION_ID = 'clipshot';

/**
 * What VS Code knows the extension by
 */
export const MARKETPLACE_ID = `kkdev92.${EXTENSION_ID}`;

/**
 * Extension display name
 */
export const EXTENSION_NAME = 'ClipShot';

/**
 * Command identifiers
 */
export const COMMANDS = {
  PASTE_IMAGE: `${EXTENSION_ID}.pasteImage`,
  ENABLE_IN_TERMINAL: `${EXTENSION_ID}.enableInTerminal`,
  FIND_UNUSED_IMAGES: `${EXTENSION_ID}.findUnusedImages`,
} as const;

/**
 * How the name of an image file ends
 */
export const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico|tiff?)$/i;

/**
 * What the keys are called here, for the messages that name them
 */
export const KEYS =
  process.platform === 'darwin'
    ? { SHORTCUT: 'Cmd+Shift+V', PASTE: 'Cmd+V' }
    : { SHORTCUT: 'Ctrl+Shift+V', PASTE: 'Ctrl+V' };

/**
 * Configuration key prefix
 */
export const CONFIG_PREFIX = EXTENSION_ID;

/**
 * Default configuration values
 */
export const DEFAULTS = {
  ENABLED: true,
  LOG_LEVEL: 'info' as const,
  SAVE_DIRECTORY: '.clipshot',
  FILE_NAME_PATTERN: 'image_${yyyy}${MM}${dd}_${HH}${mm}${ss}_${seq3}',
  SEQUENCE_DIGITS: 3,
  OUTPUT_FORMAT: 'png' as const,
  JPEG_QUALITY: 80,
  WEBP_QUALITY: 80,
  WEBP_LOSSLESS: false,
  PNG_PALETTE: false,
  RESIZE_MODE: 'off' as const,
  RESIZE_MAX_WIDTH: 1200 as number | null,
  RESIZE_MAX_HEIGHT: 1200 as number | null,
  RESIZE_PRESET: null as ResizePreset | null,
  INSERT_FORMAT: 'auto' as const,
  INSERT_TEMPLATE: '',
  ALT_SOURCE: 'filename' as const,
  ALT_LITERAL: 'image',
  SELECT_ALT: false,
  MAX_FILE_SIZE_MB: 10,
  NOTIFICATION_LEVEL: 'all' as const,
  TERMINAL_REGISTER_SHORTCUT: true,
  TERMINAL_TARGET: 'terminal' as const,
  TERMINAL_DELIVERY: 'auto' as const,
  TERMINAL_SAVE_DIRECTORY: '',
} as const;

/**
 * A variable in a save directory or a file name: `${yyyy}`
 */
export const VARIABLE = /\$\{([^{}]*)\}/g;

/**
 * Variables for the time of the paste
 */
export const TIME_VARIABLES = ['yyyy', 'MM', 'dd', 'HH', 'mm', 'ss'] as const;

/**
 * Variables for the name of the document that is pasted into
 */
export const DOCUMENT_VARIABLES = [
  'documentBaseName',
  'documentFileName',
  'documentExtName',
] as const;

/**
 * Variables that only a save directory can have
 */
export const FOLDER_VARIABLES = ['documentRelativeDirName'] as const;

/**
 * The number in a file name, and how many digits it has: `${seq3}`
 */
export const SEQUENCE_TOKEN = /\$\{seq(\d+)\}/;

/**
 * Limits
 */
export const LIMITS = {
  MIN_SEQUENCE_DIGITS: 1,
  MAX_SEQUENCE_DIGITS: 6,
  MIN_JPEG_QUALITY: 1,
  MAX_JPEG_QUALITY: 100,
  MIN_WEBP_QUALITY: 1,
  MAX_WEBP_QUALITY: 100,
  MIN_FILE_SIZE_MB: 1,
  MAX_FILE_SIZE_MB: 100,
  MAX_FILE_NAME_LENGTH: 200, // UTF-8 bytes, before the image extension is added
  MIN_IMAGE_DIMENSION: 1,
  MAX_IMAGE_DIMENSION: 16384,
} as const;

/**
 * Valid resize modes (for type-safe validation)
 */
export const VALID_RESIZE_MODES = ['off', 'fit'] as const;

/**
 * Resize preset configurations
 */
export const RESIZE_PRESETS: Readonly<
  Record<ResizePreset, { readonly maxWidth: number; readonly maxHeight: number }>
> = {
  'ai-optimized': { maxWidth: 1200, maxHeight: 1200 },
  compact: { maxWidth: 1200, maxHeight: 1200 },
  standard: { maxWidth: 1568, maxHeight: 1568 },
  detail: { maxWidth: 2576, maxHeight: 2576 },
};

/**
 * Timeouts (in milliseconds)
 */
export const TIMEOUTS = {
  CLIPBOARD_READ: 10000,
  IMAGE_PROCESSING: 30000,
  TEMP_FILE_CLEANUP: 5000,
} as const;

/**
 * Commands of VS Code that the shortcut hands over to
 */
export const VSCODE_COMMANDS = {
  /** Paste, whatever has the focus */
  PASTE: 'editor.action.clipboardPasteAction',
  /** Paste with one kind of edit, into the editor that has the cursor */
  PASTE_AS: 'editor.action.pasteAs',
  /** Paste into the terminal, asking first when the text has several lines */
  TERMINAL_PASTE: 'workbench.action.terminal.paste',
  /** What Ctrl+Shift+V does in a Markdown document without ClipShot */
  MARKDOWN_PREVIEW: 'markdown.togglePreview',
} as const;

/**
 * PNG file signature (magic bytes)
 */
export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * JPEG file signature (magic bytes)
 */
export const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

/**
 * Windows reserved file names that need special handling
 */
export const WINDOWS_RESERVED_NAMES = [
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
] as const;

/**
 * Dangerous characters for shell commands (cross-platform)
 */
export const DANGEROUS_SHELL_CHARS = /[`'"$;|&<>(){}[\]!#%^*~?\\]/;

/**
 * Temporary file prefix
 */
export const TEMP_FILE_PREFIX = 'clipshot_';

/**
 * Atomic write temporary file suffix
 */
export const ATOMIC_WRITE_SUFFIX = '.tmp';
