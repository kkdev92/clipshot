/**
 * Integration tests for the reference a paste inserts
 *
 * The whole paste runs — a real sharp, real files — with only VS Code and the
 * clipboard mocked. What is checked is what a reader of the document sees: the
 * inserted Markdown or HTML is parsed, and the image's `src`, resolved against
 * the document, has to be the file that was saved.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';
import sharp from 'sharp';
import { marked } from 'marked';
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';
import * as vscode from 'vscode';
import { createMockLogger } from '@kkdev92/vscode-ext-kit/testing';
import type { ExtensionConfig } from '../../src/core/types';
import { DEFAULTS } from '../../src/core/constants';
import { clearSequenceCache } from '../../src/image/path-generator';
import { PasteHandler } from '../../src/keyboard/paste-handler';
import { getClipboardManager } from '../../src/clipboard/clipboard-manager';
import { createDocument, createEditor } from '../helpers/document';
import { installEditorPaste } from '../helpers/editor-paste';
import { fileUri } from '../helpers/uri';
import { defaultConfig, openWorkspace } from '../helpers/workspace';

vi.mock('../../src/clipboard/clipboard-manager', () => ({
  getClipboardManager: vi.fn(),
}));

/** Every `<img>` in an HTML fragment, as its attributes. */
function imagesIn(html: string): Record<string, string>[] {
  const images: Record<string, string>[] = [];
  const visit = (node: DefaultTreeAdapterMap['node']): void => {
    if ('tagName' in node && node.tagName === 'img') {
      images.push(Object.fromEntries(node.attrs.map((attribute) => [attribute.name, attribute.value])));
    }
    if ('childNodes' in node) {
      node.childNodes.forEach(visit);
    }
  };
  visit(parseFragment(html));
  return images;
}

/** The one image a reader of the document would see, from Markdown or HTML. */
async function imageIn(reference: string, language: 'markdown' | 'html'): Promise<Record<string, string>> {
  const html = language === 'markdown' ? await marked.parse(reference) : reference;
  const images = imagesIn(html);
  expect(images).toHaveLength(1);
  return images[0]!;
}

/** The file a `src` reaches from the document it is written in. */
function resolveFrom(documentPath: string, src: string): string {
  return fileURLToPath(new URL(src, pathToFileURL(documentPath)));
}

