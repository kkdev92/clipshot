/**
 * Core type definitions for ClipShot extension
 */

import type { Uri } from 'vscode';
import type { Logger } from '@kkdev92/vscode-ext-kit';
import type { TextPlaces } from '../document/text-places';

/**
 * Supported operating system platforms
 */
export type Platform = 'win32' | 'darwin' | 'linux';

/**
 * Image output format
 */
export type ImageFormat = 'png' | 'jpeg' | 'webp';

/**
 * The format a saved image is in
 *
 * More than `ImageFormat`, because an image file that was copied keeps its own
 * format where a browser can show it.
 */
export type SavedFormat = ImageFormat | 'gif' | 'svg' | 'avif' | 'bmp' | 'ico';

/**
 * Insert text format
 */
export type InsertFormat = 'auto' | 'path' | ReferenceFormat;

/**
 * Formats that a document can refer to an image in
 */
export type ReferenceFormat =
  | 'markdown'
  | 'html'
  | 'asciidoc'
  | 'restructuredtext'
  | 'latex'
  | 'typst';

/**
 * Alt text source
 */
export type AltSource = 'filename' | 'literal';

/**
 * Notification level
 */
export type NotificationLevel = 'all' | 'errors' | 'none';

/**
 * Which pane the paste command was invoked from.
 *
 * VS Code has no runtime API for focus — `window.activeTextEditor` is "the
 * editor with focus, or the last one to change input", so it stays set while a
 * terminal or a chat panel has focus, and `window.activeTerminal` has the same
 * "or most recently had focus" wording. The only thing that knows is the
 * keybinding's `when` clause, so the answer arrives as a command argument
 * rather than being asked for.
 *
 * `other` is everything that is neither: a webview, a tree, an input box.
 * Nothing can be inserted there, so the path goes to the clipboard. A caller
 * that names none of the three means the editor.
 */
export type PasteSurface = 'editor' | 'terminal' | 'other';

/**
 * What the command does when there is no image to paste.
 *
 * `preview` is what `Ctrl+Shift+V` does in a Markdown document without
 * ClipShot. It arrives from the keybinding for those documents, because only a
 * press of that key stands for it: the same command from the Command Palette,
 * or on another key, does not.
 *
 * `tell` is for the menus. The shortcut stands in for the ordinary paste; an
 * entry that says "Paste Image" does not, and is next to the one that does. It
 * also means the image where there is text as well.
 */
export type NoImageAction = 'paste' | 'preview' | 'tell';

/**
 * What `clipshot.terminal.target` does on the terminal surface.
 *
 * Not a choice a user is expected to make: `terminal` is the default and the
 * behaviour the shortcut is for. `clipboard` exists for terminals running
 * something that would read the typed characters as commands.
 */
export type TerminalTarget = 'terminal' | 'clipboard';

/**
 * How the path gets into the terminal.
 *
 * - `type`: a relative path, as if it was typed
 * - `paste`: the full path, marked as a paste. A command-line AI tool takes
 *   that for the image itself and attaches it
 * - `auto`: `paste` while such a tool runs in the terminal, else `type`
 */
export type TerminalDelivery = 'auto' | 'type' | 'paste';

/**
 * Where the path actually ended up, for the notification to describe.
 *
 * `terminal` is a path that was typed, `terminal-paste` one that was pasted.
 */
export type PasteDestination = 'editor' | 'terminal' | 'terminal-paste' | 'clipboard';

/**
 * Resize mode
 */
export type ResizeMode = 'off' | 'fit';

/**
 * Resize preset
 */
export type ResizePreset = 'ai-optimized' | 'compact' | 'standard' | 'detail';

/**
 * The logger is the framework's; the level is ours.
 *
 * `clipshot.logLevel` is a setting this extension declares, so its value type
 * belongs here — the framework has no opinion about what levels an extension
 * offers a user, only about the four methods a logger has. `silent` is in the
 * list because turning the channel off is a thing to ask for, and it is not a
 * severity anything is ever logged at.
 */
