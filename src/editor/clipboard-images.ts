/**
 * The images in what VS Code hands over on a paste
 */

import * as path from 'path';
import * as vscode from 'vscode';

/** An image that can be pasted. */
export interface ClipboardImage {
  /** The file that was copied. A screenshot is data only and has none. */
  readonly uri?: vscode.Uri | undefined;
  /** Reads the image. VS Code gives it out only while the paste is running. */
  readonly read: () => Promise<Buffer>;
}

/** Files that VS Code names without saying what they are. */
const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico|tiff?)$/i;

/** Where such a file can be read from: this machine, or the remote one. */
const FILE_SCHEMES: ReadonlySet<string> = new Set(['file', 'vscode-remote']);

/**
 * The images on the clipboard, in the order they were copied
 *
 * There are three ways an image gets there. An application puts the picture
 * itself on the clipboard. The file manager puts files there, and VS Code
 * passes on what they hold and where they are. And the Explorer view of VS
 * Code puts only the addresses of the files there.
 */
export async function findClipboardImages(
  clipboard: vscode.DataTransfer
): Promise<readonly ClipboardImage[]> {
  const given: vscode.DataTransferFile[] = [];
  for (const [mimeType, item] of clipboard) {
    const file = mimeType.startsWith('image/') ? item.asFile() : undefined;
    if (file !== undefined) {
      given.push(file);
    }
  }

  const listed: ClipboardImage[] = [];
  for (const uri of await readUriList(clipboard)) {
    const file = takeFile(given, uri);
    if (file !== undefined) {
      listed.push({ uri, read: async () => toBuffer(await file.data()) });
    } else if (FILE_SCHEMES.has(uri.scheme) && IMAGE_FILE.test(uri.path)) {
      listed.push({ uri, read: async () => toBuffer(await vscode.workspace.fs.readFile(uri)) });
    }
  }

  // Next to a file, a picture that is nowhere is another form of the same thing
  const others = listed.length === 0 ? given : given.filter((file) => file.uri !== undefined);
  return [
    ...listed,
    ...others.map((file) => ({ uri: file.uri, read: async () => toBuffer(await file.data()) })),
  ];
}

/**
 * Takes the file at an address out of the ones VS Code handed over
 *
 * The name has to do where the address does not help: before VS Code 1.151 the
 * one a file comes with is wrong on Windows. The addresses in the list are right.
 */
function takeFile(
  files: vscode.DataTransferFile[],
  uri: vscode.Uri
): vscode.DataTransferFile | undefined {
  const sameAddress = files.findIndex((file) => file.uri?.toString() === uri.toString());
  const index =
    sameAddress >= 0
      ? sameAddress
      : files.findIndex((file) => file.name === path.posix.basename(uri.path));
  return index < 0 ? undefined : files.splice(index, 1)[0];
}

/** The addresses in a list of them; a line that starts with `#` is a comment. */
async function readUriList(clipboard: vscode.DataTransfer): Promise<readonly vscode.Uri[]> {
  const list = (await clipboard.get('text/uri-list')?.asString()) ?? '';
  return list
    .split(/\r?\n/)
    .filter((line) => line !== '' && !line.startsWith('#'))
    .flatMap((line) => {
      try {
        return [vscode.Uri.parse(line, true)];
      } catch {
        return [];
      }
    });
}

function toBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
