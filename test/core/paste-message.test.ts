/**
 * What a paste tells the user
 */

import { describe, it, expect } from 'vitest';
import { describePaste } from '../../src/core/paste-message';
import type { ImageFile, ProcessedImage } from '../../src/core/types';
import { toImageFile } from '../../src/image/image-file';
import { fileUri } from '../helpers/uri';

const KEYS = process.platform === 'darwin' ? 'Cmd+V' : 'Ctrl+V';

function file(name: string): ImageFile {
  return toImageFile(fileUri(`/workspace/${name}`), fileUri('/workspace'));
}

function saved(name: string, dimensions: ProcessedImage['dimensions'] = { width: 800, height: 600 }): ProcessedImage {
  const fileSize = 1.5 * 1024 * 1024;
  return { ...file(name), format: 'png', fileSize, fingerprint: '', dimensions };
}

describe('describePaste', () => {
  it('has nothing to say about a paste without an image', () => {
    expect(describePaste({ success: true })).toBeUndefined();
    expect(describePaste({ success: true, saved: [], linked: [] })).toBeUndefined();
  });

  it.each([
    ['one image', [saved('1.png')], [], 'Image saved: ./1.png (1.50MB, 800x600)'],
    ['one of unknown size', [saved('1.svg', null)], [], 'Image saved: ./1.svg (1.50MB)'],
    ['three images', [saved('1.png'), saved('2.png'), saved('3.png')], [], '3 images saved: ./1.png and 2 more'],
    ['a new one and two that were there', [saved('1.png')], [file('a.png'), file('b.png')], 'Image saved: ./1.png (1.50MB, 800x600), linked to 2 more'],
    ['only images that were there', [], [file('a.png'), file('b.png')], 'Linked to ./a.png and 1 more'],
  ])('names what went into an editor: %s', (_name, savedImages, linked, expected) => {
    expect(describePaste({ success: true, saved: savedImages, linked, destination: 'editor' })).toBe(expected);
  });

  it.each([
    ['only an image that was there', [], [file('a.png')], `Link copied - press ${KEYS} to paste: ./a.png`],
    ['images that were there', [], [file('a.png'), file('b.png')], `Link copied - press ${KEYS} to paste: ./a.png and 1 more`],
    ['a new one and one that was there', [saved('1.png')], [file('a.png')], `Image saved! Path copied - press ${KEYS} to paste: ./1.png, linked to 1 more`],
    ['two new ones and two that were there', [saved('1.png'), saved('2.png')], [file('a.png'), file('b.png')], `2 images saved! Path copied - press ${KEYS} to paste: ./1.png and 1 more, linked to 2 more`],
  ])('says so when the links went to the clipboard: %s', (_name, savedImages, linked, expected) => {
    expect(describePaste({ success: true, saved: savedImages, linked, destination: 'clipboard' })).toBe(expected);
  });

  it('says which keys to press when the path is on the clipboard', () => {
    expect(describePaste({ success: true, saved: [saved('1.png')], destination: 'clipboard' })).toBe(
      `Image saved! Path copied - press ${KEYS} to paste: ./1.png`
    );
    expect(
      describePaste({ success: true, saved: [saved('1.png'), saved('2.png')], destination: 'clipboard' })
    ).toBe(`2 images saved! Path copied - press ${KEYS} to paste: ./1.png and 1 more`);
  });

  it('says how the path got into a terminal', () => {
    expect(describePaste({ success: true, saved: [saved('1.png')], destination: 'terminal' })).toBe(
      'Image saved and path typed into the terminal: ./1.png'
    );
    expect(describePaste({ success: true, saved: [saved('1.png')], destination: 'terminal-paste' })).toBe(
      'Image saved and pasted into the terminal: ./1.png'
    );
  });
});
