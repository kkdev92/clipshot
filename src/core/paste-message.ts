/**
 * What to tell the user after a paste
 */

import * as vscode from 'vscode';
import { KEYS } from './constants';
import type { ImageFile, PasteResult, ProcessedImage } from './types';

/**
 * The message for a paste that worked
 *
 * Each one is a sentence of its own. Put together from parts, it would be in
 * the word order of English in every language.
 *
 * @returns undefined when no image was pasted, and there is nothing to tell
 */
export function describePaste(result: PasteResult): string | undefined {
  const saved = result.saved ?? [];
  const linked = result.linked ?? [];
  const [image] = saved;

  if (image === undefined) {
    if (linked.length === 0) {
      return undefined;
    }
    return result.destination === 'clipboard'
      ? vscode.l10n.t('Link copied - press {0} to paste: {1}', KEYS.PASTE, nameOf(linked))
      : vscode.l10n.t('Linked to {0}', nameOf(linked));
  }
  const names = nameOf(saved);

  switch (result.destination) {
    case 'clipboard':
      // Nothing received the path, so the message has to say what to do next.
      if (saved.length === 1) {
        return linked.length === 0
          ? vscode.l10n.t('Image saved! Path copied - press {0} to paste: {1}', KEYS.PASTE, names)
          : vscode.l10n.t(
              'Image saved! Path copied - press {0} to paste: {1}, linked to {2} more',
              KEYS.PASTE,
              names,
              linked.length
            );
      }
      return linked.length === 0
        ? vscode.l10n.t(
            '{0} images saved! Path copied - press {1} to paste: {2}',
            saved.length,
            KEYS.PASTE,
            names
          )
        : vscode.l10n.t(
            '{0} images saved! Path copied - press {1} to paste: {2}, linked to {3} more',
            saved.length,
            KEYS.PASTE,
            names,
            linked.length
          );
    case 'terminal':
      // Worth naming: the path was typed rather than run, and the cursor is
      // sitting right after it.
      return vscode.l10n.t('Image saved and path typed into the terminal: {0}', names);
    case 'terminal-paste':
      return vscode.l10n.t('Image saved and pasted into the terminal: {0}', names);
    default:
      if (saved.length === 1) {
        const measures = measuresOf(image);
        return linked.length === 0
          ? vscode.l10n.t('Image saved: {0} ({1})', names, measures)
          : vscode.l10n.t(
              'Image saved: {0} ({1}), linked to {2} more',
              names,
              measures,
              linked.length
            );
      }
      return linked.length === 0
        ? vscode.l10n.t('{0} images saved: {1}', saved.length, names)
        : vscode.l10n.t('{0} images saved: {1}, linked to {2} more', saved.length, names, linked.length);
  }
}

/** The path of the first image, and how many there are besides it. */
function nameOf(images: readonly ImageFile[]): string {
  const first = images[0]?.relativePath ?? '';
  const rest = images.length - 1;
  return rest > 0 ? vscode.l10n.t('{0} and {1} more', first, rest) : first;
}

function measuresOf({ fileSize, dimensions }: ProcessedImage): string {
  const size = `${(fileSize / (1024 * 1024)).toFixed(2)}MB`;
  return dimensions === null
    ? size
    : `${size}, ${String(dimensions.width)}x${String(dimensions.height)}`;
}
