/**
 * PasteHandler unit tests
 * Tests the paste workflow orchestration with VS Code API mocks
 *
 * VS Code asks nobody for an edit here, so every paste goes through the
 * clipboard tool: the way it is in a terminal, in a panel, and in an editor
 * that takes no paste. What VS Code hands over itself is in
 * test/integration/editor-paste.test.ts.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createMockLogger } from '@kkdev92/vscode-ext-kit/testing';
import type { ExtensionConfig, ProcessedImage, Logger, ClipboardData, PasteResult } from '../../src/core/types';

// The vscode module is mocked globally in test/setup.ts.

// Mock clipboard manager
vi.mock('../../src/clipboard/clipboard-manager', () => ({
  getClipboardManager: vi.fn(),
}));

// Mock image processor
vi.mock('../../src/image/image-processor', () => ({
  ImageProcessor: vi.fn(),
}));

import * as vscode from 'vscode';
import { PasteHandler, getPasteHandler } from '../../src/keyboard/paste-handler';
import { getClipboardManager } from '../../src/clipboard/clipboard-manager';
import { ImageProcessor } from '../../src/image/image-processor';
import { VSCODE_COMMANDS } from '../../src/core/constants';
import { createDocument } from '../helpers/document';
import { fileUri } from '../helpers/uri';
import { defaultConfig } from '../helpers/workspace';

function createMockConfig(overrides: Partial<ExtensionConfig> = {}): ExtensionConfig {
  return {
    ...defaultConfig(),
    fileName: { pattern: 'image_${seq3}', sequenceDigits: 3 },
    ...overrides,
  };
}

/** A terminal for `window.activeTerminal`, recording what was sent to it. */
function createMockTerminal(shell?: string): {
  sendText: ReturnType<typeof vi.fn>;
  state: { isInteractedWith: boolean; shell: string | undefined };
} {
  return { sendText: vi.fn(), state: { isInteractedWith: false, shell } };
}

