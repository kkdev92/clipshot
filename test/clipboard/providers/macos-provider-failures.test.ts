/**
 * What the macOS provider makes of an answer of osascript that has no image
 *
 * child_process is mocked, so this runs on every platform: the stand-in answers
 * the way the script does, and writes the file the script would write.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { exec } from 'child_process';
import { writeFileSync } from 'fs';

vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>();
  return { ...actual, exec: vi.fn() };
});

import { MacOSClipboardProvider } from '../../../src/clipboard/providers/macos-provider';
import { ClipboardError } from '../../../src/core/errors';
import { PNG_SIGNATURE } from '../../../src/core/constants';

type Done = (error: Error | null, result?: { stdout: string; stderr: string }) => void;

/** Has osascript answer with `said`, after it wrote `image`. */
function answer(said: string, image?: Buffer): void {
  vi.mocked(exec).mockImplementation(((
    command: string,
    options: { env?: NodeJS.ProcessEnv },
    done: Done
  ) => {
    if (!command.startsWith('osascript ')) {
      done(new Error(`${command}: not found`));
      return;
    }
    if (image !== undefined) {
      writeFileSync(options.env?.['CLIP_TEMP_PATH'] ?? '', image);
    }
    done(null, { stdout: said, stderr: '' });
  }) as never);
}

describe('MacOSClipboardProvider reading with osascript', () => {
  let provider: MacOSClipboardProvider;

  beforeEach(() => {
    vi.mocked(exec).mockReset();
    provider = new MacOSClipboardProvider();
  });

  afterEach(async () => {
    await provider.cleanup();
  });

  it('gives the image the script saved', async () => {
    answer('saved,false\n', PNG_SIGNATURE);

    expect(await provider.getImageData()).toEqual({
      hasImage: true,
      hasText: false,
      imageBuffer: PNG_SIGNATURE,
    });
  });

  it('finds no image where the script found none', async () => {
    answer('none,true\n');

    expect(await provider.getImageData()).toEqual({
      hasImage: false,
      hasText: true,
      imageBuffer: null,
    });
  });

  it('does not take an image that was not written for a clipboard without one', async () => {
    // The file is there before the script starts, and stays empty when the disk is full
    answer('saved,false\n');

    await expect(provider.getImageData()).rejects.toThrow(ClipboardError);
  });

  it('does not take a missing answer for a clipboard without an image', async () => {
    answer('');

    await expect(provider.getImageData()).rejects.toThrow(ClipboardError);
  });
});
