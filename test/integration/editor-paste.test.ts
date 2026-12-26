/**
 * Integration tests for a paste into an editor
 *
 * VS Code hands the clipboard over in the middle of its own paste. That side is
 * played by test/helpers/editor-paste.ts; the files and Sharp are real.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import sharp from 'sharp';
import * as vscode from 'vscode';
import { createMockLogger } from '@kkdev92/vscode-ext-kit/testing';
import { ClipboardError } from '../../src/core/errors';
import type { ExtensionConfig, PasteResult, PasteTrace } from '../../src/core/types';
import { clearSequenceCache } from '../../src/image/path-generator';
import { undoPaste } from '../../src/document/undo-paste';
import { PasteHandler, type PasteOptions } from '../../src/keyboard/paste-handler';
import { getClipboardManager } from '../../src/clipboard/clipboard-manager';
import {
  createDocument,
  createEditor,
  createPlace,
  openDocuments,
  type TestDocument,
  type TestEditor,
} from '../helpers/document';
import {
  installEditorPaste,
  OWN_IMAGE_PASTE,
  type ClipboardContent,
  type ClipboardFile,
  type EditorPasteLog,
} from '../helpers/editor-paste';
import { VALID_GIF_BUFFER } from '../helpers/image-fixtures';
import { fileSystemError } from '../helpers/remote-machine';
import { fileUri } from '../helpers/uri';
import { defaultConfig, openWorkspace } from '../helpers/workspace';

vi.mock('../../src/clipboard/clipboard-manager', () => ({
  getClipboardManager: vi.fn(),
}));

const PASTE = 'editor.action.clipboardPasteAction';
const PASTE_AS = 'editor.action.pasteAs';
const PREVIEW = 'markdown.togglePreview';

/** A picture of `width` by 2 pixels, with a note in its metadata. */
async function createImage(format: 'png' | 'jpeg' | 'webp' | 'tiff', width = 4): Promise<Buffer> {
  return sharp({ create: { width, height: 2, channels: 3, background: '#3366cc' } })
    .withExif({ IFD0: { Copyright: 'somebody' } })
    .toFormat(format)
    .toBuffer();
}

function screenshot(data: Buffer): ClipboardContent {
  return { files: [{ mimeType: 'image/png', data }] };
}

