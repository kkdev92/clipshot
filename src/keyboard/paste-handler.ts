/**
 * Paste handler - orchestrates the image paste workflow
 *
 * There are two ways to the image on the clipboard. In an editor VS Code hands
 * it over as part of its own paste (`../editor/paste-provider`). Everywhere
 * else, and in an editor that takes no paste, a clipboard tool of the operating
 * system reads it (`../clipboard`).
 */

import * as vscode from 'vscode';
import type {
  ExtensionConfig,
  ImageFile,
  Logger,
  NoImageAction,
  PasteDestination,
  PasteResult,
  PasteSurface,
  ProcessedImage,
} from '../core/types';
import {
  ClipboardError,
  NoWorkspaceError,
  getUserErrorMessage,
  toErrorFields,
} from '../core/errors';
import { MARKETPLACE_ID, RESIZE_PRESETS, VSCODE_COMMANDS } from '../core/constants';
import { getClipboardManager } from '../clipboard/clipboard-manager';
import { fileUriOf, formatReference } from '../document/insert-text';
import { findClipboardImages, type ClipboardImage } from '../editor/clipboard-images';
import {
  canPasteThroughEditor,
  EditorPaste,
  type Handover,
  type PastedText,
} from '../editor/paste-provider';
import { toImageFile } from '../image/image-file';
import { ImageProcessor, type ImageProcessorOptions } from '../image/image-processor';
import { isPasted, toTerminalLine, toTerminalPaste } from '../terminal/delivery';

/** Runs work that takes a moment, and shows meanwhile that it is running. */
export type ProgressRunner = <T>(message: string, work: () => Promise<T>) => Promise<T>;

export interface PasteOptions {
  /** What to do in an editor when there is no image (default: paste) */
  readonly whenNoImage?: NoImageAction;
  /** How to show that a clipboard tool is running (default: not at all) */
  readonly withProgress?: ProgressRunner;
}

const runUnannounced: ProgressRunner = (_message, work) => work();

/**
 * Whether this runs on the machine of a remote window, and not on the user's
 *
 * VS Code runs ClipShot next to the clipboard where it can. In a browser, or
 * when it is installed on the remote machine only, it cannot.
 */
function isOnRemoteMachine(): boolean {
  return (
    vscode.env.remoteName !== undefined &&
    vscode.extensions.getExtension(MARKETPLACE_ID)?.extensionKind === vscode.ExtensionKind.Workspace
  );
}

/** One press of the shortcut, with what had the focus when it was pressed. */
interface PasteRequest {
  readonly config: ExtensionConfig;
  readonly logger: Logger;
  readonly surface: PasteSurface;
  readonly whenNoImage: NoImageAction;
  readonly withProgress: ProgressRunner;
  readonly editor: vscode.TextEditor | undefined;
  readonly terminal: vscode.Terminal | undefined;
}

/** The images of one paste, and the text that refers to them. */
interface PastedImages {
  readonly saved: readonly ProcessedImage[];
  readonly linked: readonly ImageFile[];
  readonly failures: readonly unknown[];
  readonly text: string;
}

/**
 * Resolve the settings that say how an image is saved, applying a resize
 * preset if one is set
 */
function resolveImageOptions(config: ExtensionConfig): ImageProcessorOptions {
  // Preset overrides manual settings
  const size = config.resize.preset ? RESIZE_PRESETS[config.resize.preset] : config.resize;
  return {
    sequenceDigits: config.fileName.sequenceDigits,
    format: config.output.format,
    jpegQuality: config.output.jpegQuality,
    webpQuality: config.output.webpQuality,
    maxFileSizeMB: config.limits.maxFileSizeMB,
    resizeMode: config.resize.mode,
    maxWidth: size.maxWidth,
    maxHeight: size.maxHeight,
  };
}

/**
 * Paste handler class
 */
export class PasteHandler {
  private isProcessing = false;
  /** The last paste into an editor, which VS Code can still be late with. */
  private editorPaste: EditorPaste<PastedImages> | undefined;

