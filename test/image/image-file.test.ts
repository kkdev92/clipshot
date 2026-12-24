/**
 * Where an image is, on this machine and on others
 *
 * This suite runs on Windows, macOS and Linux, and a path of another machine
 * has to come out the same on all of them.
 */

import { describe, it, expect } from 'vitest';
import * as path from 'path';
import { toImageFile } from '../../src/image/image-file';
import { fileUri, remoteUri } from '../helpers/uri';

describe('toImageFile', () => {
  it('describes a file of this machine', () => {
    const folder = path.resolve('/workspace');
    const uri = fileUri(path.join(folder, 'shots', 'a b.png'));

    expect(toImageFile(uri, fileUri(folder))).toEqual({
      uri,
      absolutePath: path.join(folder, 'shots', 'a b.png'),
      relativePath: './shots/a b.png',
      fileName: 'a b.png',
    });
  });

  it('describes a file of a Linux machine the way that machine does', () => {
    const uri = remoteUri('/home/user/project/shots/画像 1.png');

    expect(toImageFile(uri, remoteUri('/home/user/project'))).toEqual({
      uri,
      absolutePath: '/home/user/project/shots/画像 1.png',
      relativePath: './shots/画像 1.png',
      fileName: '画像 1.png',
    });
  });

  it('describes a file of a Windows machine the way that machine does', () => {
    const uri = remoteUri('/c:/work/project/shots/a.png');

    expect(toImageFile(uri, remoteUri('/C:/work/project'))).toEqual({
      uri,
      absolutePath: 'c:\\work\\project\\shots\\a.png',
      relativePath: './shots/a.png',
      fileName: 'a.png',
    });
  });

  it('goes up to another folder of the workspace', () => {
    const { relativePath } = toImageFile(remoteUri('/work/two/a.png'), remoteUri('/work/one'));

    expect(relativePath).toBe('../two/a.png');
  });

  it.each([
    ['without a folder', undefined, 'c:/work/a.png'],
    ['from another drive', remoteUri('/d:/work'), 'c:/work/a.png'],
    ['from another machine', remoteUri('/c:/work', 'ssh-remote+other'), 'c:/work/a.png'],
    ['from this machine', fileUri('/work'), 'c:/work/a.png'],
  ])('has only the whole path %s', (_name, folder, expected) => {
    expect(toImageFile(remoteUri('/c:/work/a.png'), folder).relativePath).toBe(expected);
  });
});
