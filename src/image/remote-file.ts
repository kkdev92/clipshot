/**
 * Saving into a folder that is not on this machine
 *
 * In a remote window ClipShot runs where the clipboard is, and the workspace is
 * somewhere else. VS Code reads and writes there; Node cannot.
 */

import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { ATOMIC_WRITE_SUFFIX } from '../core/constants';
import { FileOperationError, PathValidationError } from '../core/errors';
import { MAX_NAME_ATTEMPTS } from './file-writer';

/**
 * Write data to a new file, never replacing one that exists
 *
 * The data goes to a temporary file first, which then gets its name: nobody
 * sees half an image, and VS Code refuses to rename onto a name that is taken.
 *
 * @param folder - The workspace folder that the file has to stay in
 * @param target - The address to write to
 * @param data - Data to write
 * @param nextName - The file name to try when the one before it is taken;
 *   called with 1, 2, …
 * @returns The address actually written
 */
export async function writeRemoteFile(
  folder: vscode.Uri,
  target: vscode.Uri,
  data: Uint8Array,
  nextName: (attempt: number) => string
): Promise<vscode.Uri> {
  const { fs } = vscode.workspace;
  const directory = vscode.Uri.joinPath(target, '..');
  await prepareDirectory(folder, directory);

  const random = crypto.randomBytes(16).toString('hex');
  const temporary = vscode.Uri.joinPath(
    directory,
    `${path.posix.parse(target.path).name}_${random}${ATOMIC_WRITE_SUFFIX}`
  );
  let isTemporary = true;
  let taken: ReadonlySet<string> | undefined;

  try {
    await fs.writeFile(temporary, data);

    for (let attempt = 0; attempt < MAX_NAME_ATTEMPTS; attempt++) {
      const name = attempt === 0 ? path.posix.basename(target.path) : nextName(attempt);
      if (taken?.has(name.toLowerCase()) === true) {
        continue;
      }
      const candidate = vscode.Uri.joinPath(directory, name);
      try {
        await fs.rename(temporary, candidate, { overwrite: false });
        isTemporary = false;
        return candidate;
      } catch (error) {
        if ((error as Partial<vscode.FileSystemError>).code !== 'FileExists') {
          throw error;
        }
        // Each name costs a trip to the other machine, and a pattern without a
        // time in it can have hundreds of them behind it
        taken ??= await listNames(directory);
      }
    }
    throw new Error(`No free file name after ${String(MAX_NAME_ATTEMPTS)} attempts`);
  } catch (error) {
    throw new FileOperationError(
      `Failed to write file: ${error instanceof Error ? error.message : String(error)}`,
      'Failed to save image file'
    );
  } finally {
    if (isTemporary) {
      await Promise.resolve(fs.delete(temporary)).catch(() => undefined);
    }
  }
}

/**
 * The names in a folder, in lower case: not every file system tells the cases
 * apart. Without a listing the names are tried one by one.
 */
async function listNames(directory: vscode.Uri): Promise<ReadonlySet<string>> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(directory);
    return new Set(entries.map(([name]) => name.toLowerCase()));
  } catch {
    return new Set();
  }
}

/**
 * Create the folder an image goes into, when it is safe to write there
 *
 * A symbolic link can lead out of the workspace. On this machine the real path
 * tells; VS Code only says that something is a link, not where it leads. So a
 * link on the way to the folder is refused, wherever it goes. The workspace
 * folder itself can be one: that is what the user opened.
 */
async function prepareDirectory(folder: vscode.Uri, directory: vscode.Uri): Promise<void> {
  const relative = path.posix.relative(folder.path, directory.path);
  const names = relative.split('/').filter((name) => name !== '');
  if (names[0] === '..') {
    throw new PathValidationError(
      `Path '${directory.path}' is outside workspace`,
      'Path is outside the workspace'
    );
  }

  const { fs } = vscode.workspace;
  const steps = names.map((_name, index) => names.slice(0, index + 1).join('/'));
  const types = await Promise.all(
    steps.map((step) =>
      Promise.resolve(fs.stat(vscode.Uri.joinPath(folder, step))).then(
        ({ type }) => type,
        // Not there, or not readable: creating it says which
        () => undefined
      )
    )
  );
  const link = steps.find((_step, index) => ((types[index] ?? 0) & vscode.FileType.SymbolicLink) !== 0);
  if (link !== undefined) {
    throw new PathValidationError(
      `'${link}' is a symbolic link`,
      `"${link}" is a symbolic link, and nothing is saved through one in a remote window`
    );
  }

  if (types.at(-1) === undefined) {
    try {
      await fs.createDirectory(directory);
    } catch (error) {
      throw new FileOperationError(
        `Failed to create '${relative}': ${error instanceof Error ? error.message : String(error)}`,
        'Failed to create the folder for the image'
      );
    }
  }
}