  /**
   * Handle paste command
   *
   * @param config - Extension configuration
   * @param logger - Logger instance
   * @param surface - Which pane the shortcut was pressed in. Supplied by the
   *   keybinding's `when` clause, because VS Code exposes no runtime API for
   *   focus; defaults to the editor for the Command Palette and for callers
   *   that pass nothing.
   * @param options - What else the keybinding and the command decide
   * @returns Paste result with success status and processed image info
   */
  async handlePaste(
    config: ExtensionConfig,
    logger: Logger,
    surface: PasteSurface = 'editor',
    options: PasteOptions = {}
  ): Promise<PasteResult> {
    // Prevent concurrent processing
    if (this.isProcessing) {
      logger.debug('Paste already in progress, skipping');
      return { success: false, error: 'Paste already in progress' };
    }

    this.isProcessing = true;

    try {
      return await this.executePaste({
        config,
        logger,
        surface,
        whenNoImage: options.whenNoImage ?? 'paste',
        withProgress: options.withProgress ?? runUnannounced,
        // Read only on the surface it belongs to. `activeTextEditor` is "the
        // editor with focus, or the last one to change input", so with a
        // terminal or a panel focused it still names a background editor — one
        // that may not even be visible.
        editor: surface === 'editor' ? vscode.window.activeTextEditor : undefined,
        // Taken now as well: by the time the image is saved the user may have
        // moved to another terminal.
        terminal: surface === 'terminal' ? vscode.window.activeTerminal : undefined,
      });
    } catch (error) {
      const message = getUserErrorMessage(error);
      // The message is what the user will be shown; the error itself carries
      // the stack, which the framework's logger takes as its own argument.
      logger.error(message, error, { context: 'paste' });

      return {
        success: false,
        error: message,
      };
    } finally {
      this.isProcessing = false;
    }
  }

  private async executePaste(request: PasteRequest): Promise<PasteResult> {
    const { config, logger, surface } = request;
    this.editorPaste?.dispose();

    // The keybindings leave the shortcut to VS Code then. The Command Palette
    // and a keybinding of the user's own still get here.
    if (!config.enabled) {
      logger.debug('Extension is disabled');
      return this.pasteWithoutImage(request, 'Extension disabled');
    }

    if (surface === 'editor' && canPasteThroughEditor(request.editor?.document)) {
      return this.pasteInEditor(request);
    }

    // Outside a document the shortcut is, or stands in for, the ordinary paste,
    // and text that comes with a picture, such as cells of a spreadsheet, is
    // text. It is also known at once, where asking for an image starts a program.
    if (await this.hasText(logger)) {
      logger.debug('Text in clipboard, leaving the paste to VS Code');
      return this.pasteWithoutImage(request, 'Text in clipboard');
    }
    return this.pasteWithTool(request);
  }

  /**
   * Paste into the editor that has the cursor, through VS Code
   *
   * Where VS Code does not ask for the text, a clipboard tool reads the image.
   */
  private async pasteInEditor(request: PasteRequest): Promise<PasteResult> {
    const { logger } = request;
    const started = Date.now();
    const paste = new EditorPaste<PastedImages>(
      (handover) => this.answerPaste(handover, request),
      logger
    );
    this.editorPaste = paste;

    try {
      let outcome = await paste.run();
      logger.debug('VS Code paste finished', {
        outcome: outcome?.kind ?? 'not-asked',
        durationMs: Date.now() - started,
      });
      if (outcome === undefined) {
        if (!(await this.hasText(logger))) {
          return await this.pasteWithTool(request, paste);
        }
        outcome = await paste.waitForText();
      }

      if (outcome === undefined || outcome.kind === 'nothing') {
        // What follows is an ordinary paste
        paste.dispose();
        logger.debug('No image in clipboard, falling back to standard paste');
        return await this.pasteWithoutImage(request, 'No image in clipboard');
      }
      return await this.finishEditorPaste(outcome, logger);
    } finally {
      paste.release();
    }
  }

