/**
 * Looking for images that nothing in the workspace mentions
 *
 * Every image that is pasted is saved. One that went to a program in the
 * terminal, or whose text has been deleted since, stays in the folder, and
 * looks like all the others there.
 */

import { isUtf8 } from 'buffer';
import * as vscode from 'vscode';
import { IMAGE_FILE, TIME_VARIABLES, VARIABLE } from '../core/constants';
import { escapeRegExp, MentionSearch } from '../document/mentions';
import { isLink, stepsTo } from '../image/folder-steps';
import { pathInside } from '../image/image-file';

/** An image that no file mentions. */
export interface UnusedImage {
  readonly uri: vscode.Uri;
  readonly size: number;
  /** When it was last changed, in milliseconds. */
  readonly modified: number;
}

export interface SearchResult {
  /** How many images there are in the folders that images are saved in. */
  readonly total: number;
  /** The ones that no file mentions, the latest first. */
  readonly unused: readonly UnusedImage[];
  /**
   * Files that were too large to look into, or could not be read. One with
   * letters in an encoding that nobody knows is among them if that matters
   */
  readonly unread: readonly vscode.Uri[];
}

/** What is in a file. */
interface FileText {
  readonly text: string;
  /** Whether there are letters in it that could not be read. */
  readonly isGarbled: boolean;
}

export interface SearchOptions {
  /** The save directories that are set for a workspace folder. */
  readonly directoriesIn: (folder: vscode.Uri) => readonly string[];
  readonly signal: AbortSignal;
  readonly onProgress: (done: number, total: number) => void;
}

/** What VS Code does not leave out by itself, and has too many files to read. */
const EXCLUDED = '{**/node_modules/**,**/.git/**}';

/** Files whose content is no text, by the extension. */
const NOT_TEXT = new RegExp(
  `\\.(?:${[
    'png|jpe?g|gif|webp|avif|bmp|ico|tiff?|heic|psd',
    'mp[34]|m4[av]|mov|webm|avi|mkv|wav|ogg|flac',
    'zip|gz|tgz|bz2|xz|zst|7z|rar|tar|jar|nupkg|vsix|whl|iso|dmg|msi|cab|deb|rpm',
    'exe|dll|so|dylib|lib|a|o|obj|pdb|class|pyc|wasm|node|bin',
    'ttf|otf|woff2?|eot',
    'pdf|docx?|xlsx?|pptx?|od[tsp]',
    'db|sqlite3?|parquet|npy|npz|pkl|h5|onnx|pt|safetensors|gguf',
  ].join('|')})$`,
  'i'
);

/** The variable of a save directory that stands for any number of folders. */
const DOCUMENT_FOLDER_NAME = 'documentRelativeDirName';

/** A part of a save directory with nothing but that variable in it. */
const DOCUMENT_FOLDER = `\${${DOCUMENT_FOLDER_NAME}}`;

const TIME: ReadonlySet<string> = new Set(TIME_VARIABLES);

/** A larger file is data. A notebook with pictures in its output is not that large. */
const MAX_TEXT_BYTES = 20 * 1024 * 1024;

/** How many files are read at the same time. */
const PARALLEL_READS = 16;

/** Nothing has a zero this early that is text, except in UTF-16. */
const TEXT_START_BYTES = 8000;

/** What comes in the place of a letter that could not be read. */
const UNREADABLE = String.fromCharCode(0xfffd);

/**
 * Looks for the images that no file of the workspace mentions
 *
 * @returns undefined when the search was called off
 */
