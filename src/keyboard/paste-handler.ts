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
  ImageDimensions,
  ImageFile,
  Logger,
  NoImageAction,
  PasteDestination,
  PasteResult,
  PasteSurface,
  PasteTrace,
  ProcessedImage,
} from '../core/types';
import {
  ClipboardError,
  NoWorkspaceError,
  getUserErrorMessage,
  isFileNotFound,
  toErrorFields,
} from '../core/errors';
import { MARKETPLACE_ID, RESIZE_PRESETS, VSCODE_COMMANDS } from '../core/constants';
import { getClipboardManager } from '../clipboard/clipboard-manager';
import {
  needsDimensions,
  referTo,
  savedFileOf,
  type Insertion,
  type MeasuredImage,
} from '../document/insert-text';
import { TextPlaces } from '../document/text-places';
import { findClipboardImages, type ClipboardImage } from '../editor/clipboard-images';
import {
  canPasteThroughEditor,
  EditorPaste,
  type Handover,
  type PastedText,
} from '../editor/paste-provider';
import { pathInside, toImageFile } from '../image/image-file';
import {
  ImageProcessor,
  measureImage,
  type ImageProcessorOptions,
} from '../image/image-processor';
import { folderFor } from '../image/save-folder';
import { isPasted, pathInShell, toTerminalLine, toTerminalPaste } from '../terminal/delivery';

/** Runs work that takes a moment, and shows meanwhile that it is running. */
export type ProgressRunner = <T>(message: string, work: () => Promise<T>) => Promise<T>;

/** Reads the settings that hold for a document. */
export type ConfigReader = (document: vscode.TextDocument) => ExtensionConfig;

export interface PasteOptions {
  /**
   * The settings for the document that VS Code pastes into, which need not be
   * the one of the active editor (default: the ones given)
   */
  readonly configFor?: ConfigReader;
  /** What to do when there is no image (default: paste) */
  readonly whenNoImage?: NoImageAction;
  /** The terminal that is pasted into (default: the active one) */
  readonly terminal?: vscode.Terminal | undefined;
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
  readonly configFor: ConfigReader;
  readonly logger: Logger;
  readonly surface: PasteSurface;
  readonly whenNoImage: NoImageAction;
  readonly withProgress: ProgressRunner;
  /**
   * Reads the image with a clipboard tool, once for a press: everyone who asks
   * gets the same answer, which is undefined when there is no image
   */
  readonly readWithTool: () => Promise<Buffer | undefined>;
  readonly editor: vscode.TextEditor | undefined;
  readonly terminal: vscode.Terminal | undefined;
}

/** The images of one paste, and the text that refers to them. */
interface PastedImages extends Insertion {
  readonly saved: readonly ProcessedImage[];
  readonly linked: readonly ImageFile[];
  readonly failures: readonly unknown[];
}

/** Where in a document a text goes. */
type Target = Pick<PasteTrace, 'document' | 'replaced'>;

/** The same, once it is known which text that is. */
type FollowedTarget = Target & Pick<PasteTrace, 'places'>;

function targetIn(document: vscode.TextDocument, ranges: readonly vscode.Range[]): Target {
  return {
    document: document.uri,
    replaced: [...ranges]
      .sort((one, other) => one.start.compareTo(other.start))
      .map((range) => document.getText(range)),
  };
}

/** @param text - The text that is put there right after this */
function follow(target: Target, text: string): FollowedTarget {
  return { ...target, places: new TextPlaces(target.document, text) };
}

/** The images of a paste that VS Code runs, and where it puts their text. */
interface AnsweredPaste extends PastedImages {
  readonly target: FollowedTarget;
  /** What the text is made from, should it go into another place. */
  readonly files: readonly MeasuredImage[];
  readonly config: ExtensionConfig;
}

function once<T>(work: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | undefined;
  return () => (running ??= work());
}

/**
 * The data of an image that VS Code hands over
 *
 * It also hands over an image that it could not read, without data. That happens
 * while another program has the clipboard open. A clipboard tool waits longer
 * for that, and has a reason when it cannot read the image either.
 */
async function dataOf(
  image: ClipboardImage,
  readWithTool: PasteRequest['readWithTool']
): Promise<Buffer> {
  const data = await image.read();
  const isUnread = data.length === 0 && image.uri === undefined;
  return isUnread && !isOnRemoteMachine() ? ((await readWithTool()) ?? data) : data;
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
    webpLossless: config.output.webpLossless,
    pngPalette: config.output.pngPalette,
    maxFileSizeMB: config.limits.maxFileSizeMB,
    resizeMode: config.resize.mode,
    maxWidth: size.maxWidth,
    maxHeight: size.maxHeight,
  };
}