  private async finishEditorPaste(
    { kind, document, answer }: PastedText<PastedImages>,
    logger: Logger
  ): Promise<PasteResult> {
    if (kind === 'inserted') {
      return this.succeed(answer, 'editor');
    }
    // Typing or moving the cursor ends a paste of VS Code. The image is saved,
    // and its reference goes where the cursor is now.
    const editor = [vscode.window.activeTextEditor, ...vscode.window.visibleTextEditors].find(
      (candidate) => candidate?.document === document
    );
    const isInserted = await this.insertText(answer.text, editor);
    return this.succeed(
      answer,
      isInserted ? 'editor' : await this.copyToClipboard(answer.text, logger)
    );
  }

  /** Saves the images VS Code hands over, and answers with the text for them. */
  private async answerPaste(
    { document, clipboard }: Handover,
    request: PasteRequest
  ): Promise<PastedImages | undefined> {
    const images = await findClipboardImages(clipboard);
    if (images.length === 0) {
      return undefined;
    }

    const { config, logger } = request;
    const folder = this.getWorkspaceFolder(document);
    const files: ImageFile[] = [];
    const saved: ProcessedImage[] = [];
    const linked: ImageFile[] = [];
    const failures: unknown[] = [];

    for (const image of images) {
      // A copy of a file that is in the workspace already would only be one
      // file more to keep up to date
      if (image.uri !== undefined && vscode.workspace.getWorkspaceFolder(image.uri) !== undefined) {
        const file = toImageFile(image.uri, folder);
        linked.push(file);
        files.push(file);
        continue;
      }
      try {
        const file = await this.saveImage(image, folder, request);
        saved.push(file);
        files.push(file);
      } catch (error) {
        // One of several files that cannot be saved does not take the others
        // with it
        logger.warn('Could not save an image', toErrorFields(error));
        failures.push(error);
      }
    }

    if (files.length === 0) {
      throw failures[0];
    }
    const text = files.map((file) => formatReference(file, config.insert, document)).join('\n');
    return { saved, linked, failures, text };
  }

  private async saveImage(
    image: ClipboardImage,
    folder: vscode.Uri | undefined,
    { config, logger }: PasteRequest
  ): Promise<ProcessedImage> {
    if (folder === undefined) {
      throw new NoWorkspaceError();
    }
    const processor = new ImageProcessor(folder, logger);
    return this.processAndSave(processor, await image.read(), config, logger, {
      ...resolveImageOptions(config),
      isFile: image.uri !== undefined,
    });
  }

  /**
   * Read the image with a clipboard tool, and put its path where the shortcut
   * was pressed
   *
   * @param paste - The paste of VS Code, when that can still come
   */
  private pasteWithTool(
    request: PasteRequest,
    paste?: EditorPaste<PastedImages>
  ): Promise<PasteResult> {
    return request.withProgress('Reading clipboard...', () => this.pasteFromTool(request, paste));
  }

  private async pasteFromTool(
    request: PasteRequest,
    paste: EditorPaste<PastedImages> | undefined
  ): Promise<PasteResult> {
    const { config, logger, editor, surface } = request;
    const options = resolveImageOptions(config);
    const folder = this.getWorkspaceFolder(editor?.document);
    const processor = folder === undefined ? undefined : new ImageProcessor(folder, logger);
    // Loads while the clipboard tool runs
    processor?.prepare(options);

    const reading = this.readWithTool(logger);
    const pasted = await paste?.giveWayTo(reading);
    if (pasted !== undefined) {
      return this.finishEditorPaste(pasted, logger);
    }
    const buffer = await reading;
    if (buffer === undefined) {
      paste?.dispose();
      logger.debug('No image in clipboard, falling back to standard paste');
      return this.pasteWithoutImage(request, 'No image in clipboard');
    }
    if (processor === undefined) {
      throw new NoWorkspaceError();
    }
    const image = await this.processAndSave(processor, buffer, config, logger, options);

    // On the terminal surface there is no language to read, so `auto` resolves
    // to the bare path a shell can use — and a Markdown file sitting behind the
    // terminal no longer decides the format.
    const text = formatReference(image, config.insert, editor?.document);
    const destination =
      surface === 'terminal'
        ? this.sendToTerminal(image, text, request)
        : (await this.insertText(text, editor))
          ? 'editor'
          : undefined;

    return this.succeed(
      {
        saved: [image],
        linked: [],
        failures: [],
        text: destination === 'terminal-paste' ? image.absolutePath : text,
      },
      destination ?? (await this.copyToClipboard(text, logger))
    );
  }