export async function findUnusedImages({
  directoriesIn,
  signal,
  onProgress,
}: SearchOptions): Promise<SearchResult | undefined> {
  const images = new Map<string, vscode.Uri>();
  const texts = new Map<string, vscode.Uri>();
  for (const { uri: folder } of vscode.workspace.workspaceFolders ?? []) {
    const directories = directoriesIn(folder);
    const isSavedImage = savedImagesIn(directories);
    const found = new Map<string, vscode.Uri>();
    for (const file of await listFiles(folder, signal)) {
      const path = pathInside(folder, file) ?? '';
      if (IMAGE_FILE.test(path) && isSavedImage(path)) {
        found.set(keyOf(file), file);
      }
      if (!NOT_TEXT.test(path)) {
        // The other machine of a remote window can tell README.md from readme.md
        texts.set(file.toString(), file);
      }
    }
    // That list leaves out what `files.exclude` hides, and a folder with
    // nothing but images is one that people hide
    for (const directory of directories.filter((name) => name.match(VARIABLE) === null)) {
      for (const image of await listImages(vscode.Uri.joinPath(folder, directory))) {
        // The setting can be in another case than the folder. The list is right
        found.set(keyOf(image), found.get(keyOf(image)) ?? image);
      }
    }
    for (const image of await withoutForeign(folder, [...found.values()])) {
      images.set(keyOf(image), image);
    }
  }

  const search = new MentionSearch([...images.values()].map(nameOf));
  readOpenDocuments(search, texts);
  const unread: vscode.Uri[] = [];
  const garbled: vscode.Uri[] = [];
  let done = 0;
  await inParallel([...texts.values()], async (file) => {
    if (signal.aborted || search.isDone) {
      return;
    }
    const content = await readText(file);
    if (content === undefined) {
      unread.push(file);
    } else {
      search.read(content.text);
      if (content.isGarbled) {
        garbled.push(file);
      }
    }
    done += 1;
    onProgress(done, texts.size);
  });
  if (signal.aborted) {
    return undefined;
  }
  // The letters of ASCII can be read all the same, in nearly every encoding
  if ([...images.values()].map(nameOf).some((name) => /\P{ASCII}/u.test(name) && !search.has(name))) {
    unread.push(...garbled);
  }

  const unused: UnusedImage[] = [];
  await inParallel(
    [...images.values()].filter((image) => !search.has(nameOf(image))),
    async (uri) => {
      const stat = await statOf(uri);
      if (stat !== undefined && !isLink(stat)) {
        unused.push({ uri, size: stat.size, modified: stat.mtime });
      }
    }
  );
  return {
    total: images.size,
    unused: unused.sort((one, other) => other.modified - one.modified),
    unread,
  };
}

/** One key for a file, also where its folder is written in another case. */
function keyOf(file: vscode.Uri): string {
  return file.toString().toLowerCase();
}

/**
 * The images in folders of the workspace folder itself
 *
 * ClipShot saves nothing outside it. A setting can lead there all the same, and
 * so can a symbolic link; what is behind one belongs to something else as well.
 * A folder that cannot be told from one is left out with them.
 */
async function withoutForeign(
  folder: vscode.Uri,
  images: readonly vscode.Uri[]
): Promise<readonly vscode.Uri[]> {
  const directories = new Map(images.map((image) => [directoryOf(image), vscode.Uri.joinPath(image, '..')]));
  await inParallel([...directories], async ([key, directory]) => {
    const steps = await stepsTo(folder, directory);
    if (steps === undefined || steps.some((step) => isLink(step) || step.problem !== undefined)) {
      directories.delete(key);
    }
  });
  return images.filter((image) => directories.has(directoryOf(image)));
}

/** Whether a path in a workspace folder is that of an image in a save directory. */
function savedImagesIn(directories: readonly string[]): (path: string) => boolean {
  const patterns = directories.map((directory) => {
    const parts = partsOf(directory)?.map(toPattern);
    return parts && new RegExp(`^${parts.join('')}[^/]+$`, 'i');
  });
  return (path) => patterns.some((pattern) => pattern?.test(path) === true);
}

/**
 * The folders that the setting names, one in the other
 *
 * @returns undefined when it leads out of the workspace folder
 */
function partsOf(directory: string): readonly string[] | undefined {
  const parts: string[] = [];
  for (const part of directory.split('/')) {
    if (part === '..') {
      // Any folder is also the one above another
      if (parts.at(-1) !== DOCUMENT_FOLDER && parts.pop() === undefined) {
        return undefined;
      }
    } else if (part !== '' && part !== '.') {
      parts.push(part);
    }
  }
  return parts;
}

