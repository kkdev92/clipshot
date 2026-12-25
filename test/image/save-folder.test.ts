/**
 * Which folder an image goes into
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as vscode from 'vscode';
import { folderFor, settingsScopeFor } from '../../src/image/save-folder';
import { createDocument } from '../helpers/document';
import { openRemoteWorkspace } from '../helpers/remote-machine';
import { fileUri, remoteUri } from '../helpers/uri';
import { openWorkspace } from '../helpers/workspace';

const at = (file: string): vscode.TextDocument => createDocument(fileUri(file), 'markdown');
const terminalIn = (folder?: string): vscode.Terminal =>
  ({
    state: {},
    ...(folder !== undefined && { shellIntegration: { cwd: fileUri(folder) } }),
  }) as vscode.Terminal;

describe('folderFor', () => {
  beforeEach(() => openWorkspace(['/web', '/api']));

  afterEach(() => {
    vi.mocked(vscode.workspace.getWorkspaceFolder).mockReset();
    Object.assign(vscode.workspace, { workspaceFolders: undefined });
  });

  it.each([
    ['a document', () => ({ document: at('/api/docs/a.md') }), '/api'],
    ['a shell', () => ({ terminal: terminalIn('/api/src') }), '/api'],
    ['a document that is in none', () => ({ document: at('/elsewhere/a.md') }), '/web'],
    ['a shell that is in none', () => ({ terminal: terminalIn('/elsewhere') }), '/web'],
    ['a shell nothing is known about', () => ({ terminal: terminalIn() }), '/web'],
    ['a panel', () => ({}), '/web'],
  ])('is the workspace folder of %s', (_case, target, expected) => {
    expect(folderFor(target())?.fsPath).toBe(expected);
  });

  it('is the first one for a document without a file', () => {
    const document = createDocument(remoteUri('Untitled-1', '', 'untitled'), 'markdown', true);
    expect(folderFor({ document })?.fsPath).toBe('/web');
  });

  it.each([
    ['on a share, behind one on a drive', ['file:///c%3A/web', 'file://server/team/wiki']],
    ['on a drive, behind one on a share', ['file://server/team/wiki', 'file:///d%3A/api']],
  ])('finds the folder of a shell %s', (_case, folders) => {
    const entries = folders.map((address, index) => {
      const [, authority = '', path = ''] = /^file:\/\/([^/]*)(.*)$/.exec(address) ?? [];
      return { uri: { ...fileUri('/'), authority, path: decodeURIComponent(path) }, name: '', index };
    });
    Object.assign(vscode.workspace, { workspaceFolders: entries });
    vi.mocked(vscode.workspace.getWorkspaceFolder).mockImplementation((uri) =>
      entries.find((entry) => uri.authority === entry.uri.authority && uri.path.startsWith(entry.uri.path)) as never
    );
    const { uri } = entries[1]!;
    const cwd = { ...uri, path: `${uri.path}/src` };
    const terminal = { state: {}, shellIntegration: { cwd } } as unknown as vscode.Terminal;

    expect(folderFor({ terminal })).toBe(uri);
  });

  it('finds the folder of a shell on the machine of a remote window', () => {
    openRemoteWorkspace('/srv/app');
    const second = { uri: remoteUri('/srv/api'), name: 'api', index: 1 };
    vi.mocked(vscode.workspace.getWorkspaceFolder).mockImplementation((uri) =>
      uri.scheme === 'vscode-remote' && uri.path.startsWith('/srv/api') ? second : undefined
    );
    // VS Code says that the shell is in a folder of this machine
    const cwd = { ...fileUri('/srv/api/src'), path: '/srv/api/src' };
    const terminal = { state: {}, shellIntegration: { cwd } } as unknown as vscode.Terminal;
    expect(folderFor({ terminal })).toBe(second.uri);
  });
});

describe('folderFor, in a window without a workspace folder', () => {
  beforeEach(() => {
    Object.assign(vscode.workspace, { workspaceFolders: undefined });
  });

  it('is the folder that the document is in', () => {
    expect(folderFor({ document: at('/notes/today/a.md') })?.path).toMatch(/\/notes\/today$/);
  });

  it('is the one on the other machine for a document that is there', () => {
    const document = createDocument(remoteUri('/srv/a.md'), 'markdown');
    expect(folderFor({ document })?.toString()).toBe('vscode-remote://ssh-remote+box/srv');
  });

  it.each([
    ['an untitled document', () => ({ document: createDocument(remoteUri('Untitled-1', '', 'untitled'), 'markdown', true) })],
    ['a cell of an untitled notebook', () => {
      const document = createDocument(remoteUri('Untitled-1.ipynb', '', 'vscode-notebook-cell'), 'markdown');
      Object.assign(vscode.workspace, {
        notebookDocuments: [
          { uri: remoteUri('Untitled-1.ipynb', '', 'untitled'), getCells: () => [{ document }] },
        ],
      });
      return { document };
    }],
    ['a document that is no file', () => ({ document: createDocument(remoteUri('/a.md', '', 'git'), 'markdown') })],
    ['a shell, which starts in the home folder', () => ({ terminal: terminalIn('/home/user') })],
    ['a panel', () => ({})],
  ])('is none for %s', (_case, target) => {
    expect(folderFor(target())).toBeUndefined();
    Object.assign(vscode.workspace, { notebookDocuments: [] });
  });
});

describe('settingsScopeFor', () => {
  it('is the folder that the image goes into, and the language', () => {
    openWorkspace(['/web', '/api']);
    const document = at('/api/docs/a.md');
    expect(settingsScopeFor({ document })).toEqual({
      resource: folderFor({ document }),
      languageId: 'markdown',
    });
    expect(settingsScopeFor({ terminal: terminalIn('/api') })).toEqual({
      resource: folderFor({ document }),
      languageId: undefined,
    });
    Object.assign(vscode.workspace, { workspaceFolders: undefined });
  });
});
