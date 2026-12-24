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
import type { ExtensionConfig } from '../core/types';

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
