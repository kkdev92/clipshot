/**
 * Where an image file is, and how that is written
 *
 * The file need not be on this machine. `Uri.fsPath` writes every path the way
 * this machine does, which is the wrong one in a remote window as soon as the
 * two systems differ: on Windows, a folder on a Linux machine comes out of it
 * with backslashes.
 */

import * as path from 'path';
import type * as vscode from 'vscode';
import type { ImageFile } from '../core/types';

/** Where a file can be read from and saved to: this machine, or the remote one. */
export const FILE_SCHEMES: ReadonlySet<string> = new Set(['file', 'vscode-remote']);

/**
 * What a paste needs to know about an image file
 *
 * @param uri - The address of the file
 * @param folder - The workspace folder that paths are written from, if any
 */
export function toImageFile(uri: vscode.Uri, folder: vscode.Uri | undefined): ImageFile {
  const absolutePath = nativePath(uri);
  const relative = folder === undefined ? undefined : relativePath(folder, uri);
  return {
    uri,
    absolutePath,
    relativePath: relative === undefined ? absolutePath.replace(/\\/g, '/') : fromHere(relative),
    fileName: path.posix.basename(uri.path),
  };
}

/** The rules for paths on the machine a file is on. */
function rulesFor(uri: vscode.Uri): path.PlatformPath {
  if (uri.scheme === 'file') {
    return path;
  }
  return /^\/[a-z]:/i.test(uri.path) ? path.win32 : path.posix;
}

/** The path of a file, the way the machine that has the file writes it. */
function nativePath(uri: vscode.Uri): string {
  if (uri.scheme === 'file') {
    return uri.fsPath;
  }
  return rulesFor(uri) === path.win32 ? path.win32.normalize(uri.path.slice(1)) : uri.path;
}

/** Whether two files are on the same machine, as far as their addresses tell. */
export function areOnOneMachine(one: vscode.Uri, other: vscode.Uri): boolean {
  // Among files of this machine, the authority is the server of a network share
  return one.scheme === other.scheme && (one.scheme === 'file' || one.authority === other.authority);
}

/**
 * The way from a folder to a file, with forward slashes
 *
 * @returns undefined when there is none, as between two drives of Windows
 */
export function relativePath(folder: vscode.Uri, file: vscode.Uri): string | undefined {
  if (!areOnOneMachine(folder, file)) {
    return undefined;
  }
  const rules = rulesFor(file);
  const way = rules.relative(nativePath(folder), nativePath(file));
  return rules.isAbsolute(way) ? undefined : way.split(rules.sep).join('/');
}

/**
 * The way from a folder to something in it
 *
 * @returns undefined when it is somewhere else
 */
export function pathInside(folder: vscode.Uri, file: vscode.Uri): string | undefined {
  const way = relativePath(folder, file);
  return way === '..' || way?.startsWith('../') === true ? undefined : way;
}

/** A relative path that also reads as one where a bare name would not. */
export function fromHere(relative: string): string {
  return relative.startsWith('../') ? relative : `./${relative}`;
}
