/**
 * Addresses of files, on this machine and on others
 *
 * The kit's mock keeps a path as it got it. Here it matters how VS Code takes a
 * path out of an address: `fsPath` is always written the way of this machine.
 * One thing is left out, for shorter expectations: VS Code writes the letter of
 * a drive in lower case.
 */

import * as path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import type * as vscode from 'vscode';

/** The address of a file on this machine. */
export function fileUri(fsPath: string): vscode.Uri {
  const { href, pathname } = pathToFileURL(fsPath);
  return {
    scheme: 'file',
    authority: '',
    fsPath,
    path: decodeURIComponent(pathname),
    toString: () => href,
  } as vscode.Uri;
}

/** The address of a file somewhere else, by default on the machine of a remote window. */
export function remoteUri(
  filePath: string,
  authority: string = 'ssh-remote+box',
  scheme: string = 'vscode-remote'
): vscode.Uri {
  return {
    scheme,
    authority,
    path: filePath,
    fsPath: filePath.replace(/^\/(?=[a-z]:)/i, '').split('/').join(path.sep),
    toString: () => `${scheme}://${authority}${encodeURI(filePath)}`,
  } as vscode.Uri;
}

/** `Uri.parse` in its strict form: a text without a scheme is no address. */
export function parseUri(value: string): vscode.Uri {
  const { protocol, host, pathname } = new URL(value);
  return protocol === 'file:'
    ? fileUri(fileURLToPath(value))
    : remoteUri(decodeURIComponent(pathname), host, protocol.slice(0, -1));
}

/** `Uri.joinPath`, which stays on the machine it starts from. */
export function joinPath(uri: vscode.Uri, ...segments: string[]): vscode.Uri {
  return uri.scheme === 'file'
    ? fileUri(path.join(uri.fsPath, ...segments))
    : remoteUri(path.posix.join(uri.path, ...segments), uri.authority, uri.scheme);
}

/** What the mock of `vscode` needs besides what the kit puts there. */
export function addUris<T extends object>(vscode: T): T {
  return Object.assign(vscode, {
    Uri: { file: fileUri, parse: parseUri, joinPath },
    FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
    ExtensionKind: { UI: 1, Workspace: 2 },
  });
}