/** A folder of the setting, with all that can be in the place of the variables. */
function toPattern(part: string): string {
  if (part === DOCUMENT_FOLDER) {
    return '(?:[^/]+/)*';
  }
  const name = part
    .split(VARIABLE)
    .map((piece, index) => {
      // Text and the names of variables take turns
      if (index % 2 === 0) {
        return escapeRegExp(piece);
      }
      if (piece === DOCUMENT_FOLDER_NAME) {
        return '.*';
      }
      return TIME.has(piece) ? `\\d{${piece.length}}` : '[^/]*';
    })
    .join('');
  // A document can be without a name, and a part that comes out empty is left out
  return `(?:${name}/)${new RegExp(`^${name}$`).test('') ? '?' : ''}`;
}

async function listFiles(folder: vscode.Uri, signal: AbortSignal): Promise<vscode.Uri[]> {
  const source = new vscode.CancellationTokenSource();
  const cancel = (): void => source.cancel();
  signal.addEventListener('abort', cancel);
  try {
    return await vscode.workspace.findFiles(
      new vscode.RelativePattern(folder, '**/*'),
      EXCLUDED,
      undefined,
      source.token
    );
  } finally {
    signal.removeEventListener('abort', cancel);
    source.dispose();
  }
}

async function listImages(directory: vscode.Uri): Promise<vscode.Uri[]> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(directory);
    return entries
      .filter(([name, type]) => (type & vscode.FileType.File) !== 0 && IMAGE_FILE.test(name))
      .map(([name]) => vscode.Uri.joinPath(directory, name));
  } catch {
    // Nothing has been saved there yet
    return [];
  }
}

/**
 * Reads what VS Code has open
 *
 * What has not been saved yet, and the cells of a notebook, are not in a file.
 * And VS Code can know the encoding of a file that is open: the user has
 * chosen it.
 */
function readOpenDocuments(search: MentionSearch, texts: ReadonlyMap<string, vscode.Uri>): void {
  for (const document of vscode.workspace.textDocuments) {
    // Not everything VS Code shows as text is a document: the log of this
    // extension names every image there is
    if (
      document.isDirty ||
      document.isUntitled ||
      document.uri.scheme === 'vscode-notebook-cell' ||
      texts.has(document.uri.toString())
    ) {
      search.read(document.getText());
    }
  }
}

/** @returns undefined when the file is too large, or cannot be read */
async function readText(file: vscode.Uri): Promise<FileText | undefined> {
  const stat = await statOf(file);
  if (stat === undefined || stat.size > MAX_TEXT_BYTES) {
    return undefined;
  }
  try {
    return await decode(Buffer.from(await vscode.workspace.fs.readFile(file)), file);
  } catch {
    return undefined;
  }
}

/** The text of a file, or an empty one when it holds something else. */
async function decode(data: Buffer, file: vscode.Uri): Promise<FileText> {
  if (data[0] === 0xff && data[1] === 0xfe) {
    return { text: data.toString('utf16le'), isGarbled: false };
  }
  if (data[0] === 0xfe && data[1] === 0xff) {
    const swapped = data.subarray(0, data.length & ~1).swap16();
    return { text: swapped.toString('utf16le'), isGarbled: false };
  }
  const hasZero = data.subarray(0, TEXT_START_BYTES).includes(0);
  if (!hasZero && isUtf8(data)) {
    return { text: data.toString('utf8'), isGarbled: false };
  }

  let text: string;
  try {
    // It goes by `files.encoding` and `files.autoGuessEncoding`, and knows
    // UTF-16 without a mark at the start. What is no text makes it fail
    text = await vscode.workspace.decode(data, { uri: file });
  } catch {
    text = hasZero ? '' : data.toString('utf8');
  }
  return text.includes('\0')
    ? { text: '', isGarbled: false }
    : { text, isGarbled: text.includes(UNREADABLE) };
}

async function statOf(file: vscode.Uri): Promise<vscode.FileStat | undefined> {
  try {
    return await vscode.workspace.fs.stat(file);
  } catch {
    return undefined;
  }
}

function nameOf({ path }: vscode.Uri): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function directoryOf({ path }: vscode.Uri): string {
  return path.slice(0, path.lastIndexOf('/'));
}

async function inParallel<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  // One queue for all of them, so each takes the next item when it is ready
  const queue = items.values();
  await Promise.all(
    Array.from({ length: PARALLEL_READS }, async () => {
      for (const item of queue) {
        await work(item);
      }
    })
  );
}
