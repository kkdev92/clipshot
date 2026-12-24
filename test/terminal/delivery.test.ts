/**
 * The path of an image, for the shell in a terminal
 */

import { describe, it, expect } from 'vitest';
import type * as vscode from 'vscode';
import { toImageFile } from '../../src/image/image-file';
import { pathInShell, shellFolder } from '../../src/terminal/delivery';
import { fileUri, remoteUri } from '../helpers/uri';

const terminalIn = (cwd: vscode.Uri | undefined): vscode.Terminal =>
  ({ state: {}, shellIntegration: { cwd } }) as unknown as vscode.Terminal;

describe('pathInShell', () => {
  const folder = fileUri('/project');
  const image = toImageFile(fileUri('/project/.clipshot/a b.png'), folder);

  it.each([
    ['the workspace folder', '/project', './.clipshot/a b.png'],
    ['a folder below it', '/project/src/web', '../../.clipshot/a b.png'],
    ['the folder of the images', '/project/.clipshot', './a b.png'],
    ['a folder outside of it', '/elsewhere', '/project/.clipshot/a b.png'],
    ['the folder above it', '/', '/project/.clipshot/a b.png'],
  ])('is written from %s', (_case, cwd, expected) => {
    expect(pathInShell(image, folder, terminalIn(fileUri(cwd)))).toBe(expected);
  });

  it('is the one from the workspace folder without shell integration', () => {
    expect(pathInShell(image, folder, { state: {} } as vscode.Terminal)).toBe(image.relativePath);
    expect(pathInShell(image, folder, terminalIn(undefined))).toBe(image.relativePath);
  });

  it('is written for the shell of another machine, whose folder VS Code takes for one of this', () => {
    const there = remoteUri('/srv/app');
    const saved = toImageFile(remoteUri('/srv/app/.clipshot/a.png'), there);
    const cwd = (path: string): vscode.Uri => ({ ...fileUri(path), path }) as vscode.Uri;
    expect(pathInShell(saved, there, terminalIn(cwd('/srv/app/src')))).toBe('../.clipshot/a.png');
    expect(pathInShell(saved, there, terminalIn(cwd('/home/user')))).toBe(
      '/srv/app/.clipshot/a.png'
    );
  });
});

describe('shellFolder', () => {
  const drive = remoteUri('/c:/project', '', 'file');
  const share = remoteUri('/Ubuntu/home/me/project', 'wsl.localhost', 'file');
  const linux = remoteUri('/home/me/project', '', 'file');

  it.each([
    ['a drive', drive, remoteUri('/C:/project/src', '', 'file')],
    ['a share', share, remoteUri('/Ubuntu/home/me', 'wsl.localhost', 'file')],
    ['Linux', linux, remoteUri('/home/me', '', 'file')],
  ])('is known where both are on %s', (_case, folder, cwd) => {
    expect(shellFolder(terminalIn(cwd), folder)).toBe(cwd);
  });

  // The same files have other paths there, and those say nothing here
  it.each([
    ['a shell of WSL for a folder on a drive', drive, linux],
    ['a shell of WSL for a folder of WSL', share, linux],
    ['a shell of Windows for a folder on a share', share, drive],
    ['a shell of this machine for a remote folder', remoteUri('/srv/app'), drive],
  ])('is not known for %s', (_case, folder, cwd) => {
    expect(shellFolder(terminalIn(cwd), folder)).toBeUndefined();
  });
});