/** The size of an image that is saved, or null when it cannot be told. */
async function dimensionsOf({ uri, dimensions }: MeasuredImage): Promise<ImageDimensions | null> {
  if (dimensions) {
    return dimensions;
  }
  try {
    return await measureImage(Buffer.from(await vscode.workspace.fs.readFile(uri)));
  } catch {
    return null;
  }
}

/** The text with its other lines indented like the first, as a paste of VS Code does it. */
function indentLike(document: vscode.TextDocument, { start }: vscode.Range, text: string): string {
  if (!text.includes('\n')) {
    return text;
  }
  const [indentation = ''] = /^\s*/.exec(document.lineAt(start.line).text) ?? [];
  return text.replace(/\n(?!\n|$)/g, `\n${indentation.slice(0, start.character)}`);
}

/**
 * Paste handler class
 */
export class PasteHandler {
  private isProcessing = false;
  /** The last paste into an editor, which VS Code can still be late with. */
  private editorPaste: EditorPaste<AnsweredPaste> | undefined;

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
      return { success: false, error: vscode.l10n.t('Paste already in progress') };
    }

    this.isProcessing = true;

    try {
      return await this.executePaste({
        config,
        configFor: options.configFor ?? ((): ExtensionConfig => config),
        logger,
        surface,
        whenNoImage: options.whenNoImage ?? 'paste',
        withProgress: options.withProgress ?? runUnannounced,
        readWithTool: once(() => this.readWithTool(logger)),
        // Read only on the surface it belongs to. `activeTextEditor` is "the
        // editor with focus, or the last one to change input", so with a
        // terminal or a panel focused it still names a background editor — one
        // that may not even be visible.
        editor: surface === 'editor' ? vscode.window.activeTextEditor : undefined,
        // Taken now as well: by the time the image is saved the user may have
        // moved to another terminal.
        terminal:
          surface === 'terminal' ? (options.terminal ?? vscode.window.activeTerminal) : undefined,
      });
    } catch (error) {
      // The log is in English, so that it can go into a report as it is; what
      // the user is shown is in the language of VS Code.
      logger.error('Paste failed', error);
      return { success: false, error: getUserErrorMessage(error) };
    } finally {
      this.isProcessing = false;
    }
  }

  private async executePaste(request: PasteRequest): Promise<PasteResult> {
    const { config, logger, surface } = request;

    // The keybindings leave the shortcut to VS Code then. The Command Palette
    // and a keybinding of the user's own still get here.
    if (!config.enabled) {
      logger.debug('Extension is disabled');
      this.editorPaste?.dispose();
      return this.pasteWithoutImage(request, vscode.l10n.t('Extension disabled'));
    }

    if (surface === 'editor' && canPasteThroughEditor(request.editor?.document)) {
      return this.pasteInEditor(request);
    }

    // Outside a document the shortcut is, or stands in for, the ordinary paste,
    // and text that comes with a picture, such as cells of a spreadsheet, is
    // text. It is also known at once, where asking for an image starts a program.
    if (request.whenNoImage !== 'tell' && (await this.hasText(logger))) {
      logger.debug('Text in clipboard, leaving the paste to VS Code');
      return this.pasteWithoutImage(request, vscode.l10n.t('Text in clipboard'));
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
    const paste = new EditorPaste<AnsweredPaste>(
      (handover) => this.answerPaste(handover, request),
      logger,
      this.editorPaste
    );
    this.editorPaste = paste;

    try {
      let outcome = await paste.run();
      logger.debug('VS Code paste finished', {
        outcome: outcome?.kind ?? 'not-asked',
        durationMs: Date.now() - started,
      });
      if (outcome === undefined) {
        if (request.whenNoImage === 'tell' || !(await this.hasText(logger))) {
          return await this.pasteWithTool(request, paste);
        }
        outcome = await paste.waitForText();
      }

      if (outcome === undefined || outcome.kind === 'nothing') {
        // What follows is an ordinary paste
        paste.dispose();
        return await this.pasteWithoutImage(request);
      }
      return await this.finishEditorPaste(outcome, logger);
    } finally {
      paste.release();
    }
  }

  private async finishEditorPaste(
    { kind, document, answer }: PastedText<AnsweredPaste>,
    logger: Logger
  ): Promise<PasteResult> {
    if (kind === 'inserted') {
      return this.succeed(answer, 'editor', answer.target);
    }
    // Typing or moving the cursor ends a paste of VS Code. The image is saved,
    // and its reference goes where the cursor is now, written for that place.
    answer.target.places.dispose();
    const editor = [vscode.window.activeTextEditor, ...vscode.window.visibleTextEditors].find(
      (candidate) => candidate?.document === document
    );
    const { files, config } = answer;
    const insertion = await this.refer(files, config, document, editor?.selections ?? []);
    const pasted: PastedImages = { ...answer, text: insertion.text };
    const target = await this.insertText(insertion, editor);
    return target === undefined
      ? this.succeed(pasted, await this.copyToClipboard(insertion.text, logger))
      : this.succeed(pasted, 'editor', target);
  }

  /** Saves the images VS Code hands over, and answers with the text for them. */
  private async answerPaste(
    { document, ranges, clipboard }: Handover,
    request: PasteRequest
  ): Promise<AnsweredPaste | undefined> {
    // Before anything else: the text can move while the images are saved
    const target = targetIn(document, ranges);
    const { logger } = request;
    const config = request.configFor(document);
    if (!config.enabled) {
      logger.debug('Extension is disabled for the document');
      return undefined;
    }
    const images = await findClipboardImages(clipboard);
    if (images.length === 0) {
      return undefined;
    }

    const folder = folderFor({ document });
    const date = new Date();
    const files: MeasuredImage[] = [];
    const saved: ProcessedImage[] = [];
    const linked: ImageFile[] = [];
    const failures: unknown[] = [];

    for (const image of images) {
      // A copy of a file that is in the workspace already would only be one
      // file more to keep up to date
      if (
        image.uri !== undefined &&
        this.isAtHand(image.uri, folder) &&
        (await this.isStillThere(image.uri))
      ) {
        const file = toImageFile(image.uri, folder);
        linked.push(file);
        files.push(file);
        continue;
      }
      try {
        const file = await this.saveImage(image, folder, document, config, request, date);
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
    const insertion = await this.refer(files, config, document, ranges);
    return {
      saved,
      linked,
      failures,
      files,
      config,
      ...insertion,
      target: follow(target, insertion.text),
    };
  }

  /** The text for images in a document, or for a terminal or a panel without one. */
  private async refer(
    images: readonly MeasuredImage[],
    { insert }: ExtensionConfig,
    document: vscode.TextDocument | undefined,
    ranges: readonly vscode.Range[]
  ): Promise<Insertion> {
    const measured = needsDimensions(insert)
      ? await Promise.all(
          images.map(async (image) => ({ ...image, dimensions: await dimensionsOf(image) }))
        )
      : images;
    return referTo(measured, insert, {
      document,
      range: ranges.length === 1 ? ranges[0] : undefined,
    });
  }

  private async saveImage(
    image: ClipboardImage,
    folder: vscode.Uri | undefined,
    document: vscode.TextDocument,
    config: ExtensionConfig,
    { logger, readWithTool }: PasteRequest,
    date: Date
  ): Promise<ProcessedImage> {
    if (folder === undefined) {
      throw new NoWorkspaceError(true);
    }
    const processor = new ImageProcessor(folder, logger);
    return this.processAndSave(
      processor,
      await dataOf(image, readWithTool),
      config.saveDirectory,
      config,
      logger,
      {
        ...resolveImageOptions(config),
        isFile: image.uri !== undefined,
        document: savedFileOf(document),
        date,
      }
    );
  }

  /**
   * Read the image with a clipboard tool, and put its path where the shortcut
   * was pressed
   *
   * @param paste - The paste of VS Code, when that can still come
   */
  private pasteWithTool(
    request: PasteRequest,
    paste?: EditorPaste<AnsweredPaste>
  ): Promise<PasteResult> {
    return request.withProgress(vscode.l10n.t('Reading clipboard...'), () =>
      this.pasteFromTool(request, paste)
    );
  }

  private async pasteFromTool(
    request: PasteRequest,
    paste: EditorPaste<AnsweredPaste> | undefined
  ): Promise<PasteResult> {
    const { config, logger, editor, surface } = request;
    const options: ImageProcessorOptions = {
      ...resolveImageOptions(config),
      document: savedFileOf(editor?.document),
    };
    const folder = folderFor({ document: editor?.document, terminal: request.terminal });
    const processor = folder === undefined ? undefined : new ImageProcessor(folder, logger);
    // Loads while the clipboard tool runs
    processor?.prepare(options);

    const reading = request.readWithTool();
    const outcome = await paste?.giveWayTo(reading);
    if (outcome !== undefined) {
      return this.finishEditorPaste(outcome, logger);
    }
    const buffer = await reading;
    if (buffer === undefined) {
      paste?.dispose();
      return this.pasteWithoutImage(request);
    }
    if (folder === undefined || processor === undefined) {
      throw new NoWorkspaceError(editor !== undefined);
    }
    const directory =
      (surface === 'terminal' ? config.terminal.saveDirectory : null) ?? config.saveDirectory;
    const image = await this.processAndSave(processor, buffer, directory, config, logger, options);

    // On the terminal surface there is no language to read, so `auto` resolves
    // to the bare path a shell can use — and a Markdown file sitting behind the
    // terminal no longer decides the format.
    const insertion = await this.refer(
      [image],
      config,
      editor?.document,
      editor?.selections ?? []
    );
    const { text } = insertion;
    const pasted: PastedImages = { saved: [image], linked: [], failures: [], text };
    if (surface === 'terminal') {
      const destination = this.sendToTerminal(image, folder, text, request);
      if (destination !== undefined) {
        return this.succeed(
          destination === 'terminal-paste' ? { ...pasted, text: image.absolutePath } : pasted,
          destination
        );
      }
    } else {
      const target = await this.insertText(insertion, editor);
      if (target !== undefined) {
        return this.succeed(pasted, 'editor', target);
      }
    }
    return this.succeed(pasted, await this.copyToClipboard(text, logger));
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
            vscode.l10n.t(
              'ClipShot runs on the remote machine here, and your clipboard is not there. Paste into an editor, or install ClipShot on your own computer as well'
            )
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
    saveDirectory: string,
    config: ExtensionConfig,
    logger: Logger,
    options: ImageProcessorOptions
  ): Promise<ProcessedImage> {
    const started = Date.now();
    const image = await processor.processAndSave(
      buffer,
      saveDirectory,
      config.fileName.pattern,
      options
    );
    logger.info('Image saved', {
      path: image.relativePath,
      processingMs: Date.now() - started,
    });
    return image;
  }

  private succeed(
    images: PastedImages,
    destination: PasteDestination,
    target?: FollowedTarget
  ): PasteResult {
    const [failure] = images.failures;
    const isUndoable = target !== undefined && images.saved.length > 0;
    if (!isUndoable) {
      target?.places.dispose();
    }
    return {
      success: true,
      saved: images.saved,
      linked: images.linked,
      insertedText: images.text,
      destination,
      ...(failure !== undefined && {
        skipped: { count: images.failures.length, reason: getUserErrorMessage(failure) },
      }),
      ...(isUndoable && { trace: { ...target, text: images.text, saved: images.saved } }),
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

  /** Whether a file is in the workspace, or in the folder that stands in for it. */
  private isAtHand(file: vscode.Uri, folder: vscode.Uri | undefined): boolean {
    return (
      vscode.workspace.getWorkspaceFolder(file) !== undefined ||
      (folder !== undefined && pathInside(folder, file) !== undefined)
    );
  }

  /** Whether a file has not been moved since it was copied. */
  private async isStillThere(file: vscode.Uri): Promise<boolean> {
    try {
      await vscode.workspace.fs.stat(file);
      return true;
    } catch (error) {
      return !isFileNotFound(error);
    }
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
    folder: vscode.Uri,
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
    // A path in another format is asked for, and stays the way it is asked for
    const line = text === image.relativePath ? pathInShell(image, folder, terminal) : text;
    try {
      terminal.sendText(
        isPaste ? toTerminalPaste(image.absolutePath) : toTerminalLine(line),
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
   *
   * @returns where that was, or undefined when the text is not in the document
   */
  private async insertText(
    { text, snippet }: Insertion,
    editor?: vscode.TextEditor
  ): Promise<FollowedTarget | undefined> {
    if (!editor) {
      return undefined;
    }

    const target = follow(targetIn(editor.document, editor.selections), text);
    let isInserted = false;
    try {
      const { version } = editor.document;
      const success =
        snippet !== undefined
          ? await editor.insertSnippet(snippet, editor.selections)
          : await editor.edit((editBuilder) => {
              // Insert at all cursor positions
              for (const selection of editor.selections) {
                const indented = indentLike(editor.document, selection, text);
                if (selection.isEmpty) {
                  editBuilder.insert(selection.active, indented);
                } else {
                  editBuilder.replace(selection, indented);
                }
              }
            });

      // A read-only editor reports success as well, and stays as it was
      isInserted = success && editor.document.version !== version;
      return isInserted ? target : undefined;
    } catch {
      return undefined;
    } finally {
      if (!isInserted) {
        target.places.dispose();
      }
    }
  }

  /**
   * Do what VS Code does with the shortcut where there is no image for ClipShot
   */
  private async pasteWithoutImage(
    { surface, whenNoImage, logger }: PasteRequest,
    reason?: string
  ): Promise<PasteResult> {
    const nothing = { success: false, error: reason ?? vscode.l10n.t('No image in clipboard') };
    if (whenNoImage === 'tell') {
      return nothing;
    }
    if (reason === undefined) {
      logger.debug('No image in clipboard, falling back to standard paste');
    }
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
      return nothing;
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
