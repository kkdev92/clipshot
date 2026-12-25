/**
 * Which folder an image goes into
 */

import * as vscode from 'vscode';
import type { SettingsScope } from '@kkdev92/vscode-ext-kit';
import { savedFileOf } from '../document/insert-text';
import { shellFolder } from '../terminal/delivery';
import { FILE_SCHEMES } from './image-file';

/** What an image is pasted into. A panel is neither of the two. */
export interface PasteTarget {
  readonly document?: vscode.TextDocument | undefined;
  readonly terminal?: vscode.Terminal | undefined;
}

/**
 * The folder that images are saved in, and that paths start from
 *
 * That is the workspace folder. In a workspace with several of them, it is the
 * one that holds the document or that the shell is in: a path from there does
 * not reach an image in another one. What is in none of them takes the first.
 *
 * In a window without a workspace folder, the folder of the document stands in
 * for it. The one of a shell does not: a terminal starts in the home folder
 * then, and nobody has chosen that.
 */
export function folderFor({ document, terminal }: PasteTarget): vscode.Uri | undefined {
  const file = savedFileOf(document);
  const folders = vscode.workspace.workspaceFolders ?? [];
  const first = folders[0]?.uri;
  if (first === undefined) {
    return file !== undefined && FILE_SCHEMES.has(file.scheme)
      ? vscode.Uri.joinPath(file, '..')
      : undefined;
  }
  // Whether the shell is in a folder can only be told next to that one: the
  // folders can be on a drive, on a network share, or on another machine
  const places =
    file === undefined ? folders.map(({ uri }) => shellFolder(terminal, uri)) : [file];
  const holding = places
    .map((place) => place && vscode.workspace.getWorkspaceFolder(place))
    .find((folder) => folder !== undefined);
  return holding?.uri ?? first;
}

/** What the settings are read for: that folder, and the language of the document. */
export function settingsScopeFor(target: PasteTarget): SettingsScope {
  return { resource: folderFor(target), languageId: target.document?.languageId };
}