describe('A paste into an editor', () => {
  let root: string;
  let elsewhere: string;
  let config: ExtensionConfig;
  let readImageWithTool: ReturnType<typeof vi.fn>;
  let handler: PasteHandler;
  let traces: PasteTrace[];

  async function handle(...args: Parameters<PasteHandler['handlePaste']>): Promise<PasteResult> {
    const result = await handler.handlePaste(...args);
    traces.push(...[result.trace].filter((trace) => trace !== undefined));
    return result;
  }

  interface Pasted {
    readonly result: PasteResult;
    readonly log: EditorPasteLog;
  }

  /** Press the shortcut with the cursor in `file`, or in no editor at all. */
  async function paste(
    content: ClipboardContent,
    {
      file = 'README.md',
      language = 'markdown',
      document = createDocument(fileUri(path.join(root, file)), language),
      ranges,
      interruption,
      lateBy,
      ...options
    }: PasteOptions & {
      file?: string;
      language?: string;
      document?: vscode.TextDocument | null;
      ranges?: readonly vscode.Range[];
      interruption?: () => void;
      lateBy?: number;
    } = {}
  ): Promise<Pasted> {
    const log = await installEditorPaste({
      content,
      document: document ?? undefined,
      ...(ranges !== undefined && { ranges }),
      ...(interruption !== undefined && { interruption }),
      ...(lateBy !== undefined && { lateBy }),
    });
    vi.mocked(vscode.env.clipboard.readText).mockResolvedValue(content.text ?? '');
    const result = await handle(
      config,
      createMockLogger(vi),
      'editor',
      options
    );
    if (lateBy !== undefined) {
      // Whoever did not wait for it sees it now
      await new Promise((resolve) => setTimeout(resolve, lateBy + 50));
    }
    return { result, log };
  }

  /** A file outside the workspace, as the file manager copies it. */
  async function copiedFile(name: string, mimeType: string, data: Buffer): Promise<ClipboardFile> {
    const file = path.join(elsewhere, name);
    await fs.writeFile(file, data);
    return { mimeType, data, uri: fileUri(file) };
  }

  /** The names in the folder that images are saved in. */
  async function savedNames(folder = root): Promise<string[]> {
    return fs.readdir(path.join(folder, config.saveDirectory)).catch(() => []);
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    clearSequenceCache();
    handler = new PasteHandler();
    traces = [];
    const base = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'clipshot-editor-'));
    root = path.join(base, 'workspace');
    elsewhere = path.join(base, 'elsewhere');
    await fs.mkdir(root);
    await fs.mkdir(elsewhere);
    config = defaultConfig();
    config.fileName.pattern = 'shot_${seq3}';
    openWorkspace([root]);

    readImageWithTool = vi.fn().mockResolvedValue({ hasImage: false, hasText: false, imageBuffer: null });
    vi.mocked(getClipboardManager).mockReturnValue({
      getImageData: readImageWithTool,
      cleanup: vi.fn().mockResolvedValue(undefined),
    } as never);
    vi.mocked(vscode.workspace.fs.readFile).mockImplementation((uri) => fs.readFile(uri.fsPath));
    Object.assign(vscode.workspace.fs, {
      stat: (uri: vscode.Uri) =>
        fs.stat(uri.fsPath).catch(() => Promise.reject(fileSystemError('FileNotFound'))),
    });
    vi.mocked(vscode.env.clipboard.writeText).mockResolvedValue(undefined);
    (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = undefined;
    (vscode.window as unknown as { visibleTextEditors: unknown[] }).visibleTextEditors = [];
  });

  afterEach(async () => {
    // Once nobody can take a paste back any more, nobody listens. A provider
    // that stays would be asked on every paste of text
    traces.forEach(({ places }) => places.dispose());
    for (const registrar of [
      vscode.languages.registerDocumentPasteEditProvider,
      vscode.workspace.onDidChangeTextDocument,
    ]) {
      for (const { value } of vi.mocked(registrar as () => unknown).mock.results) {
        expect((value as { dispose: unknown }).dispose).toHaveBeenCalledTimes(1);
      }
    }
    clearSequenceCache();
    await fs.rm(path.dirname(root), { recursive: true, force: true });
  });

  describe('of a screenshot', () => {
    it('saves it and inserts the reference, without starting a clipboard tool', async () => {
      const image = await createImage('png');

      const { result, log } = await paste(screenshot(image), { file: 'docs/guide.md' });

      expect(log).toEqual({
        inserted: ['![shot_001.png](../.clipshot/shot_001.png)'],
        commands: [PASTE_AS],
      });
      expect(result).toMatchObject({
        success: true,
        destination: 'editor',
        insertedText: log.inserted[0],
        linked: [],
        saved: [{ relativePath: './.clipshot/shot_001.png', dimensions: { width: 4, height: 2 } }],
      });
      expect(await savedNames()).toEqual(['shot_001.png']);
      expect(getClipboardManager).not.toHaveBeenCalled();
      expect(vscode.env.clipboard.writeText).not.toHaveBeenCalled();
    });

    it('takes the image when there is text with it, such as cells of a spreadsheet', async () => {
      const image = await createImage('png');

      const { log } = await paste({ ...screenshot(image), text: 'a\tb' });

      expect(log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
    });

    it('saves into the workspace folder that holds the document', async () => {
      const second = path.join(elsewhere, 'second');
      await fs.mkdir(second);
      openWorkspace([root, second]);

      const { log } = await paste(screenshot(await createImage('png')), {
        document: createDocument(fileUri(path.join(second, 'README.md')), 'markdown'),
      });

      expect(log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
      expect(await savedNames(second)).toEqual(['shot_001.png']);
      expect(await savedNames()).toEqual([]);
    });

    it('links from the notebook, for a cell of one', async () => {
      const notebook = fileUri(path.join(root, 'notebooks', 'plot.ipynb'));
      const cell = createDocument(
        { ...notebook, scheme: 'vscode-notebook-cell' } as vscode.Uri,
        'markdown'
      );
      (vscode.workspace as unknown as { notebookDocuments: unknown[] }).notebookDocuments = [
        { uri: notebook, getCells: () => [{ document: cell }] },
      ];

      const { log } = await paste(screenshot(await createImage('png')), { document: cell });

      expect(log.inserted).toEqual(['![shot_001.png](../.clipshot/shot_001.png)']);
    });

    it('reports an image over the limit once, and inserts nothing', async () => {
      config.limits.maxFileSizeMB = 0.00001;

      const { result, log } = await paste(screenshot(await createImage('png')));

      expect(result.success).toBe(false);
      expect(result.error).toContain('large');
      expect(log).toEqual({ inserted: [], commands: [PASTE_AS] });
      expect(await savedNames()).toEqual([]);
      expect(getClipboardManager).not.toHaveBeenCalled();
    });
  });

  // Another program can have the clipboard open. VS Code does not wait for that
  // as long as a clipboard tool does, and hands over an image without its data.
  describe('of a screenshot that VS Code could not read', () => {
    const unread = screenshot(Buffer.alloc(0));

    it('reads it with a clipboard tool', async () => {
      const image = await createImage('png');
      readImageWithTool.mockResolvedValue({ hasImage: true, hasText: false, imageBuffer: image });

      const { result, log } = await paste(unread);

      expect(log).toEqual({
        inserted: ['![shot_001.png](./.clipshot/shot_001.png)'],
        commands: [PASTE_AS],
      });
      expect(result).toMatchObject({ success: true, destination: 'editor' });
      expect(await savedNames()).toEqual(['shot_001.png']);
    });

    it('says why the clipboard tool cannot read it either', async () => {
      readImageWithTool.mockRejectedValue(new ClipboardError('no access', 'The clipboard is in use'));

      const { result, log } = await paste(unread);

      expect(result).toEqual({ success: false, error: 'The clipboard is in use' });
      expect(log).toEqual({ inserted: [], commands: [PASTE_AS] });
    });

    it('fails when the clipboard tool finds no image', async () => {
      const { result, log } = await paste(unread);

      expect(result).toEqual({ success: false, error: 'Failed to process image' });
      expect(log).toEqual({ inserted: [], commands: [PASTE_AS] });
    });

    it('does not look for another image in place of an empty file', async () => {
      const file = await copiedFile('empty.png', 'image/png', Buffer.alloc(0));

      const { result } = await paste({ uriList: [file.uri!.toString()], files: [file] });

      expect(result).toEqual({ success: false, error: 'Failed to process image' });
      expect(getClipboardManager).not.toHaveBeenCalled();
    });
  });

  describe('with something in the document already', () => {
    const at = (
      marked: string,
      language = 'markdown'
    ): { document: vscode.TextDocument; ranges: readonly vscode.Range[] } => {
      const { document, range } = createPlace(
        fileUri(path.join(root, 'a.txt')),
        language,
        marked
      );
      return { document, ranges: [range] };
    };

    it('takes the selected words for the alternative text', async () => {
      const { log } = await paste(screenshot(await createImage('png')), at('See |the overview|.'));

      expect(log.inserted).toEqual(['![the overview](./.clipshot/shot_001.png)']);
    });

    it('puts only the path into a link that waits for it', async () => {
      const { log } = await paste(screenshot(await createImage('png')), at('![Overview](|)'));

      expect(log.inserted).toEqual(['./.clipshot/shot_001.png']);
    });

    it('does not guess with several cursors', async () => {
      const { document, ranges } = at('![Overview](|)');

      const { log } = await paste(screenshot(await createImage('png')), {
        document,
        ranges: [...ranges, ...ranges],
      });

      expect(log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
    });

    it('inserts once what starts with an empty line', async () => {
      const { result, log } = await paste(
        screenshot(await createImage('png')),
        at('Text|', 'restructuredtext')
      );

      expect(log.inserted).toEqual([
        '\n\n.. image:: ./.clipshot/shot_001.png\n   :alt: shot_001.png',
      ]);
      expect(result.destination).toBe('editor');
    });
  });

  describe('with settings for the text', () => {
    /** Press the shortcut where a clipboard tool has to read the image. */
    async function pasteWithTool(editor: vscode.TextEditor): Promise<PasteResult> {
      const image = await createImage('png');
      readImageWithTool.mockResolvedValue({ hasImage: true, hasText: false, imageBuffer: image });
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;
      vi.mocked(vscode.workspace.getConfiguration).mockReturnValueOnce({
        get: (key: string) => (key === 'pasteAs.enabled' ? false : undefined),
      } as never);
      return (await paste({})).result;
    }

    it('inserts once what the document has other line ends for', async () => {
      config.insert.template = '<figure>\r\n${url}\r\n</figure>';
      const document = createDocument(fileUri(path.join(root, 'README.md')), 'markdown');
      const editor = createEditor(document);
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;

      const { result, log } = await paste(screenshot(await createImage('png')), { document });

      expect(log.inserted).toEqual(['<figure>\n./.clipshot/shot_001.png\n</figure>']);
      expect(editor.typed).toEqual([]);
      expect(result.destination).toBe('editor');
    });

    it('hands over a snippet when the alternative text is to be selected', async () => {
      config.insert.selectAlt = true;

      const { result, log } = await paste(screenshot(await createImage('png')));

      expect(log.snippet).toBe('![${1:shot_001.png}](./.clipshot/shot_001.png)');
      expect(log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
      expect(result).toMatchObject({ destination: 'editor', insertedText: log.inserted[0] });
    });

    it('selects it as well when the tool has read the image', async () => {
      config.insert.selectAlt = true;
      const editor = createEditor(createDocument(fileUri(path.join(root, 'a.md')), 'markdown'));

      const result = await pasteWithTool(editor);

      expect(editor.snippets).toEqual(['![${1:shot_001.png}](./.clipshot/shot_001.png)']);
      expect(editor.typed).toEqual([]);
      expect(result.destination).toBe('editor');
    });

    it('indents the lines of a text like the line it goes into', async () => {
      config.insert.template = '<figure>\n  <img src="${url}">\n\n</figure>';
      const { document, range } = createPlace(
        fileUri(path.join(root, 'a.vue')),
        'vue',
        '<div>\n    |\n</div>'
      );
      const editor = createEditor(document, [range]);

      await pasteWithTool(editor);

      expect(editor.typed).toEqual([
        '<figure>\n      <img src="./.clipshot/shot_001.png">\n\n    </figure>',
      ]);
    });

    it('measures an image when a template asks for its size', async () => {
      config.insert.template = '${fileName} ${width}x${height}';
      const photo = await copiedFile('photo.jpg', 'image/jpeg', await createImage('jpeg', 6));
      const inside = path.join(root, 'inside.webp');
      await fs.writeFile(inside, await createImage('webp', 8));

      const { log } = await paste({
        uriList: [photo.uri!.toString(), fileUri(inside).toString()],
        files: [photo],
      });

      expect(log.inserted).toEqual(['shot_001.jpeg 6x2\ninside.webp 8x2']);
    });

    it('goes on without the size of an image that cannot be read', async () => {
      config.insert.template = '${fileName} ${width}x${height}';
      const damaged = path.join(root, 'damaged.png');
      await fs.writeFile(damaged, 'no image');

      const { log } = await paste({ uriList: [fileUri(damaged).toString()] });

      expect(log.inserted).toEqual(['damaged.png x']);
    });
  });

  describe('with a save directory of its own', () => {
    /** Every file in the workspace, by its path from there. */
    const allFiles = async (): Promise<string[]> =>
      (await fs.readdir(root, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
        .map((file) => file.split(path.sep).join('/'))
        .sort();

    it('saves next to the document', async () => {
      config.saveDirectory = '${documentRelativeDirName}/images';
      config.fileName.pattern = 'shot';

      const nested = await paste(screenshot(await createImage('png')), { file: 'docs/a/guide.md' });
      const top = await paste(screenshot(await createImage('png')), { file: 'README.md' });

      expect(nested.log.inserted).toEqual(['![shot.png](./images/shot.png)']);
      expect(top.log.inserted).toEqual(['![shot.png](./images/shot.png)']);
      expect(await allFiles()).toEqual(['docs/a/images/shot.png', 'images/shot.png']);
    });

    it('names the folder and the file after the document', async () => {
      config.saveDirectory = 'assets/${documentBaseName}';
      config.fileName.pattern = '${documentBaseName}';
      const image = await createImage('png');

      await paste(screenshot(image), { file: 'docs/guide.ja.md' });
      const { log } = await paste(screenshot(image), { file: 'docs/guide.ja.md' });

      expect(log.inserted).toEqual(['![guide.ja_1.png](../assets/guide.ja/guide.ja_1.png)']);
      expect(await allFiles()).toEqual([
        'assets/guide.ja/guide.ja.png',
        'assets/guide.ja/guide.ja_1.png',
      ]);
    });

    it('has a name for an image in a document that has none', async () => {
      config.saveDirectory = 'assets/${documentBaseName}';
      config.fileName.pattern = '${documentBaseName}';

      await paste(screenshot(await createImage('png')), {
        document: createDocument(fileUri('Untitled-1'), 'markdown', true),
      });

      expect(await allFiles()).toEqual(['assets/image.png']);
    });

    it('takes the folder and the file name from the same moment', async () => {
      config.saveDirectory = '${yyyy}/${MM}-${dd}';
      config.fileName.pattern = '${yyyy}${MM}${dd}_${HH}${mm}${ss}';

      await paste(screenshot(await createImage('png')));

      const [file] = await allFiles();
      const [, year, month, day, name] = /^(\d{4})\/(\d\d)-(\d\d)\/(\d{8})_\d{6}\.png$/.exec(file ?? '') ?? [];
      expect(name).toBe(`${year ?? ''}${month ?? ''}${day ?? ''}`);
      expect(name).toHaveLength(8);
    });

    it('saves nothing when the setting has a variable that is not known', async () => {
      config.saveDirectory = '${documentDirName}/images';

      const { result, log } = await paste(screenshot(await createImage('png')));

      expect(result).toMatchObject({ success: false });
      expect(result.error).toContain('${documentDirName}');
      expect(log.inserted).toEqual([]);
      expect(await allFiles()).toEqual([]);
    });

    it('uses the settings for the document that VS Code pastes into', async () => {
      const configFor = vi.fn(() => ({ ...config, saveDirectory: 'figures' }));
      const document = createDocument(fileUri(path.join(root, 'paper.tex')), 'latex');

      const { log } = await paste(screenshot(await createImage('png')), { document, configFor });

      expect(configFor).toHaveBeenCalledWith(document);
      expect(log.inserted).toEqual(['\\includegraphics{./figures/shot_001.png}']);
      expect(await allFiles()).toEqual(['figures/shot_001.png']);
    });
  });

  describe('in a window without a folder', () => {
    beforeEach(() => {
      (vscode.workspace as { workspaceFolders?: unknown }).workspaceFolders = undefined;
      vi.mocked(vscode.workspace.getWorkspaceFolder).mockReturnValue(undefined);
    });

    it('saves next to the document', async () => {
      const { log } = await paste(screenshot(await createImage('png')), { file: 'README.md' });

      expect(log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
      expect(await savedNames()).toEqual(['shot_001.png']);
    });

    it('links to an image that is next to the document already', async () => {
      const file = path.join(root, 'pictures', 'photo.png');
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(file, await createImage('png'));

      const { log } = await paste({ uriList: [fileUri(file).toString()] }, { file: 'README.md' });

      expect(log.inserted).toEqual(['![photo.png](./pictures/photo.png)']);
      expect(await savedNames()).toEqual([]);
    });

    it('asks to save a document that has no folder yet', async () => {
      const { result, log } = await paste(screenshot(await createImage('png')), {
        document: createDocument(fileUri('Untitled-1'), 'markdown', true),
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Save this document first');
      expect(log).toEqual({ inserted: [], commands: [PASTE_AS] });
    });
  });

  describe('without an image', () => {
    it('is the ordinary paste, and nothing else', async () => {
      const { result, log } = await paste({ text: 'a line of text' });

      expect(result).toEqual({ success: true });
      expect(log).toEqual({ inserted: ['a line of text'], commands: [PASTE_AS, PASTE] });
      expect(getClipboardManager).not.toHaveBeenCalled();
    });

    it('opens the preview where the shortcut stands for it', async () => {
      const { result, log } = await paste({ text: 'text' }, { whenNoImage: 'preview' });

      expect(result).toEqual({ success: true });
      expect(log.commands).toEqual([PASTE_AS, PREVIEW]);
    });

    it('pastes when there is no preview to open', async () => {
      const log = await installEditorPaste({
        content: { text: 'text' },
        document: createDocument(fileUri(path.join(root, 'README.md')), 'markdown'),
      });
      const execute = vi.mocked(vscode.commands.executeCommand).getMockImplementation()!;
      vi.mocked(vscode.commands.executeCommand).mockImplementation((async (
        command: string,
        ...args: unknown[]
      ) => {
        await execute(command, ...args);
        if (command === PREVIEW) {
          throw new Error(`command '${PREVIEW}' not found`);
        }
      }) as never);

      const result = await handle(config, createMockLogger(vi), 'editor', {
        whenNoImage: 'preview',
      });

      expect(result).toEqual({ success: true });
      expect(log.commands).toEqual([PASTE_AS, PREVIEW, PASTE]);
    });

    it('does not ask for an image when ClipShot is turned off', async () => {
      config.enabled = false;

      const { log } = await paste(screenshot(await createImage('png')));

      expect(log).toEqual({ inserted: [OWN_IMAGE_PASTE], commands: [PASTE] });
      expect(await savedNames()).toEqual([]);
    });
  });

  it('is an ordinary paste where ClipShot is turned off for the document', async () => {
    const { log } = await paste(screenshot(await createImage('png')), {
      configFor: () => ({ ...config, enabled: false }),
    });

    expect(log).toEqual({ inserted: [OWN_IMAGE_PASTE], commands: [PASTE_AS, PASTE] });
    expect(await savedNames()).toEqual([]);
  });

  // VS Code ends a paste as soon as the text or the cursor moves
  // The text and the image are what an undo takes back, wherever they went
  describe('that can be taken back', () => {
    const at = (marked: string): { document: TestDocument; ranges: readonly vscode.Range[] } => {
      const { document, range } = createPlace(
        fileUri(path.join(root, 'a.md')),
        'markdown',
        marked
      );
      openDocuments(document);
      return { document, ranges: [range] };
    };

    beforeEach(() => {
      Object.assign(vscode.workspace.fs, {
        stat: (uri: vscode.Uri) => fs.stat(uri.fsPath),
        delete: (uri: vscode.Uri) => fs.rm(uri.fsPath),
      });
    });

    it('says what was in the place of the text', async () => {
      const place = at('See |the overview|.');

      const { result } = await paste(screenshot(await createImage('png')), place);

      expect(result.trace).toMatchObject({
        document: place.document.uri,
        text: '![the overview](./.clipshot/shot_001.png)',
        replaced: ['the overview'],
      });

      expect(place.document.getText()).toBe('See ![the overview](./.clipshot/shot_001.png).');
      expect(await undoPaste(result.trace!, vi.fn())).toBeUndefined();
      expect(place.document.getText()).toBe('See the overview.');
      expect(await savedNames()).toEqual([]);
    });

    it('goes from the top of the document down, whichever cursor was first', async () => {
      const { document } = at('one two|');
      const ranges = [new vscode.Range(0, 4, 0, 7), new vscode.Range(0, 0, 0, 3)];

      const { result } = await paste(screenshot(await createImage('png')), { document, ranges });

      expect(result.trace?.replaced).toEqual(['one', 'two']);
      expect(await undoPaste(result.trace!, vi.fn())).toBeUndefined();
      expect(document.getText()).toBe('one two');
    });

    it('goes by the cursor of later when VS Code gives the paste up', async () => {
      const { document, ranges } = at('|one| two');
      const editor = createEditor(document, [new vscode.Range(0, 4, 0, 7)]);

      const { result } = await paste(screenshot(await createImage('png')), {
        document,
        ranges,
        interruption: () => {
          (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;
        },
      });

      expect(result).toMatchObject({ destination: 'editor', trace: { replaced: ['two'] } });
      expect(await undoPaste(result.trace!, vi.fn())).toBeUndefined();
      expect(document.getText()).toBe('one two');
    });

    it('has nothing to take back where nothing was saved, or no document has the text', async () => {
      const inside = path.join(root, 'inside.png');
      await fs.writeFile(inside, await createImage('png'));
      const linked = await paste({ uriList: [fileUri(inside).toString()] }, at('|'));
      expect(linked.result).toMatchObject({ success: true, destination: 'editor' });
      expect(linked.result.trace).toBeUndefined();

      const copied = await paste(screenshot(await createImage('png')), {
        interruption: () => undefined,
      });
      expect(copied.result).toMatchObject({ success: true, destination: 'clipboard' });
      expect(copied.result.trace).toBeUndefined();
    });
  });

  describe('that VS Code gives up', () => {
    it('puts the reference where the cursor is by then', async () => {
      const document = createDocument(fileUri(path.join(root, 'README.md')), 'markdown');
      const editor = createEditor(document);
      const other = createEditor(createDocument(fileUri(path.join(root, 'other.md')), 'markdown'));
      (vscode.window as unknown as { visibleTextEditors: unknown[] }).visibleTextEditors = [other, editor];

      const { result } = await paste(screenshot(await createImage('png')), {
        document,
        interruption: () => {
          (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = other;
        },
      });

      expect(editor.typed).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
      expect(other.typed).toEqual([]);
      expect(result.destination).toBe('editor');
      expect(await savedNames()).toEqual(['shot_001.png']);
    });

    it.each([
      ['moved out of a link', '![Overview](|)', [0, 13, 0, 13], '![shot_001.png]('],
      ['moved into a link', '|![Overview]()', [0, 12, 0, 12], './.clipshot/shot_001.png'],
      ['selected something else', '|one| two', [0, 4, 0, 7], '![two]('],
    ] as const)('writes the reference for where the cursor is: %s', async (_case, marked, now, text) => {
      const { document, range } = createPlace(
        fileUri(path.join(root, 'README.md')),
        'markdown',
        marked
      );
      const editor = createEditor(document, [new vscode.Range(now[0], now[1], now[2], now[3])]);

      const { result } = await paste(screenshot(await createImage('png')), {
        document,
        ranges: [range],
        interruption: () => {
          (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;
        },
      });

      expect(editor.typed).toEqual([expect.stringContaining(text)]);
      expect(editor.typed[0]!.startsWith(text)).toBe(true);
      expect(result.insertedText).toBe(editor.typed[0]);
    });

    it('leaves the reference on the clipboard when the document is no longer shown', async () => {
      const { result } = await paste(screenshot(await createImage('png')), {
        interruption: () => undefined,
      });

      expect(result).toMatchObject({ success: true, destination: 'clipboard' });
      expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith(
        '![shot_001.png](./.clipshot/shot_001.png)'
      );
    });
  });

  // The command is over when the main process has answered, and the paste can
  // reach the window after that. To VS Code it is an ordinary one then.
  describe('that comes when the command is over', () => {
    it('inserts the reference once, and VS Code no copy of its own', async () => {
      const { result, log } = await paste(screenshot(await createImage('png')), { lateBy: 20 });

      expect(log).toEqual({
        inserted: ['![shot_001.png](./.clipshot/shot_001.png)'],
        commands: [PASTE_AS],
      });
      expect(result).toMatchObject({ success: true, destination: 'editor' });
      expect(await savedNames()).toEqual(['shot_001.png']);
      expect(getClipboardManager).not.toHaveBeenCalled();
    });

    it('pastes a text once', async () => {
      const { result, log } = await paste({ text: 'a line of text' }, { lateBy: 20 });

      expect(result).toEqual({ success: true });
      expect(log).toEqual({ inserted: ['a line of text'], commands: [PASTE_AS, PASTE] });
    });

    it('pastes no text where the shortcut stands for the preview', async () => {
      const { log } = await paste({ text: 'text' }, { lateBy: 20, whenNoImage: 'preview' });

      expect(log).toEqual({ inserted: [], commands: [PASTE_AS, PREVIEW] });
    });

    it('reports an image it cannot save, and leaves it at that', async () => {
      config.limits.maxFileSizeMB = 0.00001;

      const { result, log } = await paste(screenshot(await createImage('png')), { lateBy: 20 });

      expect(result.error).toContain('large');
      expect(log).toEqual({ inserted: [], commands: [PASTE_AS] });
    });

    it('puts the reference where it can when the user types in between', async () => {
      const { result, log } = await paste(screenshot(await createImage('png')), {
        lateBy: 20,
        interruption: () => undefined,
      });

      expect(log).toEqual({ inserted: [], commands: [PASTE_AS] });
      expect(result).toMatchObject({ success: true, destination: 'clipboard' });
      expect(await savedNames()).toEqual(['shot_001.png']);
    });
  });

  // How late that is depends on how busy the machine is, and there is no time
  // after which it cannot come any more
  describe('that comes long after the command', () => {
    const REFERENCE = '![shot_001.png](./.clipshot/shot_001.png)';
    let document: vscode.TextDocument;
    let editor: TestEditor;
    let image: Buffer;

    /** A paste that comes when `arrive` is called, and a clipboard tool that has the image too. */
    async function press(content: ClipboardContent): Promise<{
      log: EditorPasteLog;
      logger: ReturnType<typeof createMockLogger>;
      arrive: () => Promise<void>;
      handle: () => Promise<PasteResult>;
    }> {
      let start: () => void = () => undefined;
      const lateBy = new Promise<void>((resolve) => (start = resolve));
      const log = await installEditorPaste({ content, document, lateBy });
      vi.mocked(vscode.env.clipboard.readText).mockResolvedValue(content.text ?? '');
      const logger = createMockLogger(vi);
      return {
        log,
        logger,
        arrive: async () => {
          start();
          await new Promise((resolve) => setTimeout(resolve, 20));
        },
        handle: () => handle(config, logger, 'editor'),
      };
    }

    beforeEach(async () => {
      document = createDocument(fileUri(path.join(root, 'README.md')), 'markdown');
      editor = createEditor(document);
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;
      image = await createImage('png');
      readImageWithTool.mockResolvedValue({ hasImage: true, hasText: false, imageBuffer: image });
    });

    it('waits for it when there is a text to paste, and pastes that once', async () => {
      const { result, log } = await paste({ text: 'a line of text' }, { document, lateBy: 400 });

      expect(result).toEqual({ success: true });
      expect(log).toEqual({ inserted: ['a line of text'], commands: [PASTE_AS, PASTE] });
    });

    it('opens the preview only, where the shortcut stands for it', async () => {
      const { log } = await paste(
        { text: 'text' },
        { document, lateBy: 400, whenNoImage: 'preview' }
      );

      expect(log).toEqual({ inserted: [], commands: [PASTE_AS, PREVIEW] });
    });

    it('answers it with the image while the clipboard tool is still reading', async () => {
      const { log, arrive, handle } = await press(screenshot(image));
      readImageWithTool.mockImplementation(async () => {
        await arrive();
        return { hasImage: true, hasText: false, imageBuffer: image };
      });

      const result = await handle();

      expect(log.inserted).toEqual([REFERENCE]);
      expect(editor.typed).toEqual([]);
      expect(result).toMatchObject({ success: true, destination: 'editor' });
      expect(await savedNames()).toEqual(['shot_001.png']);
    });

    it('answers it with the image of the tool when that is being saved', async () => {
      const { log, logger, arrive, handle } = await press(screenshot(image));
      vi.mocked(logger.debug).mockImplementation((message: string) => {
        if (message === 'Starting image processing') {
          void arrive();
        }
      });

      const result = await handle();

      expect([...log.inserted, ...editor.typed]).toEqual([REFERENCE]);
      expect(result).toMatchObject({ success: true, destination: 'editor' });
      expect(await savedNames()).toEqual(['shot_001.png']);
    });

    it('does not report a tool that fails when the paste has brought the image', async () => {
      const { log, arrive, handle } = await press(screenshot(image));
      readImageWithTool.mockImplementation(async () => {
        await arrive();
        throw new Error('the tool has crashed');
      });

      const result = await handle();

      expect(log.inserted).toEqual([REFERENCE]);
      expect(result).toMatchObject({ success: true, destination: 'editor' });
    });

    it('takes the image of the tool when the paste comes without one', async () => {
      const { log, arrive, handle } = await press({});
      readImageWithTool.mockImplementation(async () => {
        await arrive();
        return { hasImage: true, hasText: false, imageBuffer: image };
      });

      const result = await handle();

      expect(log.inserted).toEqual([]);
      expect(editor.typed).toEqual([REFERENCE]);
      expect(result).toMatchObject({ success: true, destination: 'editor' });
    });

    // VS Code names an image it could not read, and its data is empty
    describe('and without the data of the image', () => {
      const unread = screenshot(Buffer.alloc(0));

      it('has the image that the clipboard tool is reading', async () => {
        const { log, arrive, handle } = await press(unread);
        readImageWithTool.mockImplementation(async () => {
          await arrive();
          return { hasImage: true, hasText: false, imageBuffer: image };
        });

        const result = await handle();

        expect([...log.inserted, ...editor.typed]).toEqual([REFERENCE]);
        expect(result).toMatchObject({ success: true, destination: 'editor' });
        expect(await savedNames()).toEqual(['shot_001.png']);
        expect(readImageWithTool).toHaveBeenCalledTimes(1);
      });

      it('says why the clipboard tool cannot read it either', async () => {
        const { log, arrive, handle } = await press(unread);
        readImageWithTool.mockImplementation(async () => {
          await arrive();
          throw new ClipboardError('no access', 'The clipboard is in use');
        });

        const result = await handle();

        expect(result).toEqual({ success: false, error: 'The clipboard is in use' });
        expect([...log.inserted, ...editor.typed]).toEqual([]);
        expect(readImageWithTool).toHaveBeenCalledTimes(1);
      });
    });

    describe('and after the reference is in the document', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      });

      afterEach(() => {
        // Nobody listens for it for ever
        vi.advanceTimersByTime(5000);
        vi.useRealTimers();
      });

      it('turns it down', async () => {
        const { log, arrive, handle } = await press(screenshot(image));

        const result = await handle();
        await arrive();

        expect(editor.typed).toEqual([REFERENCE]);
        expect(log.inserted).toEqual([]);
        expect(result).toMatchObject({ success: true, destination: 'editor' });
        expect(await savedNames()).toEqual(['shot_001.png']);
      });

      it('leaves a text alone that was copied since', async () => {
        const content: { files?: readonly ClipboardFile[]; text?: string } = screenshot(image);
        const { log, arrive, handle } = await press(content);

        await handle();
        delete content.files;
        content.text = 'copied since';
        await arrive();

        expect(log.inserted).toEqual(['copied since']);
      });

      // It goes into whichever document has the cursor by then
      it.each([
        ['has not been answered', true],
        ['is over', false],
      ])('keeps it out of the next paste when that %s', async (_case, isBefore) => {
        await (await press(screenshot(image))).handle();
        const log = await installEditorPaste({
          content: screenshot(image),
          document: createDocument(fileUri(path.join(root, 'other.md')), 'markdown'),
        });
        const execute = vi.mocked(vscode.commands.executeCommand).getMockImplementation()!;
        const arrive = (): Promise<unknown> => Promise.resolve(execute(PASTE));
        vi.mocked(vscode.commands.executeCommand).mockImplementation((async (
          command: string,
          ...args: unknown[]
        ) => {
          if (isBefore) {
            await arrive();
          }
          return execute(command, ...args);
        }) as never);

        const result = await handle(config, createMockLogger(vi), 'editor');
        if (!isBefore) {
          await arrive();
        }

        expect(log.inserted).toEqual(['![shot_002.png](./.clipshot/shot_002.png)']);
        expect(result).toMatchObject({ success: true, destination: 'editor' });
        expect(await savedNames()).toEqual(['shot_001.png', 'shot_002.png']);

        // The next one is an ordinary paste of the user's own
        await execute(PASTE);
        expect(log.inserted).toEqual([expect.any(String), OWN_IMAGE_PASTE]);
      });
    });
  });

  describe('that VS Code does not take', () => {
    it('is not asked for where the paste options of VS Code are turned off', async () => {
      const image = await createImage('png');
      readImageWithTool.mockResolvedValue({ hasImage: true, hasText: false, imageBuffer: image });
      vi.mocked(vscode.workspace.getConfiguration).mockReturnValueOnce({
        get: (key: string) => (key === 'pasteAs.enabled' ? false : undefined),
      } as never);

      const { result, log } = await paste(screenshot(image));

      expect(vscode.workspace.getConfiguration).toHaveBeenCalledWith('editor', undefined);
      expect(log).toEqual({ inserted: [], commands: [] });
      expect(result).toMatchObject({ success: true, destination: 'clipboard' });
      expect(await savedNames()).toEqual(['shot_001.png']);
    });

    it('does not wait for a paste when its command has failed', async () => {
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = createEditor(
        createDocument(fileUri(path.join(root, 'README.md')), 'markdown')
      );
      vi.mocked(vscode.env.clipboard.readText).mockResolvedValue('text');
      vi.mocked(vscode.commands.executeCommand).mockImplementation(((command: string) =>
        command === PASTE_AS
          ? Promise.reject(new Error('no such command'))
          : Promise.resolve(undefined)) as never);
      // The clock stands still, so a wait would never end
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const result = await handle(config, createMockLogger(vi));

        expect(result).toEqual({ success: true });
        expect(vscode.commands.executeCommand).toHaveBeenLastCalledWith(PASTE);
      } finally {
        vi.useRealTimers();
      }
    });

    it('reads the image with a clipboard tool when no editor has the cursor', async () => {
      const image = await createImage('png');
      readImageWithTool.mockResolvedValue({ hasImage: true, hasText: false, imageBuffer: image });

      const { result } = await paste(screenshot(image), { document: null });

      expect(result).toMatchObject({ success: true, destination: 'clipboard' });
      expect(await savedNames()).toEqual(['shot_001.png']);
    });

    it('does the same when the command of VS Code fails', async () => {
      readImageWithTool.mockResolvedValue({
        hasImage: true,
        hasText: false,
        imageBuffer: await createImage('png'),
      });
      vi.mocked(vscode.commands.executeCommand).mockRejectedValue(new Error('no such command'));

      const result = await handle(config, createMockLogger(vi));

      expect(result).toMatchObject({ success: true, destination: 'clipboard' });
    });

    it('leaves an ordinary paste that falls into the same moment alone', async () => {
      const document = createDocument(fileUri(path.join(root, 'README.md')), 'markdown');
      const content = screenshot(await createImage('png'));
      const log = await installEditorPaste({ content, document });
      const execute = vi.mocked(vscode.commands.executeCommand).getMockImplementation()!;
      vi.mocked(vscode.commands.executeCommand).mockImplementation((async (
        command: string,
        ...args: unknown[]
      ) => {
        const running = execute(command, ...args);
        if (command === PASTE_AS) {
          // The user presses the ordinary shortcut as well
          await execute(PASTE);
        }
        await running;
      }) as never);

      const result = await handle(config, createMockLogger(vi));

      expect(log.inserted).toEqual([OWN_IMAGE_PASTE, '![shot_001.png](./.clipshot/shot_001.png)']);
      expect(result).toMatchObject({ success: true, destination: 'editor' });
      expect(await savedNames()).toEqual(['shot_001.png']);
    });
  });

  describe('of copied files', () => {
    it('saves them in the order they were copied, one reference to a line', async () => {
      const second = await copiedFile('b.png', 'image/png', await createImage('png', 6));
      const first = await copiedFile('a.png', 'image/png', await createImage('png', 5));

      const { result, log } = await paste({
        // The files arrive in any order; the list says which one came first
        files: [second, first],
        uriList: [first.uri!.toString(), second.uri!.toString()],
        text: 'a.png b.png',
      });

      expect(log.inserted).toEqual([
        '![shot_001.png](./.clipshot/shot_001.png)\n![shot_002.png](./.clipshot/shot_002.png)',
      ]);
      expect(result.saved?.map((image) => image.dimensions?.width)).toEqual([5, 6]);
    });

    it.each([
      ['png', 'image/png'],
      ['jpeg', 'image/jpeg'],
      ['webp', 'image/webp'],
    ] as const)('saves a %s file byte for byte, in its own format', async (format, mimeType) => {
      const data = await createImage(format);
      const file = await copiedFile(`photo.${format}`, mimeType, data);

      const { log } = await paste({ files: [file] });

      expect(log.inserted).toEqual([`![shot_001.${format}](./.clipshot/shot_001.${format})`]);
      expect(await fs.readFile(path.join(root, '.clipshot', `shot_001.${format}`))).toEqual(data);
    });

    it('numbers them on when the second changes in between', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 1, 12, 0, 0, 990) });
      try {
        config.fileName.pattern = '${HH}${mm}${ss}_${seq3}';
        const first = await copiedFile('a.gif', 'image/gif', VALID_GIF_BUFFER);
        const second = await copiedFile('b.gif', 'image/gif', VALID_GIF_BUFFER);
        vi.mocked(vscode.workspace.fs.readFile).mockImplementation((uri) => {
          vi.setSystemTime(Date.now() + 500);
          return fs.readFile(uri.fsPath);
        });

        await paste({ uriList: [first.uri!.toString(), second.uri!.toString()] });

        expect(await savedNames()).toEqual(['120000_001.gif', '120000_002.gif']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('converts a file when the settings name a format', async () => {
      config.output.format = 'webp';
      const file = await copiedFile('photo.jpg', 'image/jpeg', await createImage('jpeg'));

      const { log } = await paste({ files: [file] });

      expect(log.inserted).toEqual(['![shot_001.webp](./.clipshot/shot_001.webp)']);
    });

    it('keeps an animation, and the text of a drawing, whatever the settings say', async () => {
      config.output.format = 'webp';
      config.resize = { mode: 'fit', maxWidth: 1, maxHeight: 1, preset: null };
      const drawing = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
      const files = [
        await copiedFile('wave.gif', 'image/gif', VALID_GIF_BUFFER),
        await copiedFile('logo.svg', 'image/svg+xml', drawing),
      ];

      await paste({ files });

      expect(await savedNames()).toEqual(['shot_001.gif', 'shot_002.svg']);
      expect(await fs.readFile(path.join(root, '.clipshot', 'shot_001.gif'))).toEqual(VALID_GIF_BUFFER);
      expect(await fs.readFile(path.join(root, '.clipshot', 'shot_002.svg'))).toEqual(drawing);
    });

    it('links to a file that is in the workspace, and saves no copy', async () => {
      const existing = path.join(root, 'images', 'logo.png');
      await fs.mkdir(path.dirname(existing));
      await fs.writeFile(existing, await createImage('png'));

      // The Explorer view of VS Code copies addresses only
      const { result, log } = await paste(
        { uriList: [fileUri(existing).toString()] },
        { file: 'docs/guide.md' }
      );

      expect(log.inserted).toEqual(['![logo.png](../images/logo.png)']);
      expect(result).toMatchObject({
        success: true,
        saved: [],
        linked: [{ relativePath: './images/logo.png', fileName: 'logo.png' }],
      });
      expect(await savedNames()).toEqual([]);
    });

    it('does not link to a file that has been moved away since', async () => {
      const gone = fileUri(path.join(root, 'gone.png'));

      const { result, log } = await paste({ uriList: [gone.toString()] });
      expect(result.success).toBe(false);
      expect(log.inserted).toEqual([]);

      // Its data can have come along
      const data = await createImage('png');
      const copied = await paste({ files: [{ mimeType: 'image/png', data, uri: gone }] });
      expect(copied.log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
      expect(copied.result).toMatchObject({ success: true, linked: [] });
    });

    it('reads a file from elsewhere when only its address was copied', async () => {
      const { data, uri } = await copiedFile('far.png', 'image/png', await createImage('png'));

      const { log } = await paste({ uriList: [uri!.toString()] });

      expect(log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
      expect(await fs.readFile(path.join(root, '.clipshot', 'shot_001.png'))).toEqual(data);
    });

    it('pastes what can be saved, and says what could not be', async () => {
      const good = await copiedFile('good.png', 'image/png', await createImage('png'));
      const bad = await copiedFile('bad.tiff', 'image/tiff', Buffer.from('II*\0 and nothing else'));

      const { result, log } = await paste({ files: [bad, good] });

      expect(log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
      expect(result.success).toBe(true);
      expect(result.skipped).toEqual({ count: 1, reason: expect.stringMatching(/.+/) as string });
    });

    it('is a paste of text when none of them is an image', async () => {
      const { log } = await paste({
        uriList: [fileUri(path.join(elsewhere, 'notes.txt')).toString()],
        text: 'notes.txt',
      });

      expect(log).toEqual({ inserted: ['notes.txt'], commands: [PASTE_AS, PASTE] });
    });
  });
});
