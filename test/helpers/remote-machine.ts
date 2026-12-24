/**
 * The files of another machine, as `vscode.workspace.fs` shows them
 *
 * Behaves as VS Code does where it matters here: a rename onto a name that is
 * taken is refused, a missing parent folder is created, and a link says that it
 * is one, but not where it leads.
 */

import * as path from 'path';
import { vi } from 'vitest';
import * as vscode from 'vscode';
import { remoteUri } from './uri';

type Entry =
  | { readonly type: 'file'; readonly data: Uint8Array }
  | { readonly type: 'folder' }
  /** `to` is only for the test to look at. A link to nothing has none. */
  | { readonly type: 'link'; readonly to?: string };

/** An error the way VS Code reports one from a file system. */
export function fileSystemError(code: string, message: string = code): Error {
  return Object.assign(new Error(message), { code });
}

export interface RemoteMachine {
  /** Every file with its content, by path. */
  readonly files: () => Record<string, Buffer>;
  /** Puts something at a path, with the folders above it. */
  readonly put: (filePath: string, entry?: Entry) => void;
  /** The functions the extension calls. */
  readonly fs: {
    readonly [Name in 'stat' | 'readDirectory' | 'createDirectory' | 'writeFile' | 'rename' | 'delete' | 'readFile']: ReturnType<typeof vi.fn>;
  };
}

/** Makes `folder` on another machine the workspace. */
export function openRemoteWorkspace(
  folder: string = '/home/user/project',
  authority?: string
): RemoteMachine {
  const entries = new Map<string, Entry>();
  const uri = remoteUri(folder, authority);

  const put = (filePath: string, entry: Entry = { type: 'file', data: Buffer.from('there') }): void => {
    const parent = path.posix.dirname(filePath);
    if (parent !== filePath && !entries.has(parent)) {
      put(parent, { type: 'folder' });
    }
    entries.set(filePath, entry);
  };
  put(folder, { type: 'folder' });

  const at = (where: vscode.Uri): Entry => {
    if (where.scheme !== uri.scheme || where.authority !== uri.authority) {
      throw fileSystemError('Unavailable', `No file system for ${where.toString()}`);
    }
    const entry = entries.get(where.path);
    if (entry === undefined) {
      throw fileSystemError('FileNotFound', `No ${where.path}`);
    }
    return entry;
  };

  const fs: RemoteMachine['fs'] = {
    stat: vi.fn(async (where: vscode.Uri) => {
      const entry = at(where);
      const { File, Directory, SymbolicLink } = vscode.FileType;
      const type =
        entry.type === 'file'
          ? File
          : entry.type === 'folder'
            ? Directory
            : SymbolicLink | (entry.to === undefined ? 0 : Directory);
      return { type, ctime: 0, mtime: 0, size: 0 };
    }),
    readDirectory: vi.fn(async (where: vscode.Uri) => {
      at(where);
      return [...entries.keys()]
        .filter((name) => name !== '/' && path.posix.dirname(name) === where.path)
        .map((name) => [path.posix.basename(name), 1]);
    }),
    createDirectory: vi.fn(async (where: vscode.Uri) => {
      if (!entries.has(where.path)) {
        put(where.path, { type: 'folder' });
      }
    }),
    writeFile: vi.fn(async (where: vscode.Uri, data: Uint8Array) => {
      put(where.path, { type: 'file', data });
    }),
    rename: vi.fn(async (from: vscode.Uri, to: vscode.Uri, options?: { overwrite?: boolean }) => {
      const entry = at(from);
      if (entries.has(to.path) && options?.overwrite !== true) {
        throw fileSystemError('FileExists', `${to.path} is there`);
      }
      entries.delete(from.path);
      put(to.path, entry);
    }),
    delete: vi.fn(async (where: vscode.Uri) => {
      at(where);
      entries.delete(where.path);
    }),
    readFile: vi.fn(async (where: vscode.Uri) => {
      const entry = at(where);
      if (entry.type !== 'file') {
        throw fileSystemError('FileIsADirectory');
      }
      return entry.data;
    }),
  };

  const workspace = vscode.workspace as unknown as { fs: unknown; workspaceFolders: unknown[] };
  workspace.fs = fs;
  const entry = { uri, name: path.posix.basename(folder), index: 0 };
  workspace.workspaceFolders = [entry];
  vi.mocked(vscode.workspace.getWorkspaceFolder).mockImplementation((where) =>
    where.scheme === uri.scheme &&
    where.authority === uri.authority &&
    where.path.startsWith(`${uri.path}/`)
      ? (entry as vscode.WorkspaceFolder)
      : undefined
  );

  return {
    files: () =>
      Object.fromEntries(
        [...entries].flatMap(([name, found]) =>
          found.type === 'file' ? [[name, Buffer.from(found.data)]] : []
        )
      ),
    put,
    fs,
  };
}
