/**
 * The way from the workspace folder to a folder in it
 *
 * A symbolic link on that way can lead out of the workspace. Node can tell
 * where to, on this machine; VS Code, which also reaches the other ones, only
 * says that something is a link.
 */

import * as vscode from 'vscode';
import { isFileNotFound } from '../core/errors';
import { pathInside } from './image-file';

/** One of the folders on the way, or the one at the end of it. */
export interface FolderStep {
  /** Its path from the workspace folder. */
  readonly path: string;
  /** Undefined when it is not there, or cannot be looked at. */
  readonly type: vscode.FileType | undefined;
  /** Why it cannot be looked at. It can be there then, and be a link. */
  readonly problem?: unknown;
}

/**
 * Looks at each folder on the way
 *
 * @returns undefined when the way leads out of the workspace folder
 */
export async function stepsTo(
  folder: vscode.Uri,
  directory: vscode.Uri
): Promise<readonly FolderStep[] | undefined> {
  const names = pathInside(folder, directory)
    ?.split('/')
    .filter((name) => name !== '');
  return (
    names &&
    Promise.all(
      names.map(async (_name, index) => {
        const path = names.slice(0, index + 1).join('/');
        try {
          const { type } = await vscode.workspace.fs.stat(vscode.Uri.joinPath(folder, path));
          return { path, type };
        } catch (error) {
          return isFileNotFound(error)
            ? { path, type: undefined }
            : { path, type: undefined, problem: error };
        }
      })
    )
  );
}

export function isLink({ type = 0 }: Pick<FolderStep, 'type'>): boolean {
  return (type & vscode.FileType.SymbolicLink) !== 0;
}