  /** @returns undefined when there is no image on the clipboard */
  private async readWithTool(logger: Logger): Promise<Buffer | undefined> {
    const clipboardManager = getClipboardManager(logger);
    try {
      logger.debug('Reading clipboard image');
      const started = Date.now();
      const { hasImage, imageBuffer } = await clipboardManager.getImageData();
      logger.debug('Clipboard read finished', {
        durationMs: Date.now() - started,
        size: imageBuffer?.length ?? 0,
      });
      return hasImage && imageBuffer ? imageBuffer : undefined;
    } catch (error) {
      // What is missing on that machine is no help: the image is not there
      throw isOnRemoteMachine()
        ? new ClipboardError(
            error instanceof Error ? error.message : String(error),
            'ClipShot runs on the remote machine here, and your clipboard is not there. ' +
              'Paste into an editor, or install ClipShot on your own computer as well'
          )
        : error;
    } finally {
      // Clean up clipboard manager, on success and on error. A failure here
      // neither costs the image nor replaces the error being reported.
      try {
        await clipboardManager.cleanup();
      } catch (error) {
        logger.warn('Clipboard cleanup failed', toErrorFields(error));
      }
    }
  }

  private async processAndSave(
    processor: ImageProcessor,
    buffer: Buffer,
    config: ExtensionConfig,
    logger: Logger,
    options: ImageProcessorOptions
  ): Promise<ProcessedImage> {
    const started = Date.now();
    const image = await processor.processAndSave(
      buffer,
      config.saveDirectory,
      config.fileName.pattern,
      options
    );
    logger.info('Image saved', {
      path: image.relativePath,
      processingMs: Date.now() - started,
    });
    return image;
  }

  private succeed(images: PastedImages, destination: PasteDestination): PasteResult {
    const [failure] = images.failures;
    return {
      success: true,
      saved: images.saved,
      linked: images.linked,
      insertedText: images.text,
      destination,
      ...(failure !== undefined && {
        skipped: { count: images.failures.length, reason: getUserErrorMessage(failure) },
      }),
    };
  }

  /**
   * Whether there is text to paste
   *
   * A clipboard that cannot be read as text can still hold an image.
   */
  private async hasText(logger: Logger): Promise<boolean> {
    try {
      return (await vscode.env.clipboard.readText()) !== '';
    } catch (error) {
      logger.debug('Could not read the clipboard as text', toErrorFields(error));
      return false;
    }
  }

  /**
   * Get the workspace folder that an image goes into
   *
   * In a multi-root workspace, the folder that holds the document being
   * pasted into: an image saved in the first folder is not where a path
   * relative to another one can reach. A terminal paste, or a document in no
   * folder, takes the first.
   */
  private getWorkspaceFolder(document: vscode.TextDocument | undefined): vscode.Uri | undefined {
    const folder =
      document === undefined
        ? undefined
        : vscode.workspace.getWorkspaceFolder(fileUriOf(document));
    return (folder ?? vscode.workspace.workspaceFolders?.[0])?.uri;
  }

