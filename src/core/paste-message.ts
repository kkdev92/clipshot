/**
 * What to tell the user after a paste
 */

import type { ImageFile, PasteResult, ProcessedImage } from './types';

/** The keys that paste, for the message that asks for them. */
const PASTE_KEYS = process.platform === 'darwin' ? 'Cmd+V' : 'Ctrl+V';

/**
 * The message for a paste that worked
 *
 * @returns undefined when no image was pasted, and there is nothing to tell
 */
export function describePaste(result: PasteResult): string | undefined {
  const saved = result.saved ?? [];
  const linked = result.linked ?? [];
  const [image] = saved;

  if (image === undefined) {
    return linked.length === 0 ? undefined : `Linked to ${nameOf(linked)}`;
  }
  const names = nameOf(saved);
  const others = linked.length === 0 ? '' : `, linked to ${String(linked.length)} more`;

  switch (result.destination) {
    case 'clipboard':
      // Nothing received the path, so the message has to say what to do next.
      return `${titleOf(saved)} saved! Path copied - press ${PASTE_KEYS} to paste: ${names}`;
    case 'terminal':
      // Worth naming: the path was typed rather than run, and the cursor is
      // sitting right after it.
      return `Image saved and path typed into the terminal: ${names}`;
    case 'terminal-paste':
      return `Image saved and pasted into the terminal: ${names}`;
    default:
      return saved.length === 1
        ? `Image saved: ${names} (${measuresOf(image)})${others}`
        : `${titleOf(saved)} saved: ${names}${others}`;
  }
}

function titleOf(images: readonly ImageFile[]): string {
  return images.length === 1 ? 'Image' : `${String(images.length)} images`;
}

/** The path of the first image, and how many there are besides it. */
function nameOf(images: readonly ImageFile[]): string {
  const [first] = images;
  const rest = images.length - 1;
  return `${first?.relativePath ?? ''}${rest > 0 ? ` and ${String(rest)} more` : ''}`;
}

function measuresOf({ fileSize, dimensions }: ProcessedImage): string {
  const size = `${(fileSize / (1024 * 1024)).toFixed(2)}MB`;
  return dimensions === null
    ? size
    : `${size}, ${String(dimensions.width)}x${String(dimensions.height)}`;
}
