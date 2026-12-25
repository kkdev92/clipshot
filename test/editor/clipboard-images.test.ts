/**
 * Finding the images in what VS Code hands over on a paste
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as vscode from 'vscode';
import { findClipboardImages } from '../../src/editor/clipboard-images';
import { createDataTransfer, type ClipboardContent } from '../helpers/editor-paste';
import { fileUri } from '../helpers/uri';
import { openWorkspace } from '../helpers/workspace';

const FOLDER = process.platform === 'win32' ? 'C:\\pictures' : '/pictures';
const uriOf = (name: string): vscode.Uri => fileUri(`${FOLDER}/${name}`);

/** Where the images are and what they hold; `undefined` is a picture without a file. */
async function find(content: ClipboardContent): Promise<[string | undefined, string][]> {
  const images = await findClipboardImages(createDataTransfer(content));
  return Promise.all(
    images.map(async ({ uri, read }): Promise<[string | undefined, string]> => [
      uri?.toString(),
      (await read()).toString(),
    ])
  );
}

describe('findClipboardImages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    openWorkspace([]);
    vi.mocked(vscode.workspace.fs.readFile).mockImplementation((uri) =>
      Promise.resolve(Buffer.from(`read from ${uri.path.split('/').at(-1)!}`))
    );
  });

  it('finds none in text', async () => {
    expect(await find({ text: 'https://example.com/picture.png' })).toEqual([]);
  });

  it('finds a picture that is nowhere on disk', async () => {
    expect(await find({ files: [{ mimeType: 'image/png', data: Buffer.from('pixels') }] })).toEqual([
      [undefined, 'pixels'],
    ]);
  });

  it('goes by the order of the list, and takes a file that comes both ways once', async () => {
    const [first, second] = [uriOf('1.png'), uriOf('2.jpg')];

    expect(
      await find({
        files: [
          { mimeType: 'image/jpeg', data: Buffer.from('two'), uri: second },
          { mimeType: 'image/png', data: Buffer.from('one'), uri: first },
        ],
        uriList: [first.toString(), second.toString()],
      })
    ).toEqual([
      [first.toString(), 'one'],
      [second.toString(), 'two'],
    ]);
    expect(vscode.workspace.fs.readFile).not.toHaveBeenCalled();
  });

  it('knows a file by its name when its own address is none', async () => {
    // What VS Code before 1.151 makes of a path that starts with a drive letter
    const broken = (name: string): vscode.Uri =>
      ({ scheme: 'C', path: `\\pictures\\${name}`, toString: () => `c:%5Cpictures%5C${name}` }) as never;
    const uris = [uriOf('1.png'), uriOf('2.jpg')];

    expect(
      await find({
        files: [
          { mimeType: 'image/jpeg', data: Buffer.from('two'), uri: broken('2.jpg'), name: '2.jpg' },
          { mimeType: 'image/png', data: Buffer.from('one'), uri: broken('1.png'), name: '1.png' },
        ],
        uriList: uris.map(String),
      })
    ).toEqual([
      [uris[0]!.toString(), 'one'],
      [uris[1]!.toString(), 'two'],
    ]);
  });

  it('takes files of one name apart by their address', async () => {
    const [first, second] = [uriOf('a/logo.png'), uriOf('b/logo.png')];

    expect(
      await find({
        files: [
          { mimeType: 'image/png', data: Buffer.from('b'), uri: second },
          { mimeType: 'image/png', data: Buffer.from('a'), uri: first },
        ],
        uriList: [first.toString(), second.toString()],
      })
    ).toEqual([
      [first.toString(), 'a'],
      [second.toString(), 'b'],
    ]);
  });

  it('takes the file, not the picture of it that is there as well', async () => {
    expect(
      await find({
        files: [{ mimeType: 'image/png', data: Buffer.from('pixels') }],
        uriList: [uriOf('shot.png').toString()],
      })
    ).toEqual([[uriOf('shot.png').toString(), 'read from shot.png']]);
  });

  it('does not take the picture for the file when that has the name of a picture', async () => {
    // VS Code calls a picture that is nowhere on disk image.png
    expect(
      await find({
        files: [{ mimeType: 'image/png', data: Buffer.from('pixels'), name: 'image.png' }],
        uriList: [uriOf('image.png').toString()],
      })
    ).toEqual([[uriOf('image.png').toString(), 'read from image.png']]);
  });

  it('reads a file of which there is only the address', async () => {
    expect(await find({ uriList: [uriOf('photo.HEIC').toString(), uriOf('photo.PNG').toString()] })).toEqual([
      [uriOf('photo.PNG').toString(), 'read from photo.PNG'],
    ]);
  });

  it('reads one on a remote machine, and none from the web', async () => {
    const remote = 'vscode-remote://wsl+ubuntu/home/user/a.png';

    expect(await find({ uriList: ['https://example.com/a.png', remote] })).toEqual([
      [remote, 'read from a.png'],
    ]);
  });

  it('leaves out files that are no images, comments, and lines that are no address', async () => {
    expect(
      await find({
        uriList: ['# a comment', '', 'not an address', uriOf('notes.txt').toString(), uriOf('a.svg').toString()],
      })
    ).toEqual([[uriOf('a.svg').toString(), 'read from a.svg']]);
  });

  it('leaves out a file of another type that VS Code hands over', async () => {
    expect(
      await find({ files: [{ mimeType: 'application/pdf', data: Buffer.from('%PDF'), uri: uriOf('a.pdf') }] })
    ).toEqual([]);
  });

  it('reads nothing before it is asked to', async () => {
    const [image] = await findClipboardImages(
      createDataTransfer({ files: [{ mimeType: 'image/png', data: Buffer.from('pixels') }] }, () => true)
    );

    await expect(image!.read()).rejects.toThrow('The paste is over');
  });
});
