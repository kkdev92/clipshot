/**
 * Extension activation tests
 *
 * Exercises activate()/deactivate() against the vscode mock suite from
 * @kkdev92/vscode-ext-kit/testing — no extension host required.
 *
 * Each test gets a fresh module instance. `defineExtension` is single-use, the
 * way a real extension host uses it: one activation per session, and a second
 * activation after deactivation is refused. `vi.resetModules()` plus a dynamic
 * import per test is what "one session per test" looks like under Vitest — and
 * because `vscode` and the paste-handler mock are re-instantiated with the
 * extension, those are imported dynamically too, so assertions read the same
 * instances the extension saw.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createMockExtensionContext } from '@kkdev92/vscode-ext-kit/testing';

// The vscode module is mocked globally in test/setup.ts.
vi.mock('../src/keyboard/paste-handler', () => ({
  getPasteHandler: vi.fn(),
}));
vi.mock('../src/cleanup/clean-up', () => ({
  cleanUp: vi.fn(),
}));
vi.mock('../src/document/undo-paste', () => ({
  undoPaste: vi.fn(),
}));

import type * as vscodeTypes from 'vscode';
import { COMMANDS, EXTENSION_NAME } from '../src/core/constants';
import type { Logger, PasteResult } from '../src/core/types';
import type { PasteOptions } from '../src/keyboard/paste-handler';
import { fileUri } from './helpers/uri';

let vscode: typeof import('vscode');
let extension: typeof import('../src/extension');
let pasteHandler: typeof import('../src/keyboard/paste-handler');

function createContext(): vscodeTypes.ExtensionContext {
  return createMockExtensionContext(vi);
}

/**
 * Activate the extension and return the registered paste command handler.
 */
async function activateAndGetPasteCommand(): Promise<() => Promise<void>> {
  // `activate` is asynchronous in the v3 kit: hosted services start inside it.
  // Not awaiting it leaves activation racing the assertions, and racing the
  // `deactivate()` in afterEach — which rejects the in-flight start with
  // `application-stopping`.
  await extension.activate(createContext());

  const call = vi
    .mocked(vscode.commands.registerCommand)
    .mock.calls.find(([id]) => id === COMMANDS.PASTE_IMAGE);
  if (call === undefined) {
    throw new Error('paste command was not registered');
  }
  return call[1] as () => Promise<void>;
}

function stubPasteResult(result: PasteResult): void {
  vi.mocked(pasteHandler.getPasteHandler).mockReturnValue({
    handlePaste: vi.fn().mockResolvedValue(result),
  } as never);
}

/**
 * Answers for `terminal.integrated.commandsToSkipShell`.
 *
 * Activation puts the paste command on that list, which without a stub means
 * every test here writes settings and raises a toast about it. Saying the entry
 * is already there is both quiet and the state an installed extension is in
 * after its first run; the tests that care about the write pass their own list.
 */
function stubTerminalSkipList(entries: readonly string[] = [COMMANDS.PASTE_IMAGE]): {
  update: ReturnType<typeof vi.fn>;
} {
  const update = vi.fn().mockResolvedValue(undefined);
  const forOtherSections = vi.mocked(vscode.workspace.getConfiguration).getMockImplementation();
  vi.mocked(vscode.workspace.getConfiguration).mockImplementation(((section?: string) =>
    section === 'terminal.integrated'
      ? {
          get: vi.fn().mockReturnValue([...entries]),
          inspect: vi.fn().mockReturnValue({ globalValue: [...entries] }),
          update,
        }
      : forOtherSections?.(section)) as never);
  return { update };
}

/** Messages passed to a notification mock, ignoring the options argument. */
function notifiedMessages(mock: unknown): string[] {
  return vi
    .mocked(mock as (...args: unknown[]) => unknown)
    .mock.calls.map((call) => String(call[0]));
}