  /**
   * Puts the path into the terminal the shortcut was pressed in.
   *
   * @returns undefined when there is no terminal to put it into, or the user
   *   asked for the clipboard, so the caller can fall back rather than dropping
   *   the path
   */
  private sendToTerminal(
    image: ImageFile,
    text: string,
    { config, logger, terminal }: PasteRequest
  ): PasteDestination | undefined {
    if (config.terminal.target !== 'terminal') {
      return undefined;
    }
    if (!terminal) {
      logger.debug('Terminal has focus but no terminal is active; using the clipboard');
      return undefined;
    }

    // Reading the clipboard and saving take a moment, in which the user can
    // switch terminals or close this one. The path does not follow them into
    // whichever terminal is active by then.
    if (terminal !== vscode.window.activeTerminal || terminal.exitStatus !== undefined) {
      logger.debug('The terminal the paste started in is no longer active; using the clipboard');
      return undefined;
    }

    // `false` is `shouldExecute`: no newline is appended, so the path is there
    // and nothing runs until the user says so.
    const isPaste = isPasted(config, terminal);
    try {
      terminal.sendText(
        isPaste ? toTerminalPaste(image.absolutePath) : toTerminalLine(text),
        false
      );
    } catch (error) {
      // A terminal disposed of meanwhile throws rather than takes the text,
      // and the image is saved by now
      logger.warn('Could not type into the terminal; using the clipboard', toErrorFields(error));
      return undefined;
    }
    logger.debug('Path sent to the terminal', { asPaste: isPaste, shell: terminal.state.shell });
    return isPaste ? 'terminal-paste' : 'terminal';
  }

  /**
   * Leaves the path on the clipboard, for a pane that nothing can be put into.
   *
   * Nothing is pasted on the user's behalf here. The version that tried to
   * could not tell success from failure —
   * `editor.action.clipboardPasteAction` resolves whether or not anything
   * handled it — and on desktop it reached `webContents.paste()`, firing a
   * native paste at whatever had focus, after overwriting the image the user
   * had just copied. Leaving the path on the clipboard and saying so is the
   * behaviour the README always described.
   */
  private async copyToClipboard(text: string, logger: Logger): Promise<PasteDestination> {
    await vscode.env.clipboard.writeText(text);
    logger.debug('Path copied to clipboard');
    return 'clipboard';
  }

  /**
   * Insert text at cursor position(s)
   */
  private async insertText(
    text: string,
    editor?: vscode.TextEditor
  ): Promise<boolean> {
    if (!editor) {
      return false;
    }

    try {
      const { version } = editor.document;
      const success = await editor.edit((editBuilder) => {
        // Insert at all cursor positions
        for (const selection of editor.selections) {
          if (selection.isEmpty) {
            editBuilder.insert(selection.active, text);
          } else {
            editBuilder.replace(selection, text);
          }
        }
      });

      // A read-only editor reports success as well, and stays as it was
      return success && editor.document.version !== version;
    } catch {
      return false;
    }
  }

  /**
   * Do what VS Code does with the shortcut where there is no image for ClipShot
   */
  private async pasteWithoutImage(
    { surface, whenNoImage, logger }: PasteRequest,
    reason: string
  ): Promise<PasteResult> {
    if (surface === 'editor' && whenNoImage === 'preview') {
      try {
        await vscode.commands.executeCommand(VSCODE_COMMANDS.MARKDOWN_PREVIEW);
        return { success: true };
      } catch (error) {
        // The built-in Markdown extension can be turned off, and the shortcut
        // pastes in that case
        logger.debug('Could not open the preview', toErrorFields(error));
      }
    }

    try {
      // The terminal has a paste of its own, which asks before it runs a text
      // of several lines
      await vscode.commands.executeCommand(
        surface === 'terminal' ? VSCODE_COMMANDS.TERMINAL_PASTE : VSCODE_COMMANDS.PASTE
      );
      return { success: true };
    } catch {
      return { success: false, error: reason };
    }
  }

  /**
   * Check if currently processing
   */
  isCurrentlyProcessing(): boolean {
    return this.isProcessing;
  }
}

// Singleton instance
let globalPasteHandler: PasteHandler | null = null;

/**
 * Get the global paste handler instance
 */
export function getPasteHandler(): PasteHandler {
  if (!globalPasteHandler) {
    globalPasteHandler = new PasteHandler();
  }
  return globalPasteHandler;
}