// The two ways an image gets into an editor: VS Code hands it over, or a
// clipboard tool reads it and the text is inserted by the extension.
describe.each(['VS Code', 'a clipboard tool'])('Paste references, with the image from %s', (route) => {
  let root: string;
  let config: ExtensionConfig;
  let picture: Buffer;

  /** Paste into a document at `documentPath`, and return what was inserted. */
  async function pasteInto(documentPath: string, languageId: string): Promise<string> {
    const document = createDocument(fileUri(documentPath), languageId);
    const log = await installEditorPaste({
      content: { files: [{ mimeType: 'image/png', data: picture }] },
      document: route === 'VS Code' ? document : undefined,
    });
    const editor = createEditor(document);
    (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;

    const result = await new PasteHandler().handlePaste(config, createMockLogger(vi));

    expect(getClipboardManager).toHaveBeenCalledTimes(route === 'VS Code' ? 0 : 1);

    expect(result.success).toBe(true);
    expect(result.destination).toBe('editor');
    expect([...log.inserted, ...editor.typed]).toEqual([result.insertedText]);
    return result.insertedText!;
  }

  /** The one image saved under the workspace folder `folder`. */
  async function savedImage(folder: string, saveDirectory: string = DEFAULTS.SAVE_DIRECTORY): Promise<string> {
    const names = await fs.readdir(path.join(folder, saveDirectory));
    expect(names).toHaveLength(1);
    return path.join(folder, saveDirectory, names[0]!);
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    clearSequenceCache();
    root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'clipshot-references-'));
    config = defaultConfig();
    picture = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#ff0000' } })
      .png()
      .toBuffer();
    vi.mocked(getClipboardManager).mockReturnValue({
      getImageData: vi.fn().mockResolvedValue({ hasImage: true, hasText: false, imageBuffer: picture }),
      cleanup: vi.fn().mockResolvedValue(undefined),
    } as never);
    openWorkspace([root]);
  });

  afterEach(async () => {
    clearSequenceCache();
    await fs.rm(root, { recursive: true, force: true });
  });

  it.each([
    ['README.md', 'markdown'],
    ['docs/guide.md', 'markdown'],
    ['docs/deep/er/notes.md', 'markdown'],
    ['index.html', 'html'],
    ['site/pages/index.html', 'html'],
  ] as const)('shows the saved image in %s', async (file, language) => {
    const documentPath = path.join(root, file);

    const reference = await pasteInto(documentPath, language);

    const image = await imageIn(reference, language);
    const saved = await savedImage(root);
    expect(resolveFrom(documentPath, image['src']!)).toBe(saved);
    expect(image['alt']).toBe(path.basename(saved));
  });

  it('resolves through spaces and characters a link cannot carry, and keeps other ones readable', async () => {
    config.saveDirectory = 'my shots';
    config.fileName.pattern = '画像 (1)#100%_${seq3}';
    const documentPath = path.join(root, 'docs', 'guide.md');

    const reference = await pasteInto(documentPath, 'markdown');

    expect(reference).toContain('画像');
    const image = await imageIn(reference, 'markdown');
    expect(resolveFrom(documentPath, image['src']!)).toBe(await savedImage(root, 'my shots'));
  });

  it.each(['markdown', 'html'] as const)('keeps literal alt text intact in %s', async (language) => {
    config.insert.altSource = 'literal';
    config.insert.altLiteral = 'step [2] \\ "quoted" & <done>';
    const documentPath = path.join(root, language === 'markdown' ? 'notes.md' : 'notes.html');

    const image = await imageIn(await pasteInto(documentPath, language), language);

    expect(image['alt']).toBe(config.insert.altLiteral);
    expect(resolveFrom(documentPath, image['src']!)).toBe(await savedImage(root));
  });

  it('stays in one cell of a table', async () => {
    config.insert.altSource = 'literal';
    config.insert.altLiteral = 'before | after';
    const documentPath = path.join(root, 'notes.md');

    const reference = await pasteInto(documentPath, 'markdown');

    const image = await imageIn(`| One | Two |\n| --- | --- |\n| ${reference} | x |\n`, 'markdown');
    expect(image['alt']).toBe('before | after');
    expect(resolveFrom(documentPath, image['src']!)).toBe(await savedImage(root));
  });

  it('saves into the folder that holds the document, in a multi-root workspace', async () => {
    const first = path.join(root, 'first');
    const second = path.join(root, 'second');
    await fs.mkdir(first);
    await fs.mkdir(second);
    openWorkspace([first, second]);
    const documentPath = path.join(second, 'docs', 'guide.md');

    const image = await imageIn(await pasteInto(documentPath, 'markdown'), 'markdown');

    expect(resolveFrom(documentPath, image['src']!)).toBe(await savedImage(second));
    expect(await fs.readdir(first)).toEqual([]);
  });

  it.skipIf(process.platform !== 'win32')(
    'links a document on another drive to the image with a file URL',
    async () => {
      // Outside every workspace folder, on whichever drive the workspace is not
      const drive = path.parse(root).root.toUpperCase().startsWith('D') ? 'E:\\' : 'D:\\';
      const documentPath = path.join(drive, 'notes', 'guide.md');
      config.fileName.pattern = 'a) (b (${seq3}';

      const image = await imageIn(await pasteInto(documentPath, 'markdown'), 'markdown');

      expect(image['src']).toMatch(/^file:\/\/\//);
      expect(resolveFrom(documentPath, image['src']!)).toBe(await savedImage(root));
    }
  );
});
