/**
 * A workspace on disk, as far as the extension reads one
 */

import * as path from 'path';
import { vi } from 'vitest';
import * as vscode from 'vscode';
import type { ExtensionConfig } from '../../src/core/types';
import { DEFAULTS } from '../../src/core/constants';
import { fileUri } from './uri';

/** The settings as a user who changed nothing has them. */
export function defaultConfig(): ExtensionConfig {
  return {
    enabled: true,
    logLevel: 'info',
    saveDirectory: DEFAULTS.SAVE_DIRECTORY,
    fileName: { pattern: DEFAULTS.FILE_NAME_PATTERN, sequenceDigits: DEFAULTS.SEQUENCE_DIGITS },
    output: {
      format: 'png',
      jpegQuality: 80,
      webpQuality: 80,
      webpLossless: false,
      pngPalette: false,
    },
    resize: { mode: 'off', maxWidth: null, maxHeight: null, preset: null },
    insert: {
      format: 'auto',
      template: null,
      altSource: 'filename',
      altLiteral: 'image',
      selectAlt: false,
    },
    limits: { maxFileSizeMB: 10 },
    notifications: { level: 'all' },
    terminal: {
      registerShortcut: true,
      target: 'terminal',
      delivery: 'auto',
      saveDirectory: null,
    },
  };
}

/** Make `folders` the workspace, with getWorkspaceFolder answering for them. */
export function openWorkspace(folders: readonly string[]): void {
  const entries = folders.map((folder, index) => ({
    uri: fileUri(folder),
    name: path.basename(folder),
    index,
  }));
  (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = entries;
  vi.mocked(vscode.workspace.getWorkspaceFolder).mockImplementation((uri) =>
    entries.find((entry) => {
      const relative = path.relative(entry.uri.fsPath, uri.fsPath);
      return !relative.startsWith('..') && !path.isAbsolute(relative);
    })
  );
}