/** Answers one `clipshot.*` key with `value`; every other key keeps its default. */
function stubSetting(key: string, value: unknown): void {
  const otherwise = vi.mocked(vscode.workspace.getConfiguration).getMockImplementation();
  vi.mocked(vscode.workspace.getConfiguration).mockImplementation(((
    section?: string,
    scope?: vscodeTypes.ConfigurationScope
  ) => {
    const configuration = otherwise?.(section, scope);
    if (section !== 'clipshot' || configuration === undefined) {
      return configuration;
    }
    return {
      ...configuration,
      get: (name: string, fallback?: unknown) =>
        name === key ? value : configuration.get(name, fallback),
    };
  }) as never);
}

/**
 * Tells every configuration listener still subscribed that everything changed.
 *
 * The mock hands each subscription a `dispose` that detaches nothing, so a
 * listener counts as gone once its `dispose` has been called — as it would be
 * in VS Code.
 */
function fireConfigurationChange(): void {
  const event = { affectsConfiguration: () => true } as vscodeTypes.ConfigurationChangeEvent;
  const { calls, results } = vi.mocked(vscode.workspace.onDidChangeConfiguration).mock;
  calls.forEach(([listener], index) => {
    const subscription = results[index]?.value as { dispose: ReturnType<typeof vi.fn> } | undefined;
    if (subscription?.dispose.mock.calls.length === 0) {
      listener(event);
    }
  });
}

/** Messages the log channel received at `level`. */
function logged(level: 'trace' | 'debug' | 'info' | 'warn' | 'error'): string[] {
  const channel = vi.mocked(vscode.window.createOutputChannel).mock.results[0]?.value as
    | Record<string, ReturnType<typeof vi.fn> | undefined>
    | undefined;
  return channel?.[level]?.mock.calls.map((call) => String(call[0])) ?? [];
}

