/**
 * A workspace on disk, as far as the extension reads one
 */

import * as path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { vi } from 'vitest';
import * as vscode from 'vscode';
import type { ExtensionConfig } from '../../src/core/types';
import { DEFAULTS } from '../../src/core/constants';

/** The settings as a user who changed nothing has them. */
export function defaultConfig(): ExtensionConfig {
  return {
    enabled: true,
    logLevel: 'info',
    saveDirectory: DEFAULTS.SAVE_DIRECTORY,
    fileName: { pattern: DEFAULTS.FILE_NAME_PATTERN, sequenceDigits: DEFAULTS.SEQUENCE_DIGITS },
    output: { format: 'png', jpegQuality: 80, webpQuality: 80 },
    resize: { mode: 'off', maxWidth: null, maxHeight: null, preset: null },
    insert: { format: 'auto', altSource: 'filename', altLiteral: 'image' },
    limits: { maxFileSizeMB: 10 },
    notifications: { level: 'all' },
    terminal: { registerShortcut: true, target: 'terminal', delivery: 'auto' },
  };
}

/**
 * The address of a file, the way VS Code writes it
 *
 * The kit's mock gives a path back as it got it. The address on the clipboard
 * and the file that comes with it have to be the same one here.
 */
export function fileUri(fsPath: string): vscode.Uri {
  const { href, pathname } = pathToFileURL(fsPath);
  return {
    scheme: 'file',
    fsPath,
    path: decodeURIComponent(pathname),
    toString: () => href,
  } as vscode.Uri;
}

/** `Uri.parse` in its strict form: a text without a scheme is no address. */
function parseUri(value: string): vscode.Uri {
  const { protocol, pathname, href } = new URL(value);
  return protocol === 'file:'
    ? fileUri(fileURLToPath(value))
    : ({
        scheme: protocol.slice(0, -1),
        fsPath: pathname,
        path: decodeURIComponent(pathname),
        toString: () => href,
      } as vscode.Uri);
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
  vi.mocked(vscode.Uri.parse).mockImplementation(parseUri);
}
