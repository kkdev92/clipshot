/**
 * How the path of an image gets into a terminal
 *
 * A shell needs the path as text. The command-line AI tools want the image,
 * and take it from a paste: when the pasted text is the path of an image file,
 * they attach the file. They tell a paste from typing by the marks a terminal
 * puts around pasted text once a program has asked for them, and they need the
 * full path, because a relative one is not looked up.
 */

import type * as vscode from 'vscode';
import type { ExtensionConfig, ImageFile } from '../core/types';
import { fromHere, pathInside, relativePath } from '../image/image-file';

/**
 * What VS Code calls the AI tools it recognizes in a terminal
 *
 * The documentation of `TerminalState.shell` does not list them. A name that
 * changes there makes the path typed again, as it is for every other program.
 */
const AI_TOOLS: ReadonlySet<string> = new Set([
  'claude',
  'codex',
  'commandcode',
  'copilot',
  'gemini',
]);

const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';

/**
 * Whether an image goes into a terminal as a paste of its full path
 *
 * Only a plain path does: someone who asked for Markdown or HTML gets that, and
 * no tool takes it for an image.
 */
export function isPasted(config: ExtensionConfig, terminal: vscode.Terminal): boolean {
  if (config.insert.format !== 'auto' && config.insert.format !== 'path') {
    return false;
  }
  switch (config.terminal.delivery) {
    case 'paste':
      return true;
    case 'type':
      return false;
    case 'auto':
      return AI_TOOLS.has(terminal.state.shell ?? '');
  }
}

/**
 * The folder that the shell in a terminal is in
 *
 * VS Code knows it where its shell integration works.
 *
 * @param terminal - The terminal
 * @param folder - A folder on the machine that the window is for
 * @returns undefined when it is not known, or is a path of another system: a
 *   shell of WSL in a window of Windows has paths of its own for the same files
 */
export function shellFolder(
  terminal: vscode.Terminal | undefined,
  folder: vscode.Uri
): vscode.Uri | undefined {
  const cwd = terminal?.shellIntegration?.cwd;
  if (cwd === undefined) {
    return undefined;
  }
  // VS Code takes it for a folder of this machine, wherever the terminal is
  const here = folder.scheme === 'file' ? cwd : folder.with({ path: cwd.path });
  const isAlike =
    hasDrive(here) === hasDrive(folder) && (here.authority === '') === (folder.authority === '');
  return isAlike ? here : undefined;
}

function hasDrive(uri: vscode.Uri): boolean {
  return /^\/[a-z]:/i.test(uri.path);
}

/**
 * The path of an image, from the folder that the shell in a terminal is in
 *
 * Where that is not known, it is taken to be the workspace folder, which is
 * where a terminal starts. And from somewhere else, the full path is easier to
 * read than the way there.
 *
 * @param image - The image that was saved
 * @param folder - The workspace folder that it is in
 * @param terminal - The terminal that gets the path
 */
export function pathInShell(
  image: ImageFile,
  folder: vscode.Uri,
  terminal: vscode.Terminal
): string {
  const here = shellFolder(terminal, folder);
  if (here === undefined) {
    return image.relativePath;
  }
  const way = pathInside(folder, here) === undefined ? undefined : relativePath(here, image.uri);
  return way === undefined ? image.absolutePath.replace(/\\/g, '/') : fromHere(way);
}

/**
 * A saved path as one line a terminal can take.
 */
export function toTerminalLine(text: string): string {
  // A newline would submit the line rather than type it. `sendText` appends
  // none, but one already inside the text would do the job itself — and
  // `saveDirectory` reaches the path without passing through
  // `sanitizeFileName`, which is what strips control characters everywhere
  // else. The other control characters go with it: bash and zsh submit the
  // line on Ctrl+O as well, and a Windows terminal reads the Enter key in an
  // escape sequence, whose 8-bit form a folder there can be named with.
  // eslint-disable-next-line no-control-regex
  const line = text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').trim();

  // A shell splits on spaces, so a path holding one has to arrive quoted.
  // Quotes inside are not escaped, and deliberately: `sanitizeFileName`
  // removes `"` from the file name, the only other way one reaches the path is
  // a `saveDirectory` the validator already warns about, and the escape
  // character differs between POSIX shells and PowerShell — inventing one
  // would break whichever shell it guessed wrong about. A path that cannot be
  // quoted is sent bare.
  return /\s/.test(line) && !line.includes('"') ? `"${line}"` : line;
}

/**
 * A path with the marks of a paste around it
 *
 * The marks cannot be in the path itself: it has no control characters left.
 */
export function toTerminalPaste(path: string): string {
  return PASTE_START + toTerminalLine(path) + PASTE_END;
}