describe('extension', () => {
  beforeEach(async () => {
    // A fresh module registry per test: a new application, a new vscode mock
    // and a new paste-handler mock, all from the same instantiation.
    vi.resetModules();
    vscode = await import('vscode');
    extension = await import('../src/extension');
    pasteHandler = await import('../src/keyboard/paste-handler');
    stubTerminalSkipList();
  });

  afterEach(async () => {
    await extension.deactivate();
    vi.clearAllMocks();
  });

  describe('activate', () => {
    it('registers the paste image command', async () => {
      await extension.activate(createContext());

      expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
        COMMANDS.PASTE_IMAGE,
        expect.any(Function)
      );
    });

    it('logs into a LogOutputChannel named after the application', async () => {
      await extension.activate(createContext());

      // This used to be a plain channel, so that `clipshot.logLevel` was the
      // only thing filtering it. The framework logs into a LogOutputChannel
      // and does no filtering of its own, which is what gives the Output
      // panel's level dropdown and `Developer: Set Log Level` something to act
      // on — and what makes `clipshot.logLevel` a floor on top of VS Code's
      // level rather than the only one. The name is the display name now,
      // because that is what the dropdown shows.
      expect(vscode.window.createOutputChannel).toHaveBeenCalledWith(EXTENSION_NAME, {
        log: true,
      });
    });

    it('registers disposables on the extension context', async () => {
      const context = createContext();

      await extension.activate(context);

      expect(context.subscriptions.length).toBeGreaterThan(0);
    });

    it('subscribes to configuration changes', async () => {
      await extension.activate(createContext());

      expect(vscode.workspace.onDidChangeConfiguration).toHaveBeenCalled();
    });

    it('warns about the configuration at activation, and again when it changes', async () => {
      stubSetting('saveDirectory', '../outside');
      await extension.activate(createContext());
      const warnings = (): number =>
        logged('warn').filter((message) => message.includes('Configuration warning')).length;
      expect(warnings()).toBe(1);

      fireConfigurationChange();

      expect(warnings()).toBe(2);
    });

    it('stops listening for configuration changes once deactivated', async () => {
      await extension.activate(createContext());
      await extension.deactivate();
      const updates = (): number =>
        logged('info').filter((message) => message.includes('Configuration updated')).length;

      fireConfigurationChange();

      expect(updates()).toBe(0);
    });
  });

  describe('settings of a paste', () => {
    const folder = { uri: fileUri('/project'), name: 'project', index: 0 };

    /** What `clipshot.*` was read for since activation. */
    async function scopesOf(args: unknown): Promise<unknown[]> {
      stubPasteResult({ success: true });
      const pasteImage = (await activateAndGetPasteCommand()) as (args: unknown) => Promise<void>;
      vi.mocked(vscode.workspace.getConfiguration).mockClear();
      await pasteImage(args);
      const calls = vi
        .mocked(vscode.workspace.getConfiguration)
        .mock.calls.filter(([section]) => section === 'clipshot')
        .map(([, scope]) => JSON.stringify(scope));
      return [...new Set(calls)].map((scope) => JSON.parse(scope) as unknown);
    }

    beforeEach(() => {
      Object.assign(vscode.workspace, {
        workspaceFolders: [folder],
        getWorkspaceFolder: vi.fn(() => folder),
      });
      Object.assign(vscode.window, {
        activeTextEditor: {
          document: { uri: fileUri('/project/docs/a.md'), languageId: 'markdown', isUntitled: false },
        },
        activeTerminal: { state: {} },
      });
    });

    it('are the ones for the folder and the language of the document', async () => {
      expect(await scopesOf({ surface: 'editor' })).toEqual([
        { uri: JSON.parse(JSON.stringify(folder.uri)) as unknown, languageId: 'markdown' },
      ]);
    });

    it.each(['terminal', 'other'])('are the ones for the folder in the pane "%s"', async (surface) => {
      expect(await scopesOf({ surface })).toEqual([JSON.parse(JSON.stringify(folder.uri))]);
    });

    it('are read again for the document that VS Code pastes into', async () => {
      stubPasteResult({ success: true });
      const pasteImage = await activateAndGetPasteCommand();
      await pasteImage();
      const { handlePaste } = pasteHandler.getPasteHandler();
      const { configFor } = vi.mocked(handlePaste).mock.calls[0]?.[3] as PasteOptions;
      vi.mocked(vscode.workspace.getConfiguration).mockClear();

      configFor?.({
        uri: fileUri('/project/a.tex'),
        languageId: 'latex',
        isUntitled: false,
      } as vscodeTypes.TextDocument);

      expect(vi.mocked(vscode.workspace.getConfiguration).mock.calls[0]?.[1]).toMatchObject({
        languageId: 'latex',
      });
    });
  });

  describe('looking for unused images', () => {
    it('looks into the save directories of every language and of the terminal', async () => {
      const forOtherScopes = vi.mocked(vscode.workspace.getConfiguration).getMockImplementation();
      vi.mocked(vscode.workspace.getConfiguration).mockImplementation(((
        section?: string,
        scope?: { uri?: unknown; languageId?: string }
      ) => {
        const values: Record<string, unknown> =
          scope?.languageId === 'latex'
            ? { saveDirectory: 'figures' }
            : { 'terminal.saveDirectory': '.shots' };
        return section === 'clipshot'
          ? {
              get: (key: string, fallback?: unknown) => values[key] ?? fallback,
              inspect: () => ({ languageIds: ['latex'] }),
            }
          : forOtherScopes?.(section);
      }) as never);
      await extension.activate(createContext());
      const command = vi
        .mocked(vscode.commands.registerCommand)
        .mock.calls.find(([id]) => id === COMMANDS.FIND_UNUSED_IMAGES)?.[1];

      await command?.();

      const { cleanUp } = await import('../src/cleanup/clean-up');
      const [options] = vi.mocked(cleanUp).mock.calls[0]!;
      expect(options.directoriesIn(fileUri('/workspace'))).toEqual([
        '.clipshot',
        '.shots',
        'figures',
      ]);
    });
  });

  describe('terminal shortcut', () => {
    it('puts the paste command on the skip list when it is not there', async () => {
      const { update } = stubTerminalSkipList([]);

      await extension.activate(createContext());

      expect(update).toHaveBeenCalledWith(
        'commandsToSkipShell',
        [COMMANDS.PASTE_IMAGE],
        vscode.ConfigurationTarget.Global
      );
      // A write to someone's settings is not something to do quietly.
      expect(notifiedMessages(vscode.window.showInformationMessage)[0]).toContain(
        'commandsToSkipShell'
      );
    });

    it('writes nothing, and says nothing, when the entry is already there', async () => {
      const { update } = stubTerminalSkipList([COMMANDS.PASTE_IMAGE]);

      await extension.activate(createContext());

      expect(update).not.toHaveBeenCalled();
      expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
    });

    it('leaves an explicit opt-out alone', async () => {
      const { update } = stubTerminalSkipList([`-${COMMANDS.PASTE_IMAGE}`]);

      await extension.activate(createContext());

      expect(update).not.toHaveBeenCalled();
    });

    it('registers the command that asks for it by hand', async () => {
      await extension.activate(createContext());

      expect(vscode.commands.registerCommand).toHaveBeenCalledWith(
        COMMANDS.ENABLE_IN_TERMINAL,
        expect.any(Function)
      );
    });

    it('reports the outcome when run by hand, even with nothing to do', async () => {
      stubTerminalSkipList([COMMANDS.PASTE_IMAGE]);
      await extension.activate(createContext());

      const call = vi
        .mocked(vscode.commands.registerCommand)
        .mock.calls.find(([id]) => id === COMMANDS.ENABLE_IN_TERMINAL);
      await (call?.[1] as () => Promise<void>)();

      expect(notifiedMessages(vscode.window.showInformationMessage)[0]).toContain(
        'commandsToSkipShell'
      );
    });
  });

  describe('paste command', () => {
    const image = {
      uri: fileUri('/workspace/.clipshot/image_001.png'),
      absolutePath: '/workspace/.clipshot/image_001.png',
      relativePath: './.clipshot/image_001.png',
      fileName: 'image_001.png',
      format: 'png' as const,
      fileSize: 2 * 1024 * 1024,
      fingerprint: '',
      dimensions: { width: 800, height: 600 },
    };

    it('reports the saved path when the image was inserted', async () => {
      stubPasteResult({ success: true, saved: [image] });

      await (await activateAndGetPasteCommand())();

      const [message] = notifiedMessages(vscode.window.showInformationMessage);
      expect(message).toContain('./.clipshot/image_001.png');
      expect(message).toContain('800x600');
      expect(message).toContain('2.00MB');
    });

    it('tells the user to paste manually when the path went to the clipboard', async () => {
      stubPasteResult({ success: true, saved: [image], destination: 'clipboard' });

      await (await activateAndGetPasteCommand())();

      expect(notifiedMessages(vscode.window.showInformationMessage)[0]).toContain('Path copied');
    });

    it('says so when the path was typed into the terminal', async () => {
      stubPasteResult({ success: true, saved: [image], destination: 'terminal' });

      await (await activateAndGetPasteCommand())();

      expect(notifiedMessages(vscode.window.showInformationMessage)[0]).toContain(
        'typed into the terminal'
      );
    });

    // The keybinding's `when` clause is the only thing that knows where focus
    // is, and it says so through this argument. If it stopped reaching the
    // handler the extension would go back to writing into a background editor,
    // and nothing else here would notice.
    it.each([
      ['{ surface: terminal }', [{ surface: 'terminal' }], 'terminal', 'paste'],
      ['{ surface: other }', [{ surface: 'other' }], 'other', 'paste'],
      [
        'a Markdown document',
        [{ surface: 'editor', whenNoImage: 'preview' }],
        'editor',
        'preview',
      ],
      ['no arguments (Command Palette)', [], 'editor', 'paste'],
      ['an argument it does not understand', [{ surface: 'sidebar' }], 'editor', 'paste'],
      ['a non-object argument', ['terminal'], 'editor', 'paste'],
      ['null', [null], 'editor', 'paste'],
    ])('passes the surface through for %s', async (_label, args, surface, whenNoImage) => {
      const handlePaste = vi.fn().mockResolvedValue({ success: true, saved: [image] });
      vi.mocked(pasteHandler.getPasteHandler).mockReturnValue({ handlePaste } as never);

      const command = (await activateAndGetPasteCommand()) as (
        ...args: readonly unknown[]
      ) => Promise<void>;
      await command(...args);

      expect(handlePaste).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        surface,
        expect.objectContaining({ whenNoImage })
      );
    });

    describe('from a menu', () => {
      async function pasteFromMenu(argument: unknown): Promise<unknown[]> {
        const handlePaste = vi.fn().mockResolvedValue({ success: true, saved: [image] });
        vi.mocked(pasteHandler.getPasteHandler).mockReturnValue({ handlePaste } as never);
        const command = (await activateAndGetPasteCommand()) as (
          argument: unknown
        ) => Promise<void>;
        await command(argument);
        return handlePaste.mock.calls[0]!.slice(2);
      }

      afterEach(() => {
        Object.assign(vscode.window, { terminals: [], activeTerminal: undefined });
      });

      it('pastes into the terminal that the menu was opened in', async () => {
        const [one, other] = [{ name: 'one' }, { name: 'other' }];
        Object.assign(vscode.window, { terminals: [one, other], activeTerminal: one });

        expect(await pasteFromMenu(other)).toEqual([
          'terminal',
          expect.objectContaining({ whenNoImage: 'tell', terminal: other }),
        ]);
      });

      it('pastes into the document that the menu was opened in', async () => {
        expect(await pasteFromMenu(fileUri('/workspace/notes.md'))).toEqual([
          'editor',
          expect.objectContaining({ whenNoImage: 'tell' }),
        ]);
      });
    });

    // A notification for a second of work covers a corner of the window, and
    // the one with the result comes right after it.
    it('shows in the status bar that a clipboard tool is running', async () => {
      vi.mocked(pasteHandler.getPasteHandler).mockReturnValue({
        handlePaste: vi.fn(
          (_config: unknown, _logger: unknown, _surface: unknown, options: PasteOptions) =>
            options.withProgress!('Reading clipboard...', () =>
              Promise.resolve({ success: true, saved: [image] })
            )
        ),
      } as never);

      await (await activateAndGetPasteCommand())();

      expect(vscode.window.withProgress).toHaveBeenCalledWith(
        expect.objectContaining({ location: vscode.ProgressLocation.Window }),
        expect.any(Function)
      );
      expect(notifiedMessages(vscode.window.showInformationMessage)).toHaveLength(1);
    });

    it('says which of several files could not be pasted, next to the ones that were', async () => {
      stubPasteResult({
        success: true,
        saved: [image],
        skipped: { count: 1, reason: 'Image is too large (12.0MB)' },
      });

      await (await activateAndGetPasteCommand())();

      expect(notifiedMessages(vscode.window.showInformationMessage)).toHaveLength(1);
      expect(notifiedMessages(vscode.window.showWarningMessage)).toEqual([
        expect.stringContaining('1 not pasted: Image is too large (12.0MB)'),
      ]);
    });

    it.each(['editor', 'terminal', 'clipboard'] as const)(
      'shows a save directory written as a link as text, for a path that went to the %s',
      async (destination) => {
        const written = '[here](command:workbench.action.quickOpen)';
        stubPasteResult({
          success: true,
          saved: [{ ...image, relativePath: `./${written}/image_001.png` }],
          destination,
        });

        await (await activateAndGetPasteCommand())();

        const [message] = notifiedMessages(vscode.window.showInformationMessage);
        // VS Code reads a link where the two brackets touch.
        expect(message).not.toContain('](');
        expect(message?.replaceAll('\u200B', '')).toContain(written);
      }
    );

    it('shows an error that holds a link as text', async () => {
      stubPasteResult({ success: false, error: 'No such folder: [here](command:workbench.action.quickOpen)' });

      await (await activateAndGetPasteCommand())();

      const [message] = notifiedMessages(vscode.window.showErrorMessage);
      expect(message).not.toContain('](');
      expect(message?.replaceAll('\u200B', '')).toContain('[here](command:workbench.action.quickOpen)');
    });

    it('surfaces a failure as an error notification', async () => {
      stubPasteResult({ success: false, error: 'No image in clipboard' });

      await (await activateAndGetPasteCommand())();

      expect(notifiedMessages(vscode.window.showErrorMessage)[0]).toContain(
        'No image in clipboard'
      );
    });

    it('stays silent when a failure carries no message', async () => {
      stubPasteResult({ success: false });

      await (await activateAndGetPasteCommand())();

      expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
      expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
    });

    it('stays silent on success without an image', async () => {
      stubPasteResult({ success: true });

      await (await activateAndGetPasteCommand())();

      expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
      expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
    });

    it('resolves without waiting for the notification to be dismissed', async () => {
      // VS Code resolves a notification's thenable when the toast is
      // *dismissed*, so awaiting one bound this command to the user closing a
      // popup. The end-to-end suite, where nobody closes anything, sat through
      // two 60-second timeouts because of it.
      //
      // A notification that never settles stands in for that: the command has
      // to come back anyway.
      stubPasteResult({ success: true, saved: [image] });
      vi.mocked(vscode.window.showInformationMessage).mockReturnValue(
        new Promise(() => undefined) as never
      );

      const command = await activateAndGetPasteCommand();
      const outcome = await Promise.race([
        command().then(() => 'returned'),
        new Promise((resolve) => setTimeout(() => resolve('still waiting'), 500)),
      ]);

      expect(outcome).toBe('returned');
      expect(vscode.window.showInformationMessage).toHaveBeenCalled();
    });

    describe('that saved an image for a document', () => {
      const places = { dispose: vi.fn() };
      const trace = {
        document: fileUri('/workspace/a.md'),
        text: '![image_001.png](./.clipshot/image_001.png)',
        replaced: [''],
        places: places as never,
        saved: [image],
      };
      let undoPaste: ReturnType<typeof vi.fn<typeof import('../src/document/undo-paste').undoPaste>>;

      /** Paste, and press the button with this title when the notification has one. */
      async function pasteAndPress(title: string): Promise<void> {
        stubPasteResult({ success: true, saved: [image], destination: 'editor', trace });
        vi.mocked(vscode.window.showInformationMessage).mockImplementation(((
          _message: string,
          _options: unknown,
          ...items: readonly { readonly title: string }[]
        ) => Promise.resolve(items.find((item) => item.title === title))) as never);
        await (await activateAndGetPasteCommand())();
        await new Promise((resolve) => setImmediate(resolve));
      }

      beforeEach(async () => {
        undoPaste = vi.mocked((await import('../src/document/undo-paste')).undoPaste);
        undoPaste.mockResolvedValue(undefined);
        places.dispose.mockClear();
      });

      it('follows the text for as long as it can be taken back', async () => {
        vi.mocked(vscode.workspace.getConfiguration).mockClear();
        undoPaste.mockImplementation(() => {
          expect(places.dispose).not.toHaveBeenCalled();
          return Promise.resolve(undefined);
        });

        await pasteAndPress('Undo');
        expect(places.dispose).toHaveBeenCalledTimes(1);

        await pasteAndPress('something else');
        expect(places.dispose).toHaveBeenCalledTimes(2);
      });

      it('offers to take it back', async () => {
        await pasteAndPress('Undo');

        expect(undoPaste).toHaveBeenCalledWith(trace, expect.any(Function));
        expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
      });

      it('leaves it alone when the notification is closed', async () => {
        await pasteAndPress('something else');

        expect(notifiedMessages(vscode.window.showInformationMessage)[0]).toContain('Image saved');
        expect(undoPaste).not.toHaveBeenCalled();
      });

      it('says what could not be taken back', async () => {
        undoPaste.mockResolvedValue('./.clipshot/image_001.png was kept');

        await pasteAndPress('Undo');

        expect(notifiedMessages(vscode.window.showWarningMessage)).toEqual([
          './.clipshot/image_001.png was kept',
        ]);
      });

      it('asks with buttons that say what they do', async () => {
        const answers: boolean[] = [];
        undoPaste.mockImplementation(async (_trace, ask) => {
          answers.push(await ask('Delete it?', 'Delete'));
          return undefined;
        });
        vi.mocked(vscode.window.showWarningMessage).mockImplementation(((
          _message: string,
          _options: unknown,
          ...items: readonly { readonly title: string }[]
        ) => {
          expect(items.map((item) => item.title)).toEqual(['Delete', 'Keep']);
          return Promise.resolve(items[0]);
        }) as never);

        await pasteAndPress('Undo');

        expect(answers).toEqual([true]);
      });

      it('reports an undo that fails, which nobody waits for', async () => {
        undoPaste.mockRejectedValue(new Error('the disk is gone'));

        await pasteAndPress('Undo');

        expect(notifiedMessages(vscode.window.showErrorMessage)).toEqual([
          'The paste could not be undone: the disk is gone',
        ]);
        expect(logged('error')).toEqual([expect.stringContaining('the disk is gone')]);
      });
    });

    it('does not leave a failed notification as an unhandled rejection', async () => {
      // Not awaiting is only half of it. A floating rejection takes the whole
      // run down with a non-zero exit while every test still reports as passed.
      stubPasteResult({ success: false, error: 'No image in clipboard' });
      vi.mocked(vscode.window.showErrorMessage).mockRejectedValue(new Error('notification gone'));

      const rejections: unknown[] = [];
      const record = (reason: unknown): void => void rejections.push(reason);
      process.on('unhandledRejection', record);
      try {
        await (await activateAndGetPasteCommand())();
        // One turn of the loop is where an unhandled rejection would surface.
        await new Promise((resolve) => setImmediate(resolve));
      } finally {
        process.off('unhandledRejection', record);
      }

      expect(rejections).toEqual([]);
    });
  });

  describe('clipshot.logLevel', () => {
    /** A paste that logs one entry at each level through the logger it is handed. */
    function stubLoggingPaste(): void {
      vi.mocked(pasteHandler.getPasteHandler).mockReturnValue({
        handlePaste: vi.fn((_config: unknown, logger: Logger) => {
          logger.trace('probe');
          logger.debug('probe');
          logger.info('probe');
          logger.warn('probe');
          logger.error('probe');
          return Promise.resolve({ success: true });
        }),
      } as never);
    }

    /** The levels at which the probe reached the log channel. */
    function levelsLogged(): string[] {
      return (['trace', 'debug', 'info', 'warn', 'error'] as const).filter((level) =>
        logged(level).some((message) => message.includes('probe'))
      );
    }

    it('passes on only what is at or above the level set', async () => {
      stubSetting('logLevel', 'warn');
      stubLoggingPaste();
      const paste = await activateAndGetPasteCommand();

      await paste();

      expect(levelsLogged()).toEqual(['warn', 'error']);
    });

    it('passes on nothing when silent', async () => {
      stubSetting('logLevel', 'silent');
      stubLoggingPaste();
      const paste = await activateAndGetPasteCommand();

      await paste();

      expect(levelsLogged()).toEqual([]);
    });
  });

  describe('deactivate', () => {
    it('completes without throwing when the extension was activated', async () => {
      await extension.activate(createContext());

      await expect(extension.deactivate()).resolves.toBeUndefined();
    });

    it('completes without throwing when activate was never called', async () => {
      await expect(extension.deactivate()).resolves.toBeUndefined();
    });
  });
});