/** The arrangement every "the image was saved" test needs. */
function arrangeSavedImage(
  clipboard: { getImageData: ReturnType<typeof vi.fn>; cleanup: ReturnType<typeof vi.fn> },
  processor: { processAndSave: ReturnType<typeof vi.fn> },
  processedImage: ProcessedImage
): void {
  (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [
    { uri: fileUri('/workspace') },
  ];
  clipboard.getImageData.mockResolvedValue(createMockClipboardData(true));
  clipboard.cleanup.mockResolvedValue(undefined);
  processor.processAndSave.mockResolvedValue(processedImage);
}

/** A document saved at `fsPath`, as far as the handler reads one. */
function createMockDocument(
  languageId: string,
  fsPath: string = '/workspace/notes.md'
): vscode.TextDocument {
  return createDocument(fileUri(fsPath), languageId);
}

interface EditBuilder {
  insert: (at: unknown, text: string) => void;
  replace: (at: unknown, text: string) => void;
}

/** An editor that records whether anything tried to write into it. */
function createMockEditor(
  languageId: string,
  fsPath?: string,
  selections: vscode.Selection[] = [new vscode.Selection(0, 0, 0, 0)]
): {
  document: vscode.TextDocument;
  selections: vscode.Selection[];
  edit: ReturnType<typeof vi.fn>;
  builder: { [Name in keyof EditBuilder]: ReturnType<typeof vi.fn> };
} {
  const document = createMockDocument(languageId, fsPath);
  const builder = { insert: vi.fn(), replace: vi.fn() };
  return {
    document,
    selections,
    builder,
    edit: vi.fn((build: (builder: EditBuilder) => void) => {
      build(builder);
      (document as { version: number }).version += 1;
      return Promise.resolve(true);
    }),
  };
}

// Create mock processed image
function createMockProcessedImage(): ProcessedImage {
  return {
    uri: fileUri('/workspace/.clipshot/image_001.png'),
    absolutePath: '/workspace/.clipshot/image_001.png',
    relativePath: './.clipshot/image_001.png',
    fileName: 'image_001.png',
    format: 'png',
    fileSize: 1024,
    fingerprint: '',
    dimensions: { width: 100, height: 100 },
  };
}

// Create mock clipboard data
function createMockClipboardData(hasImage: boolean = true): ClipboardData {
  return {
    hasImage,
    hasText: false,
    imageBuffer: hasImage ? Buffer.from([0x89, 0x50, 0x4e, 0x47]) : null,
  };
}

describe('PasteHandler', () => {
  let handler: PasteHandler;
  let mockLogger: Logger;
  let mockClipboardManager: {
    getImageData: ReturnType<typeof vi.fn>;
    cleanup: ReturnType<typeof vi.fn>;
    hasImage: ReturnType<typeof vi.fn>;
  };
  let mockImageProcessor: {
    processAndSave: ReturnType<typeof vi.fn>;
    prepare: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.clearAllMocks();

    handler = new PasteHandler();
    mockLogger = createMockLogger(vi);

    // Setup clipboard manager mock
    mockClipboardManager = {
      getImageData: vi.fn(),
      cleanup: vi.fn(),
      hasImage: vi.fn(),
    };
    vi.mocked(getClipboardManager).mockReturnValue(mockClipboardManager as never);

    // Setup image processor mock
    mockImageProcessor = {
      processAndSave: vi.fn(),
      prepare: vi.fn(),
    };
    vi.mocked(ImageProcessor).mockImplementation(function () { return mockImageProcessor; } as never);

    // Reset vscode mocks
    (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = undefined;
    // Not part of the kit's vscode mock, so it is set here rather than cleared.
    (vscode.window as { activeTerminal?: unknown }).activeTerminal = undefined;
    (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = undefined;
    vi.mocked(vscode.commands.executeCommand).mockResolvedValue(undefined);
    vi.mocked(vscode.env.clipboard.readText).mockResolvedValue('');
    vi.mocked(vscode.env.clipboard.writeText).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('handlePaste', () => {
    it('should return error when extension is disabled', async () => {
      const config = createMockConfig({ enabled: false });
      vi.mocked(vscode.commands.executeCommand).mockResolvedValue(undefined);

      const result = await handler.handlePaste(config, mockLogger);

      expect(result.success).toBe(true); // Fallback to standard paste
      expect(mockLogger.debug).toHaveBeenCalledWith('Extension is disabled');
    });

    it('should prevent concurrent processing', async () => {
      const config = createMockConfig();

      // Setup workspace
      (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [
        { uri: { fsPath: '/workspace' } },
      ];

      // Setup slow clipboard operation
      mockClipboardManager.getImageData.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve(createMockClipboardData()), 100))
      );
      mockClipboardManager.cleanup.mockResolvedValue(undefined);

      // Start first paste (don't await)
      const firstPaste = handler.handlePaste(config, mockLogger);

      // Try second paste while first is in progress
      const secondResult = await handler.handlePaste(config, mockLogger);

      expect(secondResult.success).toBe(false);
      expect(secondResult.error).toBe('Paste already in progress');

      // Cleanup first paste
      await firstPaste;
    });

    it.each([
      ['no workspace is open', undefined],
      ['the workspace has no folder', []],
    ])('should ask for a folder when there is an image and %s', async (_case, workspaceFolders) => {
      (vscode.workspace as { workspaceFolders?: unknown }).workspaceFolders = workspaceFolders;
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(true));

      const result = await handler.handlePaste(createMockConfig(), mockLogger);

      expect(result.success).toBe(false);
      expect(result.error).toContain('folder');
      expect(mockClipboardManager.cleanup).toHaveBeenCalledTimes(1);
    });

    it('should paste as usual without a folder when there is no image', async () => {
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(false));

      const result = await handler.handlePaste(createMockConfig(), mockLogger);

      expect(result).toEqual({ success: true });
      expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
        'editor.action.clipboardPasteAction'
      );
    });

    it('should fallback to standard paste when no image in clipboard', async () => {
      const config = createMockConfig();
      (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [
        { uri: { fsPath: '/workspace' } },
      ];
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(false));
      mockClipboardManager.cleanup.mockResolvedValue(undefined);
      vi.mocked(vscode.commands.executeCommand).mockResolvedValue(undefined);

      const result = await handler.handlePaste(config, mockLogger);

      expect(result.success).toBe(true);
      expect(mockLogger.debug).toHaveBeenCalledWith(
        'No image in clipboard, falling back to standard paste'
      );
      expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
        'editor.action.clipboardPasteAction'
      );
    });

    it('should process and save image successfully', async () => {
      const config = createMockConfig();
      const processedImage = createMockProcessedImage();

      (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [
        { uri: { fsPath: '/workspace' } },
      ];
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(true));
      mockClipboardManager.cleanup.mockResolvedValue(undefined);
      mockImageProcessor.processAndSave.mockResolvedValue(processedImage);

      // No active editor
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = undefined;
      vi.mocked(vscode.commands.executeCommand).mockResolvedValue(undefined);

      const result = await handler.handlePaste(config, mockLogger);

      expect(result.success).toBe(true);
      expect(result.saved).toEqual([processedImage]);
      expect(mockImageProcessor.processAndSave).toHaveBeenCalled();
      expect(mockLogger.info).toHaveBeenCalledWith('Image saved', expect.any(Object));
    });

    it('should report a failure to set up the clipboard as a failed paste, and paste the next time', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      vi.mocked(getClipboardManager).mockImplementationOnce(() => {
        throw new Error('clipboard tool could not start');
      });

      const failed = await handler.handlePaste(createMockConfig(), mockLogger);

      expect(failed.success).toBe(false);
      expect(failed.error).toContain('clipboard tool could not start');
      expect(handler.isCurrentlyProcessing()).toBe(false);
      expect((await handler.handlePaste(createMockConfig(), mockLogger)).success).toBe(true);
    });

    it('should keep a saved image a success when cleaning up the clipboard fails', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      mockClipboardManager.cleanup.mockRejectedValue(new Error('temp file is locked'));

      const result = await handler.handlePaste(createMockConfig(), mockLogger);

      expect(result.success).toBe(true);
      expect(mockClipboardManager.cleanup).toHaveBeenCalledTimes(1);
      expect(mockLogger.warn).toHaveBeenCalledWith('Clipboard cleanup failed', expect.any(Object));
    });

    it('should report the read error, not the cleanup error, when both fail', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      mockClipboardManager.getImageData.mockRejectedValue(new Error('clipboard read failed'));
      mockClipboardManager.cleanup.mockRejectedValue(new Error('temp file is locked'));

      const result = await handler.handlePaste(createMockConfig(), mockLogger);

      expect(result.success).toBe(false);
      expect(result.error).toContain('clipboard read failed');
    });

    it('should pass clipshot.fileName.sequenceDigits to the image processor', async () => {
      const config = createMockConfig({
        fileName: { pattern: 'image_${seq3}', sequenceDigits: 5 },
      });
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());

      await handler.handlePaste(config, mockLogger);

      expect(mockImageProcessor.processAndSave).toHaveBeenCalledWith(
        expect.any(Buffer),
        '.clipshot',
        'image_${seq3}',
        expect.objectContaining({ sequenceDigits: 5 })
      );
    });

    it.each([
      ['ai-optimized', 1200],
      ['compact', 1200],
      ['standard', 1568],
      ['detail', 2576],
      [null, 640],
    ] as const)('limits the size with the preset %s to %i pixels', async (preset, limit) => {
      const config = createMockConfig({
        resize: { mode: 'fit', maxWidth: 640, maxHeight: 640, preset },
      });
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());

      await handler.handlePaste(config, mockLogger);

      expect(mockImageProcessor.processAndSave).toHaveBeenCalledWith(
        expect.any(Buffer),
        expect.any(String),
        expect.any(String),
        expect.objectContaining({ resizeMode: 'fit', maxWidth: limit, maxHeight: limit })
      );
    });

    it('should insert text in active editor when available', async () => {
      const config = createMockConfig();
      const processedImage = createMockProcessedImage();

      (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [
        { uri: { fsPath: '/workspace' } },
      ];
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(true));
      mockClipboardManager.cleanup.mockResolvedValue(undefined);
      mockImageProcessor.processAndSave.mockResolvedValue(processedImage);

      const mockEditor = createMockEditor('markdown');
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = mockEditor;

      const result = await handler.handlePaste(config, mockLogger);

      expect(result.success).toBe(true);
      expect(result.destination).toBe('editor');
      expect(result.insertedText).toContain('image_001.png');
      expect(mockEditor.edit).toHaveBeenCalled();
      expect(mockEditor.builder.insert).toHaveBeenCalled();
    });

    it('should replace selection when not empty', async () => {
      const config = createMockConfig();
      const processedImage = createMockProcessedImage();

      (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [
        { uri: { fsPath: '/workspace' } },
      ];
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(true));
      mockClipboardManager.cleanup.mockResolvedValue(undefined);
      mockImageProcessor.processAndSave.mockResolvedValue(processedImage);

      const mockEditor = createMockEditor('typescript', undefined, [
        new vscode.Selection(0, 0, 0, 5),
      ]);
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = mockEditor;

      const result = await handler.handlePaste(config, mockLogger);

      expect(result.success).toBe(true);
      expect(mockEditor.builder.replace).toHaveBeenCalled();
    });

    it('should copy to clipboard when editor insert fails', async () => {
      const config = createMockConfig();
      const processedImage = createMockProcessedImage();

      (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [
        { uri: { fsPath: '/workspace' } },
      ];
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(true));
      mockClipboardManager.cleanup.mockResolvedValue(undefined);
      mockImageProcessor.processAndSave.mockResolvedValue(processedImage);

      const mockEditor = createMockEditor('markdown');
      mockEditor.edit.mockRejectedValue(new Error('Edit failed'));
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = mockEditor;

      const result = await handler.handlePaste(config, mockLogger);

      expect(result.success).toBe(true);
      expect(result.destination).toBe('clipboard');
      expect(vscode.env.clipboard.writeText).toHaveBeenCalled();
    });

    // `TextEditor.edit` resolves to true for a read-only editor too, where
    // nothing is inserted. The path was reported as inserted, and was nowhere.
    it('should copy to clipboard when the editor takes the text and stays as it was', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      const mockEditor = createMockEditor('markdown');
      mockEditor.edit.mockResolvedValue(true);
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = mockEditor;

      const result = await handler.handlePaste(createMockConfig(), mockLogger);

      expect(result.success).toBe(true);
      expect(result.destination).toBe('clipboard');
      expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith(result.insertedText);
    });

    it('should cleanup on image processing error', async () => {
      const config = createMockConfig();

      (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [
        { uri: { fsPath: '/workspace' } },
      ];
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(true));
      mockClipboardManager.cleanup.mockResolvedValue(undefined);
      mockImageProcessor.processAndSave.mockRejectedValue(new Error('Processing failed'));

      const result = await handler.handlePaste(config, mockLogger);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Processing failed');
      expect(mockClipboardManager.cleanup).toHaveBeenCalled();
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Paste failed',
        expect.objectContaining({ message: 'Processing failed' })
      );
    });

    // Replaces two tests that asserted the old fallback chain. It tried
    // `editor.action.clipboardPasteAction` first and treated "did not throw" as
    // "pasted" — but that command resolves whether or not anything handled it,
    // so the second command was unreachable and `copiedToClipboard` was never
    // true. On desktop the first command also reached `webContents.paste()`,
    // firing a native paste at whatever had focus.
    it('copies to the clipboard, and pastes nothing, when there is no editor', async () => {
      const config = createMockConfig();
      const processedImage = createMockProcessedImage();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, processedImage);

      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = undefined;

      const result = await handler.handlePaste(config, mockLogger);

      expect(result.success).toBe(true);
      expect(result.destination).toBe('clipboard');
      expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith('./.clipshot/image_001.png');
      expect(vscode.commands.executeCommand).not.toHaveBeenCalledWith(
        'editor.action.clipboardPasteAction'
      );
    });

    it('shows that the clipboard is being read, for as long as the paste takes', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      const shown: string[] = [];

      await handler.handlePaste(createMockConfig(), mockLogger, 'editor', {
        withProgress: async (message, work) => {
          shown.push(message);
          const result = await work();
          expect(mockImageProcessor.processAndSave).toHaveBeenCalled();
          return result;
        },
      });

      expect(shown).toEqual(['Reading clipboard...']);
    });
  });

  // Asking for an image starts a program, which takes most of a second. Text is
  // known at once.
  describe('text on the clipboard', () => {
    beforeEach(() => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      vi.mocked(vscode.env.clipboard.readText).mockResolvedValue('a line of text');
    });

    it.each([
      ['editor', 'editor.action.clipboardPasteAction'],
      ['other', 'editor.action.clipboardPasteAction'],
      ['terminal', 'workbench.action.terminal.paste'],
    ] as const)('is pasted by VS Code on the %s surface, and no tool starts', async (surface, command) => {
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = createMockTerminal();

      const result = await handler.handlePaste(createMockConfig(), mockLogger, surface);

      expect(result).toEqual({ success: true });
      expect(vi.mocked(vscode.commands.executeCommand).mock.calls.at(-1)).toEqual([command]);
      expect(getClipboardManager).not.toHaveBeenCalled();
    });

    it('is what the log names, and not an image that nobody looked for', async () => {
      await handler.handlePaste(createMockConfig(), mockLogger, 'other');

      const said = vi.mocked(mockLogger.debug).mock.calls.map(([message]) => message);
      expect(said).toContain('Text in clipboard, leaving the paste to VS Code');
      expect(said).not.toContain('No image in clipboard, falling back to standard paste');
    });

    it('does not keep an image from being looked for when it cannot be read', async () => {
      vi.mocked(vscode.env.clipboard.readText).mockRejectedValue(new Error('clipboard is locked'));

      const result = await handler.handlePaste(createMockConfig(), mockLogger, 'other');

      expect(result.saved).toHaveLength(1);
    });
  });

  describe('from a menu, which has an entry for ordinary pasting as well', () => {
    beforeEach(() => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      vi.mocked(vscode.env.clipboard.readText).mockResolvedValue('text');
    });

    it.each(['editor', 'terminal'] as const)(
      'pastes the image in the %s although there is text as well',
      async (surface) => {
        const editor = createMockEditor('markdown');
        const terminal = createMockTerminal();
        Object.assign(vscode.window, { activeTextEditor: editor, activeTerminal: terminal });

        const result = await handler.handlePaste(createMockConfig(), mockLogger, surface, {
          whenNoImage: 'tell',
          terminal: terminal as never,
        });

        expect(result).toMatchObject({ success: true, destination: surface });
        expect(surface === 'terminal' ? terminal.sendText : editor.edit).toHaveBeenCalledTimes(1);
      }
    );

    it.each(['editor', 'terminal'] as const)(
      'says that there is no image, and pastes nothing in the %s',
      async (surface) => {
        mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(false));

        const result = await handler.handlePaste(createMockConfig(), mockLogger, surface, {
          whenNoImage: 'tell',
        });

        expect(result).toEqual({ success: false, error: 'No image in clipboard' });
        for (const command of [VSCODE_COMMANDS.PASTE, VSCODE_COMMANDS.TERMINAL_PASTE]) {
          expect(vscode.commands.executeCommand).not.toHaveBeenCalledWith(command);
        }
      }
    );
  });

  // A commit message, a search box, a chat: there is something to paste into,
  // and the editor in the background is not it.
  describe('handlePaste in anything that is neither an editor nor a terminal', () => {
    it('leaves the path on the clipboard, and the background editor alone', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      const backgroundEditor = createMockEditor('markdown');
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = backgroundEditor;

      const result = await handler.handlePaste(createMockConfig(), mockLogger, 'other');

      expect(result.destination).toBe('clipboard');
      expect(result.insertedText).toBe('./.clipshot/image_001.png');
      expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith('./.clipshot/image_001.png');
      expect(backgroundEditor.edit).not.toHaveBeenCalled();
      expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
    });
  });

  // A path relative to one workspace folder does not reach an image saved in
  // another, so in a multi-root workspace the folder follows the document.
  describe('handlePaste in a multi-root workspace', () => {
    const first = { uri: fileUri('/first'), name: 'first', index: 0 };
    const second = { uri: fileUri('/second'), name: 'second', index: 1 };

    beforeEach(() => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      (vscode.workspace as { workspaceFolders?: unknown[] }).workspaceFolders = [first, second];
    });

    it('saves into the folder that holds the document', async () => {
      const editor = createMockEditor('markdown', '/second/notes.md');
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;
      vi.mocked(vscode.workspace.getWorkspaceFolder).mockReturnValueOnce(second as never);

      await handler.handlePaste(createMockConfig(), mockLogger);

      expect(vscode.workspace.getWorkspaceFolder).toHaveBeenCalledWith(editor.document.uri);
      expect(ImageProcessor).toHaveBeenCalledWith(second.uri, mockLogger);
    });

    it('takes the first folder for a document that is in none of them', async () => {
      const editor = createMockEditor('markdown', '/elsewhere/notes.md');
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;

      await handler.handlePaste(createMockConfig(), mockLogger);

      expect(ImageProcessor).toHaveBeenCalledWith(first.uri, mockLogger);
    });

    it('takes the first folder for a terminal paste, without asking about the editor behind it', async () => {
      const editor = createMockEditor('markdown', '/second/notes.md');
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = editor;
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = createMockTerminal();

      await handler.handlePaste(createMockConfig(), mockLogger, 'terminal');

      expect(vscode.workspace.getWorkspaceFolder).not.toHaveBeenCalled();
      expect(ImageProcessor).toHaveBeenCalledWith(first.uri, mockLogger);
    });
  });

  // A Markdown or HTML link is resolved against the file it is in, so the path
  // is written from there. The image here is /workspace/.clipshot/image_001.png.
  describe('references to the saved image', () => {
    async function pasteInto(
      document: vscode.TextDocument,
      overrides: Partial<ExtensionConfig> = {},
      processedImage: ProcessedImage = createMockProcessedImage()
    ): Promise<string | undefined> {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, processedImage);
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = {
        ...createMockEditor(document.languageId),
        document,
      };
      const result = await handler.handlePaste(createMockConfig(overrides), mockLogger);
      return result.insertedText;
    }

    it('writes the same reference as before for a file at the workspace root', async () => {
      expect(await pasteInto(createMockDocument('markdown', '/workspace/README.md'))).toBe(
        '![image_001.png](./.clipshot/image_001.png)'
      );
    });

    it('points up from a file in a subfolder', async () => {
      expect(await pasteInto(createMockDocument('markdown', '/workspace/docs/guide.md'))).toBe(
        '![image_001.png](../.clipshot/image_001.png)'
      );
      expect(await pasteInto(createMockDocument('html', '/workspace/docs/index.html'))).toBe(
        '<img src="../.clipshot/image_001.png" alt="image_001.png" />'
      );
    });

    it('keeps the bare path relative to the workspace root', async () => {
      const document = createMockDocument('typescript', '/workspace/src/notes.ts');

      expect(await pasteInto(document)).toBe('./.clipshot/image_001.png');
    });

    it('uses the workspace-relative path for an untitled document', async () => {
      const document = { ...createMockDocument('markdown', 'Untitled-1'), isUntitled: true };

      expect(await pasteInto(document)).toBe('![image_001.png](./.clipshot/image_001.png)');
    });

    // Each cell is a document with an address of its own, and the link in it is
    // resolved against the notebook.
    it('points up from a cell of a notebook in a subfolder', async () => {
      const notebook = fileUri('/workspace/docs/plot.ipynb');
      const cell = createDocument(
        { ...notebook, scheme: 'vscode-notebook-cell' } as vscode.Uri,
        'markdown'
      );
      (vscode.workspace as unknown as { notebookDocuments: unknown[] }).notebookDocuments = [
        {
          uri: notebook,
          getCells: () => [{ document: cell }],
        },
      ];

      expect(await pasteInto(cell)).toBe('![image_001.png](../.clipshot/image_001.png)');
    });

    it('percent-encodes what a link cannot carry, and leaves other characters as they are', async () => {
      const processedImage = {
        ...createMockProcessedImage(),
        uri: fileUri('/workspace/my shots/画像 (1)#2%.png'),
        absolutePath: '/workspace/my shots/画像 (1)#2%.png',
        relativePath: './my shots/画像 (1)#2%.png',
        fileName: '画像 (1)#2%.png',
      };

      expect(await pasteInto(createMockDocument('markdown', '/workspace/README.md'), {}, processedImage)).toBe(
        '![画像 (1)#2%.png](./my%20shots/画像%20%281%29%232%25.png)'
      );
    });

    it('escapes brackets and backslashes in Markdown alt text, and nothing else', async () => {
      const insert = {
        ...defaultConfig().insert,
        altSource: 'literal' as const,
        altLiteral: 'a [b] \\ c_d*e',
      };

      expect(await pasteInto(createMockDocument('markdown', '/workspace/README.md'), { insert })).toBe(
        '![a \\[b\\] \\\\ c_d*e](./.clipshot/image_001.png)'
      );
    });

    it('escapes quotes, ampersands and angle brackets in HTML attributes', async () => {
      const insert = {
        ...defaultConfig().insert,
        altSource: 'literal' as const,
        altLiteral: '"x" & <y>',
      };

      expect(await pasteInto(createMockDocument('html', '/workspace/index.html'), { insert })).toBe(
        '<img src="./.clipshot/image_001.png" alt="&quot;x&quot; &amp; &lt;y&gt;" />'
      );
    });

    it.skipIf(process.platform !== 'win32')('links a file on another drive with a file URL', async () => {
      const processedImage = {
        ...createMockProcessedImage(),
        uri: fileUri('C:\\workspace\\.clipshot\\image_001.png'),
        absolutePath: 'C:\\workspace\\.clipshot\\image_001.png',
      };

      expect(await pasteInto(createMockDocument('markdown', 'D:\\notes\\guide.md'), {}, processedImage)).toBe(
        '![image_001.png](file:///C:/workspace/.clipshot/image_001.png)'
      );
    });
  });

  // Issue #69. VS Code has no runtime API for terminal focus, so the surface
  // arrives as an argument from the keybinding's `when` clause. Everything
  // here turns on the handler believing it rather than asking
  // `activeTextEditor`, which stays set — and stays writable — behind a
  // focused, even maximized, terminal.
  describe('handlePaste on the terminal surface', () => {
    it('types the path into the terminal and leaves the background editor alone', async () => {
      const config = createMockConfig();
      const processedImage = createMockProcessedImage();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, processedImage);

      const backgroundEditor = createMockEditor('plaintext');
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = backgroundEditor;
      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      const result = await handler.handlePaste(config, mockLogger, 'terminal');

      expect(result.success).toBe(true);
      expect(result.destination).toBe('terminal');
      // `false` is `shouldExecute`: no newline, so nothing runs.
      expect(terminal.sendText).toHaveBeenCalledWith('./.clipshot/image_001.png', false);
      expect(backgroundEditor.edit).not.toHaveBeenCalled();
      expect(vscode.env.clipboard.writeText).not.toHaveBeenCalled();
    });

    it('sends a bare path even when a Markdown editor is active behind it', async () => {
      const config = createMockConfig();
      const processedImage = createMockProcessedImage();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, processedImage);

      // `insert.format: auto` used to be resolved from this editor's language,
      // so a Markdown file behind the terminal produced `![alt](path)`.
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor =
        createMockEditor('markdown');
      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      const result = await handler.handlePaste(config, mockLogger, 'terminal');

      expect(result.insertedText).toBe('./.clipshot/image_001.png');
      expect(terminal.sendText).toHaveBeenCalledWith('./.clipshot/image_001.png', false);
    });

    it('still honours a format the user asked for explicitly', async () => {
      const config = createMockConfig({
        insert: { ...defaultConfig().insert, format: 'markdown' },
      });
      const processedImage = createMockProcessedImage();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, processedImage);

      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      const result = await handler.handlePaste(config, mockLogger, 'terminal');

      expect(result.insertedText).toBe('![image_001.png](./.clipshot/image_001.png)');
    });

    it('uses the paste of the terminal when there is no image', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      mockClipboardManager.getImageData.mockResolvedValue(createMockClipboardData(false));

      const result = await handler.handlePaste(createMockConfig(), mockLogger, 'terminal');

      expect(result).toEqual({ success: true });
      expect(vi.mocked(vscode.commands.executeCommand).mock.calls).toEqual([
        ['workbench.action.terminal.paste'],
      ]);
    });

    describe('with clipshot.terminal.delivery', () => {
      const FRAMED = '\x1b[200~/workspace/.clipshot/image_001.png\x1b[201~';
      const TYPED = './.clipshot/image_001.png';

      async function pasteWith(
        delivery: ExtensionConfig['terminal']['delivery'],
        shell: string | undefined,
        overrides: Partial<ExtensionConfig> = {}
      ): Promise<{ result: PasteResult; sent: unknown[][] }> {
        arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
        const terminal = createMockTerminal(shell);
        (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;
        const config = createMockConfig({
          terminal: { ...defaultConfig().terminal, delivery },
          ...overrides,
        });
        const result = await handler.handlePaste(config, mockLogger, 'terminal');
        return { result, sent: terminal.sendText.mock.calls };
      }

      it.each(['claude', 'codex', 'commandcode', 'copilot', 'gemini'])(
        'pastes the full path into %s, which takes it for an image',
        async (shell) => {
          const { result, sent } = await pasteWith('auto', shell);

          expect(sent).toEqual([[FRAMED, false]]);
          expect(result.destination).toBe('terminal-paste');
          expect(result.insertedText).toBe('/workspace/.clipshot/image_001.png');
        }
      );

      it.each(['pwsh', 'bash', 'python', undefined])(
        'types the path into a terminal that runs %s',
        async (shell) => {
          const { result, sent } = await pasteWith('auto', shell);

          expect(sent).toEqual([[TYPED, false]]);
          expect(result.destination).toBe('terminal');
        }
      );

      it('types into an AI tool when set to type, and pastes into a shell when set to paste', async () => {
        expect((await pasteWith('type', 'claude')).sent).toEqual([[TYPED, false]]);
        expect((await pasteWith('paste', 'bash')).sent).toEqual([[FRAMED, false]]);
      });

      it('types Markdown and HTML, which no tool takes for an image', async () => {
        const insert = { ...defaultConfig().insert, format: 'markdown' as const };

        const { result, sent } = await pasteWith('paste', 'claude', { insert });

        expect(sent).toEqual([['![image_001.png](./.clipshot/image_001.png)', false]]);
        expect(result.destination).toBe('terminal');
      });
    });

    it('types the path from the folder the shell is in', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      const terminal = {
        ...createMockTerminal('bash'),
        shellIntegration: { cwd: fileUri('/workspace/src') },
      };
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      await handler.handlePaste(createMockConfig(), mockLogger, 'terminal');

      expect(terminal.sendText).toHaveBeenCalledWith('../.clipshot/image_001.png', false);
    });

    it('leaves a path alone that was asked for in another format', async () => {
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
      const terminal = {
        ...createMockTerminal('bash'),
        shellIntegration: { cwd: fileUri('/workspace/src') },
      };
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;
      const insert = { ...defaultConfig().insert, format: 'markdown' as const };

      await handler.handlePaste(createMockConfig({ insert }), mockLogger, 'terminal');

      expect(terminal.sendText).toHaveBeenCalledWith(
        '![image_001.png](./.clipshot/image_001.png)',
        false
      );
    });

    it.each([
      ['terminal', 'shots', 'shots'],
      ['terminal', null, '.clipshot'],
      ['other', 'shots', '.clipshot'],
    ] as const)(
      'saves a paste into the pane "%s" with terminal.saveDirectory %s in %s',
      async (surface, saveDirectory, expected) => {
        arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
        (vscode.window as { activeTerminal?: unknown }).activeTerminal = createMockTerminal();
        const config = createMockConfig({
          terminal: { ...defaultConfig().terminal, saveDirectory },
        });

        await handler.handlePaste(config, mockLogger, surface);

        expect(mockImageProcessor.processAndSave.mock.calls[0]?.[1]).toBe(expected);
      }
    );

    it('copies to the clipboard when terminal.target is clipboard', async () => {
      const config = createMockConfig({
        terminal: { ...defaultConfig().terminal, target: 'clipboard' },
      });
      const processedImage = createMockProcessedImage();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, processedImage);

      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      const result = await handler.handlePaste(config, mockLogger, 'terminal');

      expect(result.destination).toBe('clipboard');
      expect(terminal.sendText).not.toHaveBeenCalled();
      expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith('./.clipshot/image_001.png');
    });

    it('falls back to the clipboard rather than an editor when no terminal is active', async () => {
      const config = createMockConfig();
      const processedImage = createMockProcessedImage();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, processedImage);

      const backgroundEditor = createMockEditor('plaintext');
      (vscode.window as { activeTextEditor?: unknown }).activeTextEditor = backgroundEditor;
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = undefined;

      const result = await handler.handlePaste(config, mockLogger, 'terminal');

      expect(result.destination).toBe('clipboard');
      expect(backgroundEditor.edit).not.toHaveBeenCalled();
      expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith('./.clipshot/image_001.png');
    });

    it('quotes a path containing a space', async () => {
      const config = createMockConfig();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, {
        ...createMockProcessedImage(),
        relativePath: './my shots/image_001.png',
      });

      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      await handler.handlePaste(config, mockLogger, 'terminal');

      expect(terminal.sendText).toHaveBeenCalledWith('"./my shots/image_001.png"', false);
      // The result keeps the path itself; quoting belongs to the terminal.
    });

    it('sends a path that cannot be quoted safely bare', async () => {
      const config = createMockConfig();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, {
        ...createMockProcessedImage(),
        relativePath: './my "shots"/image_001.png',
      });

      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      await handler.handlePaste(config, mockLogger, 'terminal');

      // The escape character differs between POSIX shells and PowerShell, so
      // ClipShot does not guess one.
      expect(terminal.sendText).toHaveBeenCalledWith('./my "shots"/image_001.png', false);
    });

    it('never sends a newline, which would submit the line', async () => {
      const config = createMockConfig();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, {
        ...createMockProcessedImage(),
        // `saveDirectory` does not pass through `sanitizeFileName`, which is
        // what strips control characters everywhere else.
        relativePath: './shots\r\nrm -rf x/image_001.png',
      });

      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      await handler.handlePaste(config, mockLogger, 'terminal');

      const [sent] = vi.mocked(terminal.sendText).mock.calls[0] as [string, boolean];
      expect(sent).not.toMatch(/[\r\n]/);
      expect(sent).toBe('"./shots rm -rf x/image_001.png"');
    });

    // bash and zsh run the line on Ctrl+O as they do on Enter, and Ctrl+C or
    // Escape starts something else. A folder on Linux or macOS can be named
    // with any of them, and one on Windows with the last two.
    it.each([
      ['Ctrl+O', '\x0f'],
      ['Ctrl+C', '\x03'],
      ['Escape', '\x1b'],
      ['Delete', '\x7f'],
      ['an 8-bit control sequence', '\x9b'],
    ])('never sends %s, which a shell acts on', async (_name, control) => {
      const config = createMockConfig();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, {
        ...createMockProcessedImage(),
        relativePath: `./shots${control}/image_001.png`,
      });

      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      await handler.handlePaste(config, mockLogger, 'terminal');

      expect(terminal.sendText).toHaveBeenCalledWith('"./shots /image_001.png"', false);
    });

    // The pseudo console of Windows writes a key as `CSI ... _`, and reads it
    // back as the key when CSI is the one character U+009B too. This one is
    // Enter, and every character of it is allowed in the name of a folder.
    it('never sends the sequence that a Windows terminal reads as the Enter key', async () => {
      const config = createMockConfig();
      arrangeSavedImage(mockClipboardManager, mockImageProcessor, {
        ...createMockProcessedImage(),
        relativePath: './a&echo(1&\x9b13;28;13;1;0;1_/image_001.png',
      });

      const terminal = createMockTerminal();
      (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;

      await handler.handlePaste(config, mockLogger, 'terminal');

      expect(terminal.sendText).toHaveBeenCalledWith(
        '"./a&echo(1& 13;28;13;1;0;1_/image_001.png"',
        false
      );
    });

    // The clipboard read takes long enough for the user to move on. Each case
    // changes the terminals while it is still running.
    describe('when the terminal changes during the paste', () => {
      let terminal: ReturnType<typeof createMockTerminal> & { exitStatus?: { code: number } };
      let finishRead: () => void;

      beforeEach(() => {
        arrangeSavedImage(mockClipboardManager, mockImageProcessor, createMockProcessedImage());
        mockClipboardManager.getImageData.mockReturnValue(
          new Promise((resolve) => {
            finishRead = () => resolve(createMockClipboardData(true));
          })
        );
        terminal = createMockTerminal();
        (vscode.window as { activeTerminal?: unknown }).activeTerminal = terminal;
      });

      async function pasteWhile(change: () => void): Promise<PasteResult> {
        const pending = handler.handlePaste(createMockConfig(), mockLogger, 'terminal');
        await vi.waitFor(() => expect(mockClipboardManager.getImageData).toHaveBeenCalled());
        change();
        finishRead();
        return pending;
      }

      it('does not follow the user into another terminal', async () => {
        const other = createMockTerminal();

        const result = await pasteWhile(() => {
          (vscode.window as { activeTerminal?: unknown }).activeTerminal = other;
        });

        expect(result.destination).toBe('clipboard');
        expect(terminal.sendText).not.toHaveBeenCalled();
        expect(other.sendText).not.toHaveBeenCalled();
        expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith('./.clipshot/image_001.png');
      });

      it('does not type into a terminal whose process has exited', async () => {
        const result = await pasteWhile(() => {
          terminal.exitStatus = { code: 0 };
        });

        expect(result.destination).toBe('clipboard');
        expect(terminal.sendText).not.toHaveBeenCalled();
      });

      it('falls back to the clipboard when the terminal was closed', async () => {
        const result = await pasteWhile(() => {
          (vscode.window as { activeTerminal?: unknown }).activeTerminal = undefined;
        });

        expect(result.destination).toBe('clipboard');
        expect(terminal.sendText).not.toHaveBeenCalled();
      });

      it('reports the saved image, and uses the clipboard, when the terminal refuses the text', async () => {
        terminal.sendText.mockImplementation(() => {
          throw new Error('Terminal has already been disposed');
        });

        const result = await pasteWhile(() => undefined);

        expect(result.success).toBe(true);
        expect(result.destination).toBe('clipboard');
        expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith('./.clipshot/image_001.png');
      });
    });
  });

  describe('isCurrentlyProcessing', () => {
    it('should return false initially', () => {
      expect(handler.isCurrentlyProcessing()).toBe(false);
    });
  });

  describe('getPasteHandler', () => {
    it('should return singleton instance', () => {
      const handler1 = getPasteHandler();
      const handler2 = getPasteHandler();
      expect(handler1).toBe(handler2);
    });
  });
});
