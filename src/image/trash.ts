/**
 * Deleting an image so that it can be brought back
 */

import * as vscode from 'vscode';

/**
 * Puts a file into the trash
 *
 * @returns false where there is none, as on a remote machine and some drives.
 *   The file is still there then
 */
export async function moveToTrash(file: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.delete(file, { useTrash: true });
    return true;
  } catch {
    return false;
  }
}