export type { Logger };

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'silent';

/**
 * Clipboard data returned from clipboard providers
 */
export interface ClipboardData {
  /** Whether clipboard contains an image */
  hasImage: boolean;
  /** Whether clipboard contains text */
  hasText: boolean;
  /** Image buffer if available */
  imageBuffer: Buffer | null;
}

/**
 * An image file that a reference can point at
 */
export interface ImageFile {
  /** Address of the file, which can be on another machine */
  uri: Uri;
  /** Absolute path of the file, on the machine that has it */
  absolutePath: string;
  /** Relative path from workspace root (./path/to/file.png format) */
  relativePath: string;
  /** File name with extension */
  fileName: string;
}

/**
 * Result of image processing and saving
 */
export interface ProcessedImage extends ImageFile {
  /** File size in bytes */
  fileSize: number;
  /** Tells what was saved from any other file that takes its place */
  fingerprint: string;
  /** Actual output format */
  format: SavedFormat;
  /** Image dimensions if available */
  dimensions: ImageDimensions | null;
}

/**
 * Image dimensions
 */
export interface ImageDimensions {
  width: number;
  height: number;
}

/**
 * Extension configuration
 */
export interface ExtensionConfig {
  enabled: boolean;
  logLevel: LogLevel;
  saveDirectory: string;
  fileName: {
    pattern: string;
    sequenceDigits: number;
  };
  output: {
    format: ImageFormat;
    jpegQuality: number;
    webpQuality: number;
    webpLossless: boolean;
    pngPalette: boolean;
  };
  resize: {
    mode: ResizeMode;
    maxWidth: number | null;
    maxHeight: number | null;
    preset: ResizePreset | null;
  };
  insert: {
    format: InsertFormat;
    /** `null` for none: the setting is empty then. */
    template: string | null;
    altSource: AltSource;
    altLiteral: string;
    selectAlt: boolean;
  };
  limits: {
    maxFileSizeMB: number;
  };
  notifications: {
    level: NotificationLevel;
  };
  terminal: {
    registerShortcut: boolean;
    target: TerminalTarget;
    delivery: TerminalDelivery;
    /** `null` for the one all images go into: the setting is empty then. */
    saveDirectory: string | null;
  };
}

/**
 * Recursively optional version of T
 *
 * The configuration validators accept fragments of ExtensionConfig — a single
 * nested group such as `{ output: { jpegQuality } }` — so a shallow
 * `Partial<T>` would still demand every sibling key.
 */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Record<string, unknown> ? DeepPartial<T[K]> : T[K];
};

/**
 * Validation result
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Images a paste had to leave out
 */
export interface SkippedImages {
  count: number;
  /** Why the first of them was left out, for the user to read */
  reason: string;
}

/**
 * What a paste into a document has left behind, to take it back by
 */
export interface PasteTrace {
  /** The document, or the cell of a notebook */
  document: Uri;
  /** The text that went in, at each cursor */
  text: string;
  /** What was there before, from the top of the document down */
  replaced: readonly string[];
  /** Where the text is, which is followed until this is disposed of */
  places: TextPlaces;
  /** The images that were saved for it */
  saved: readonly ProcessedImage[];
}

/**
 * Paste operation result
 */
export interface PasteResult {
  success: boolean;
  /** The images that were saved. Absent when there was no image to paste. */
  saved?: readonly ProcessedImage[];
  /** Copied files that are in the workspace already, and are only referred to */
  linked?: readonly ImageFile[];
  /** The text for those images, as it was inserted, pasted or copied */
  insertedText?: string;
  /** Copied files that could not be saved, when others could */
  skipped?: SkippedImages;
  /**
   * Where the text went. Absent when there was no image to paste.
   *
   * A boolean `copiedToClipboard` used to carry this, which could not tell a
   * terminal apart from an editor — and the notification has something
   * different to say about each of the three.
   */
  destination?: PasteDestination;
  /** There when images were saved and their text went into a document */
  trace?: PasteTrace;
  error?: string;
}
