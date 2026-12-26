/**
 * Saving into the workspace of a remote window
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type * as vscode from 'vscode';
import { ATOMIC_WRITE_SUFFIX } from '../../src/core/constants';
import { writeRemoteFile } from '../../src/image/remote-file';
import { fileSystemError, openRemoteWorkspace, type RemoteMachine } from '../helpers/remote-machine';
import { remoteUri } from '../helpers/uri';

const FOLDER = '/home/user/project';
const TARGET = `${FOLDER}/docs/shots/image_001.png`;
const NEW = Buffer.from('a new image');

const numbered = (attempt: number): string => `image_${String(attempt + 1).padStart(3, '0')}.png`;

describe('writeRemoteFile', () => {
  let machine: RemoteMachine;

  const write = (target: string = TARGET): Promise<vscode.Uri> =>
    writeRemoteFile(remoteUri(FOLDER), remoteUri(target), NEW, numbered);

  /** What is there in the end, without the images that were there before. */
  const saved = (): string[] =>
    Object.entries(machine.files()).flatMap(([name, data]) => (data.equals(NEW) ? [name] : []));

  beforeEach(() => {
    machine = openRemoteWorkspace(FOLDER);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('writes the image, and the folders it goes into', async () => {
    const uri = await write();

    expect(uri.toString()).toBe(remoteUri(TARGET).toString());
    expect(machine.files()).toEqual({ [TARGET]: NEW });
    expect(machine.fs.createDirectory).toHaveBeenCalledOnce();
  });

  it('asks for no folder that is there already', async () => {
    machine.put(`${FOLDER}/docs/shots`, { type: 'folder' });

    await write();

    expect(saved()).toEqual([TARGET]);
    expect(machine.fs.createDirectory).not.toHaveBeenCalled();
  });

  it('writes under another name first, so that nobody sees half an image', async () => {
    await write();

    const [[temporary]] = machine.fs.writeFile.mock.calls as [[vscode.Uri]];
    expect(temporary.path).toMatch(/\/docs\/shots\/image_001_[0-9a-f]{32}/);
    expect(temporary.path.endsWith(ATOMIC_WRITE_SUFFIX)).toBe(true);
  });

  it('replaces nothing, and takes the next name that is free', async () => {
    machine.put(TARGET);
    machine.put(`${FOLDER}/docs/shots/image_002.png`);

    const uri = await write();

    expect(uri.path).toBe(`${FOLDER}/docs/shots/image_003.png`);
    expect(saved()).toEqual([uri.path]);
    expect(Object.keys(machine.files())).toHaveLength(3);
  });

  it('does not try hundreds of names one by one', async () => {
    for (let number = 1; number <= 300; number++) {
      machine.put(`${FOLDER}/docs/shots/${numbered(number - 1).toUpperCase()}`);
    }
    machine.put(TARGET);

    const uri = await write();

    expect(uri.path).toBe(`${FOLDER}/docs/shots/image_301.png`);
    expect(machine.fs.rename).toHaveBeenCalledTimes(2);
  });

  it('takes the next name when the one it chose is gone by then', async () => {
    machine.put(TARGET);
    machine.fs.readDirectory.mockResolvedValueOnce([]);
    machine.put(`${FOLDER}/docs/shots/image_002.png`);

    expect((await write()).path).toBe(`${FOLDER}/docs/shots/image_003.png`);
  });

  it.each([
    ['the folder itself', `${FOLDER}/docs/shots`, 'docs/shots'],
    ['a folder above it', `${FOLDER}/docs`, 'docs'],
  ])('refuses to write through a link: %s', async (_name, link, shown) => {
    machine.put(link, { type: 'link', to: '/etc' });

    await expect(write()).rejects.toMatchObject({
      code: 'PATH_VALIDATION_ERROR',
      userMessage: expect.stringContaining(`"${shown}" is a symbolic link`),
    });

    expect(machine.files()).toEqual({});
    expect(machine.fs.createDirectory).not.toHaveBeenCalled();
  });

  it('writes nothing where it cannot be told whether there is a link', async () => {
    machine.put(`${FOLDER}/docs`, { type: 'link', to: '/etc' });
    machine.fs.stat.mockRejectedValueOnce(fileSystemError('Unavailable', 'try again'));

    await expect(write()).rejects.toMatchObject({
      code: 'FILE_OPERATION_ERROR',
      message: expect.stringContaining('try again') as string,
    });

    expect(machine.files()).toEqual({});
    expect(machine.fs.createDirectory).not.toHaveBeenCalled();
  });

  it('refuses a link that leads nowhere', async () => {
    machine.put(`${FOLDER}/docs`, { type: 'link' });

    await expect(write()).rejects.toMatchObject({ code: 'PATH_VALIDATION_ERROR' });
  });

  it('writes into a workspace folder that is reached through a link', async () => {
    machine.put('/home/user', { type: 'link', to: '/mnt/homes/user' });

    await write();

    expect(saved()).toEqual([TARGET]);
  });

  it('refuses to leave the workspace', async () => {
    await expect(write('/home/user/other/image_001.png')).rejects.toMatchObject({
      code: 'PATH_VALIDATION_ERROR',
    });

    expect(machine.files()).toEqual({});
  });

  it('writes into the workspace folder itself', async () => {
    expect((await write(`${FOLDER}/image_001.png`)).path).toBe(`${FOLDER}/image_001.png`);
  });

  it.each(['createDirectory', 'writeFile', 'rename'] as const)(
    'reports a failed %s, and leaves nothing behind',
    async (name) => {
      machine.fs[name].mockRejectedValueOnce(fileSystemError('NoPermissions', 'EACCES: permission denied'));

      await expect(write()).rejects.toMatchObject({
        code: 'FILE_OPERATION_ERROR',
        message: expect.stringContaining('EACCES'),
      });

      expect(machine.files()).toEqual({});
    }
  );

  it('saves the image even when the listing fails', async () => {
    machine.put(TARGET);
    machine.fs.readDirectory.mockRejectedValueOnce(fileSystemError('NoPermissions'));

    expect((await write()).path).toBe(`${FOLDER}/docs/shots/image_002.png`);
  });
});
