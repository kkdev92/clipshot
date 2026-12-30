/**
 * Looking for images that no file mentions, among real files
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  findUnusedImages,
  type SearchOptions,
  type SearchResult,
} from '../../src/cleanup/unused-images';
import { createDocument } from '../helpers/document';
import { fileSystemError } from '../helpers/remote-machine';
import { fileUri } from '../helpers/uri';
import { openWorkspace } from '../helpers/workspace';

describe('findUnusedImages', () => {
  let root: string;
  let readFile: ReturnType<typeof vi.fn<(uri: vscode.Uri) => Promise<Uint8Array>>>;

  /** Files by their path, with what is in them. */
  async function write(files: Readonly<Record<string, string | Buffer>>): Promise<void> {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(root, name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content);
    }
  }

  async function search(
    directories: readonly string[] = ['.clipshot'],
    options: Partial<SearchOptions> = {}
  ): Promise<SearchResult | undefined> {
    return findUnusedImages({
      directoriesIn: () => directories,
      signal: new AbortController().signal,
      onProgress: () => undefined,
      ...options,
    });
  }

  function pathsOf(uris: readonly vscode.Uri[]): string[] {
    return uris.map((uri) => path.relative(root, uri.fsPath).split(path.sep).join('/')).sort();
  }

  async function unusedIn(...directories: string[]): Promise<string[]> {
    const result = await search(directories.length === 0 ? undefined : directories);
    return pathsOf(result!.unused.map(({ uri }) => uri));
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'clipshot-unused-'));
    openWorkspace([root]);
    Object.assign(vscode.workspace, { textDocuments: [] });
    readFile = vi.fn((uri) => fs.readFile(uri.fsPath));
    Object.assign(vscode.workspace.fs, {
      readFile,
      stat: async (uri: vscode.Uri) => {
        const { size, mtimeMs } = await fs.stat(uri.fsPath);
        const isLink = (await fs.lstat(uri.fsPath)).isSymbolicLink();
        return { size, mtime: mtimeMs, type: isLink ? vscode.FileType.SymbolicLink : 0 };
      },
      readDirectory: async (uri: vscode.Uri) => {
        const entries = await fs.readdir(uri.fsPath, { withFileTypes: true });
        return entries.map((entry) => [entry.name, entry.isDirectory() ? 2 : 1]);
      },
    });
    vi.mocked(vscode.workspace.findFiles).mockImplementation(async (include) => {
      const folder = (include as vscode.RelativePattern).baseUri.fsPath;
      const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => fileUri(path.join(entry.parentPath, entry.name)));
    });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('finds the images in the save directory that no file mentions', async () => {
    await write({
      '.clipshot/a.png': 'a',
      '.clipshot/b.webp': 'b',
      '.clipshot/c.svg': '<svg/>',
      '.clipshot/d.gif': 'd',
      '.clipshot/notes.txt': 'not an image',
      'assets/logo.png': 'saved by somebody else',
      'README.md': '![a](./.clipshot/a.png)',
      'src/page.tsx': "import c from '../.clipshot/c.svg';",
    });

    const result = await search();

    expect(pathsOf(result!.unused.map(({ uri }) => uri))).toEqual([
      '.clipshot/b.webp',
      '.clipshot/d.gif',
    ]);
    expect(result).toMatchObject({ total: 4, unread: [] });
  });

  it('puts the latest first, and says how large each is', async () => {
    await write({ '.clipshot/old.png': '1', '.clipshot/new.png': '22' });
    await fs.utimes(path.join(root, '.clipshot/old.png'), 1000, 1000);

    const { unused } = (await search())!;

    expect(unused.map(({ uri, size }) => [path.basename(uri.fsPath), size])).toEqual([
      ['new.png', 2],
      ['old.png', 1],
    ]);
  });

  it.each([
    ['${documentRelativeDirName}/images', ['images/a.png', 'docs/x/images/a.png'], ['docs/a.png']],
    ['${documentRelativeDirName}/../images', ['images/a.png', 'docs/images/a.png'], ['docs/a.png']],
    [
      'shots/of-${documentRelativeDirName}',
      ['shots/of-/a.png', 'shots/of-docs/a.png', 'shots/of-docs/x/y/a.png'],
      ['shots/a.png', 'shots/docs/x/a.png', 'of-docs/a.png'],
    ],
    [
      '${documentRelativeDirName}-${yyyy}/shots',
      ['docs-2026/shots/a.png', 'docs/x-2026/shots/a.png'],
      ['docs/shots/a.png', 'docs-2026/a.png', 'docs-2026/x/shots/b/a.png'],
    ],
    ['docs/../${yyyy}/shots', ['2026/shots/a.png'], ['docs/2026/shots/a.png', 'shots/a.png']],
    ['../${yyyy}', [], ['2026/a.png']],
    ['assets/${documentBaseName}', ['assets/a.png', 'assets/guide/a.png'], ['assets/x/y/a.png']],
    ['shots/${yyyy}-${MM}', ['shots/2026-12/a.png'], ['shots/a.png', 'shots/2026/a.png']],
    ['shots/${yyyy}', ['shots/2026/a.png'], ['shots/a.png', 'shots/old/a.png', 'shots/20261/a.png']],
    ['Shots.old', ['shots.old/a.png'], ['shotsxold/a.png', 'shots.old/x/a.png']],
    ['.', ['a.png'], ['x/a.png']],
  ])('looks into every folder that %s can stand for', async (directory, inside, outside) => {
    await write(Object.fromEntries([...inside, ...outside].map((name) => [name, 'x'])));

    expect(await unusedIn(directory)).toEqual([...inside].sort());
  });

  it('finds the images in a folder that files.exclude hides', async () => {
    await write({
      '.clipshot/a.png': 'x',
      '.clipshot/b.png': 'x',
      '.clipshot/notes.txt': '',
      '.clipshot/old.png/x.txt': '',
      'README.md': 'a.png',
    });
    const all = vi.mocked(vscode.workspace.findFiles).getMockImplementation()!;
    vi.mocked(vscode.workspace.findFiles).mockImplementation(async (...args) =>
      (await all(...args)).filter(({ path: file }) => !file.includes('/.clipshot/'))
    );

    // Written in another case, which is the same folder on Windows and macOS
    expect(await unusedIn(process.platform === 'linux' ? '.clipshot' : '.ClipShot')).toHaveLength(1);
  });

  it('names an image once, however its folder is written', async () => {
    await write({ '.clipshot/a.png': 'x' });

    expect(await unusedIn('.clipshot', process.platform === 'linux' ? './.clipshot' : '.ClipShot'))
      .toHaveLength(1);
  });

  it('leaves out a folder outside the workspace folder, where nothing is saved', async () => {
    await write({ 'project/README.md': '', 'elsewhere/a.png': 'x' });
    openWorkspace([path.join(root, 'project')]);

    expect(await search(['../elsewhere'])).toMatchObject({ total: 0, unused: [] });
  });

  it.each(['shots', 'shots/${documentBaseName}', '${documentRelativeDirName}/new'])(
    'leaves out what is behind a symbolic link in %s',
    async (directory) => {
      await write({ 'project/README.md': '', 'elsewhere/a.png': 'x', 'elsewhere/new/b.png': 'x' });
      await fs.symlink(path.join(root, 'elsewhere'), path.join(root, 'project/shots'), 'junction');
      const project = path.join(root, 'project');
      openWorkspace([project]);
      // VS Code goes through links to folders
      vi.mocked(vscode.workspace.findFiles).mockResolvedValue(
        ['README.md', 'shots/a.png', 'shots/new/b.png'].map((name) => fileUri(path.join(project, name)))
      );

      expect(await search([directory])).toMatchObject({ total: 0, unused: [] });
    }
  );

  it('leaves out a link to an image, which has not been saved there', async () => {
    await write({ '.clipshot/a.png': 'x', '.clipshot/link.png': 'x' });
    const { stat } = vscode.workspace.fs;
    Object.assign(vscode.workspace.fs, {
      stat: async (uri: vscode.Uri) => ({
        ...(await stat(uri)),
        ...(uri.fsPath.endsWith('link.png') && {
          type: vscode.FileType.File | vscode.FileType.SymbolicLink,
        }),
      }),
    });

    expect(await unusedIn()).toEqual(['.clipshot/a.png']);
  });

  it('looks into the folders of all the settings', async () => {
    await write({ 'one/a.png': 'x', 'two/b.png': 'x', 'three/c.png': 'x' });

    expect(await unusedIn('one', 'two')).toEqual(['one/a.png', 'two/b.png']);
  });

  it('looks for an image of one workspace folder in the files of all', async () => {
    await write({ 'one/.clipshot/a.png': 'x', 'one/.clipshot/b.png': 'x', 'two/x.md': 'a.png' });
    openWorkspace([path.join(root, 'one'), path.join(root, 'two')]);

    expect(await unusedIn()).toEqual(['one/.clipshot/b.png']);
  });

  it('counts what has not been saved yet, and not what VS Code writes itself', async () => {
    await write({ '.clipshot/a.png': 'x', '.clipshot/b.png': 'x', '.clipshot/c.png': 'x' });
    const at = (name: string, scheme = 'file'): vscode.Uri =>
      ({ ...fileUri(path.join(root, name)), scheme }) as vscode.Uri;
    Object.assign(vscode.workspace, {
      textDocuments: [
        Object.assign(createDocument(at('a.md'), 'markdown', false, 'a.png'), { isDirty: true }),
        createDocument(at('b.ipynb', 'vscode-notebook-cell'), 'markdown', false, 'b.png'),
        createDocument(at('ClipShot', 'output'), 'log', false, 'Image saved: c.png'),
      ],
    });

    expect(await unusedIn()).toEqual(['.clipshot/c.png']);
  });

  it('reads text in UTF-16, and passes over what is no text', async () => {
    const text = '\uFEFF![](a.png)';
    const little = Buffer.from(text, 'utf16le');
    await write({
      '.clipshot/a.png': 'x',
      '.clipshot/b.png': 'x',
      '.clipshot/c.png': 'x',
      'little.md': little,
      'big.md': Buffer.from(text.replace('a.png', 'b.png'), 'utf16le').swap16(),
      'data': Buffer.from('\0\0\0c.png'),
      'data.zip': 'c.png',
    });

    expect(await unusedIn()).toEqual(['.clipshot/c.png']);
    const read = readFile.mock.calls.map(([uri]) => path.basename(uri.fsPath));
    expect(read.sort()).toEqual(['big.md', 'data', 'little.md']);
  });

  it('reads both of two files whose names differ in case only', async () => {
    // Not on Windows or macOS, but on the machine of a remote window
    await write({ '.clipshot/a.png': 'x', 'NOTES.md': '', 'notes.md': '' });
    vi.mocked(vscode.workspace.findFiles).mockResolvedValue(
      ['.clipshot/a.png', 'NOTES.md', 'notes.md'].map((name) => fileUri(path.join(root, name)))
    );
    readFile.mockImplementation(async (uri) =>
      Buffer.from(uri.fsPath.endsWith('NOTES.md') ? 'a.png' : 'nothing')
    );

    expect(await unusedIn()).toEqual([]);
  });

  describe('with a text that is not in UTF-8', () => {
    // In Shift_JIS, which Japanese text used to be in
    const NAME = '図.png';
    const TEXT = Buffer.from([...Buffer.from('![]('), 0x90, 0x7d, ...Buffer.from('.png)')]);

    function decodeAs(encoding: string): void {
      Object.assign(vscode.workspace, {
        decode: vi.fn(async (data: Uint8Array) => new TextDecoder(encoding).decode(data)),
      });
    }

    it('reads it the way VS Code does', async () => {
      decodeAs('shift_jis');
      await write({ [`.clipshot/${NAME}`]: 'x', 'old.md': TEXT });

      expect(await search()).toMatchObject({ total: 1, unused: [], unread: [] });
      expect(vi.mocked(vscode.workspace.decode).mock.calls.map(([, options]) => options)).toEqual([
        { uri: expect.objectContaining({ fsPath: path.join(root, 'old.md') }) as vscode.Uri },
      ]);
    });

    it('reads UTF-16 without a mark at the start', async () => {
      decodeAs('utf-16le');
      await write({ '.clipshot/a.png': 'x', 'old.md': Buffer.from('![](a.png)', 'utf16le') });

      expect(await unusedIn()).toEqual([]);
    });

    it('says that it could not be read when nobody knows the encoding', async () => {
      decodeAs('utf-8');
      await write({ [`.clipshot/${NAME}`]: 'x', '.clipshot/a.png': 'x', 'old.md': TEXT });

      const result = await search();

      expect(result!.unused).toHaveLength(2);
      expect(pathsOf(result!.unread)).toEqual(['old.md']);
    });

    it('is content with the letters that are the same in every encoding', async () => {
      decodeAs('utf-8');
      await write({
        '.clipshot/a.png': 'x',
        '.clipshot/b.png': 'x',
        'old.md': Buffer.concat([TEXT, Buffer.from('![](a.png)')]),
      });

      const result = await search();

      expect(pathsOf(result!.unused.map(({ uri }) => uri))).toEqual(['.clipshot/b.png']);
      expect(result!.unread).toEqual([]);
    });

    it('takes the text of a document that is open', async () => {
      decodeAs('utf-8');
      await write({ [`.clipshot/${NAME}`]: 'x', 'old.md': TEXT });
      Object.assign(vscode.workspace, {
        textDocuments: [
          createDocument(fileUri(path.join(root, 'old.md')), 'markdown', false, `![](${NAME})`),
        ],
      });

      expect(await search()).toMatchObject({ unused: [], unread: [] });
    });
  });

  it('leaves out a folder that may be a link, for all that can be told', async () => {
    await write({ 'shots/a.png': 'x', '.clipshot/b.png': 'x' });
    const { stat } = vscode.workspace.fs;
    Object.assign(vscode.workspace.fs, {
      stat: async (uri: vscode.Uri) => {
        if (path.basename(uri.fsPath) === 'shots') {
          throw fileSystemError('Unavailable');
        }
        return stat(uri);
      },
    });

    expect(await unusedIn('shots', '.clipshot')).toEqual(['.clipshot/b.png']);
  });

  it('says which files it has not read', async () => {
    await write({ '.clipshot/a.png': 'x', 'large.json': 'a.png', 'locked.md': 'a.png' });
    const { stat } = vscode.workspace.fs;
    Object.assign(vscode.workspace.fs, {
      stat: async (uri: vscode.Uri) => ({
        ...(await stat(uri)),
        ...(uri.fsPath.endsWith('large.json') && { size: 100 * 1024 * 1024 }),
      }),
    });
    readFile.mockRejectedValue(new Error('no permission'));

    const result = await search();

    expect(pathsOf(result!.unread)).toEqual(['large.json', 'locked.md']);
    expect(result!.unused).toHaveLength(1);
  });

  it('stops reading as soon as every image has been found', async () => {
    await write({
      '.clipshot/a.png': 'x',
      ...Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`docs/${i}.md`, 'a.png'])),
    });

    expect(await unusedIn()).toEqual([]);
    expect(readFile.mock.calls.length).toBeLessThan(40);
  });

  it('has nothing to read where there are no images', async () => {
    await write({ 'README.md': 'a.png' });

    expect(await search()).toEqual({ total: 0, unused: [], unread: [] });
    expect(readFile).not.toHaveBeenCalled();
  });

  it('leaves out an image that is gone by then', async () => {
    await write({ '.clipshot/a.png': 'x' });
    Object.assign(vscode.workspace.fs, {
      stat: () => Promise.reject(fileSystemError('FileNotFound')),
    });

    expect(await search()).toMatchObject({ total: 1, unused: [] });
  });

  it('reports how far it is', async () => {
    await write({ '.clipshot/a.png': 'x', 'one.md': '', 'two.md': '' });
    const steps: number[][] = [];

    await search(undefined, { onProgress: (...step) => void steps.push(step) });

    expect(steps).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('can be called off', async () => {
    await write({ '.clipshot/a.png': 'x', 'one.md': '', 'two.md': '' });
    const controller = new AbortController();
    readFile.mockImplementation((uri) => {
      controller.abort();
      return fs.readFile(uri.fsPath);
    });
    let token: vscode.CancellationToken | undefined;
    const findFiles = vi.mocked(vscode.workspace.findFiles).getMockImplementation()!;
    vi.mocked(vscode.workspace.findFiles).mockImplementation((...args) => {
      token = args[3];
      return findFiles(...args);
    });

    expect(await search(undefined, { signal: controller.signal })).toBeUndefined();
    expect(token).toBeDefined();
  });

  it('leaves out what other tools have installed', async () => {
    await search();

    expect(vscode.workspace.findFiles).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('**/node_modules/**'),
      undefined,
      expect.anything()
    );
  });
});
