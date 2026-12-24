/**
 * Extension entry point.
 *
 * The whole of what this extension contributes is declared here as one module
 * — two commands, a settings block and three hosted services — and compiled
 * into a plan before VS Code is touched. `defineExtension` runs it; nothing in this
 * file registers or disposes anything by hand.
 *
 * The work itself is unchanged. Clipboard access, image processing and path
 * safety live where they always did; this file is only how they are reached.
 */

import {
  Notifications,
  defineCommandContract,
  defineExtension,
  defineModule,
  filterLogger,
  plainText,
  type OperationContext,
  type Validator,
} from '@kkdev92/vscode-ext-kit';

import { Settings, loadConfiguration } from './config/schema';
import { validateConfiguration } from './config/validators';
import { COMMANDS, EXTENSION_NAME } from './core/constants';
import { disposeGlobalClipboardManager } from './clipboard/clipboard-manager';
import { getPasteHandler } from './keyboard/paste-handler';
import { describeSkipShellOutcome, ensureSkipShellEntry } from './terminal/skip-shell';
import { describePaste } from './core/paste-message';
import { disposeGlobalTempFileManager } from './security/temp-file-manager';
import type {
  ExtensionConfig,
  Logger,
  NoImageAction,
  NotificationLevel,
  PasteSurface,
} from './core/types';

/** What a keybinding may tell the paste command. */
export interface PasteImageArgs {
  /** Which pane the shortcut was pressed in. */
  readonly surface: PasteSurface;
  /** What the shortcut does in an editor when there is no image to paste. */
  readonly whenNoImage: NoImageAction;
}

/**
 * Normalises whatever a caller passed.
 *
 * Never fails. The framework turns a rejected argument into a thrown command,
 * and there is nothing here worth failing a paste over: the manifest's
 * keybindings each supply what holds where they apply, the Command Palette
 * supplies nothing, and anything else is a caller this extension did not
 * write. Whatever is not said means a paste into the editor.
 */
const pasteImageArgs: Validator<readonly [PasteImageArgs]> = {
  validate: (value: unknown) => {
    const first = value instanceof Array ? (value as readonly unknown[])[0] : undefined;
    const { surface, whenNoImage } =
      typeof first === 'object' && first !== null
        ? (first as { readonly surface?: unknown; readonly whenNoImage?: unknown })
        : {};
    return {
      ok: true,
      value: [
        {
          surface: surface === 'terminal' || surface === 'other' ? surface : 'editor',
          whenNoImage: whenNoImage === 'preview' ? 'preview' : 'paste',
        },
      ],
    };
  },
};

/**
 * The paste command.
 *
 * The result is a file and an edit rather than a value a caller reads, so there
 * is none. The argument exists because VS Code has no runtime API for focus:
 * `window.activeTextEditor` names the last edited editor whether or not it has
 * focus, so what has it can only be answered by the keybinding's own `when`
 * clause, which answers it by passing this.
 */
export const PasteImage = defineCommandContract<readonly [PasteImageArgs], void>(
  { id: COMMANDS.PASTE_IMAGE },
  { args: pasteImageArgs }
);

/**
 * The terminal registration, as something a user can run.
 *
 * It is the same work activation does, exposed because the automatic pass is
 * skippable: a user who turned `clipshot.terminal.registerShortcut` off, or
 * whose settings could not be written the first time, needs a way to ask for it
 * without hunting through settings.json.
 */
export const EnableInTerminal = defineCommandContract<readonly [], void>({
  id: COMMANDS.ENABLE_IN_TERMINAL,
});

/** Logs every configuration problem as a warning, without refusing to run. */
function warnAboutConfig(config: ExtensionConfig, logger: Logger): void {
  const result = validateConfiguration(config);
  if (!result.valid) {
    for (const error of result.errors) {
      logger.warn('Configuration warning', { issue: error });
    }
  }
}

/** Whether a notification of this kind should be shown at all. */
function wants(level: NotificationLevel, kind: 'success' | 'error'): boolean {
  return kind === 'success' ? level === 'all' : level !== 'none';
}

/**
 * Shows a notification without waiting for it.
 *
 * VS Code resolves a notification's thenable when the toast is *dismissed*, not
 * when it appears. Awaiting one therefore binds the paste command's own promise
 * to the user closing a popup — `executeCommand('clipshot.pasteImage')` would
 * not resolve until then. The end-to-end suite, where nobody dismisses
 * anything, timed out on exactly that.
 *
 * Nothing here reads which button was pressed, so there is nothing to wait for.
 */
const UNATTENDED = { wait: false } as const;

export const clipshot = defineModule('clipshot', (module): undefined => {
  module.settings.add(Settings);

  module.commands.handle(PasteImage, {
    inject: { settings: Settings.token },
    execute: async (context: OperationContext, [args], { settings }): Promise<void> => {
      // Read per invocation rather than held from activation: a setting the
      // user changed a moment ago should apply to this paste, and the accessor
      // is what makes that free.
      const config = loadConfiguration(settings);
      // clipshot.logLevel is a floor on top of the channel's own level: VS Code
      // owns that level, and an extension cannot raise it.
      const logger = filterLogger(context.logger, config.logLevel);

      const result = await getPasteHandler().handlePaste(config, logger, args.surface, {
        whenNoImage: args.whenNoImage,
        // In the status bar: a notification for a second of work covers a
        // corner of the window, and the one with the result comes right after
        withProgress: (message, work) =>
          context.progress.run(
            { title: EXTENSION_NAME, location: 'window', cancellable: false },
            (progress) => {
              progress.report({ message });
              return work();
            }
          ),
      });

      if (result.success) {
        const message = describePaste(result);
        if (message !== undefined && wants(config.notifications.level, 'success')) {
          context.notify.info(plainText(message), UNATTENDED);
        }
        if (result.skipped !== undefined && wants(config.notifications.level, 'error')) {
          const { count, reason } = result.skipped;
          context.notify.warn(plainText(`${String(count)} not pasted: ${reason}`), UNATTENDED);
        }
        return;
      }

      if (
        result.error !== undefined &&
        result.error !== '' &&
        wants(config.notifications.level, 'error')
      ) {
        context.notify.error(plainText(`Paste failed: ${result.error}`), UNATTENDED);
      }
    },
  });

  module.commands.handle(EnableInTerminal, {
    inject: { settings: Settings.token },
    execute: async (context: OperationContext, _args, { settings }): Promise<void> => {
      const config = loadConfiguration(settings);
      const logger = filterLogger(context.logger, config.logLevel);
      const outcome = await ensureSkipShellEntry(COMMANDS.PASTE_IMAGE, logger);
      const message = describeSkipShellOutcome(outcome);
      // Run by hand, so the result is reported whatever it is and whatever the
      // notification level says: someone who asked the question is owed the
      // answer, including the two answers that are not "done".
      if (outcome === 'failed' || outcome === 'opted-out') {
        context.notify.warn(message, UNATTENDED);
      } else {
        context.notify.info(message, UNATTENDED);
      }
    },
  });

  // Configuration is read where it is used, so nothing here caches it. What
  // this service exists for is the one effect a change has outside a paste:
  // the warnings.
  module.hostedServices.add({
    id: 'clipshot.configuration',
    inject: { settings: Settings.token },
    start: (context, { settings }) => {
      const apply = (): void => {
        const config = loadConfiguration(settings);
        warnAboutConfig(config, filterLogger(context.logger, config.logLevel));
      };
      apply();
      // `onDidChange` fires for the section as a whole. Every key here feeds
      // the warnings, so there is nothing to filter on — `watch` per key would
      // be sixteen subscriptions doing one job.
      context.resources.own(
        settings.onDidChange(() => {
          context.logger.info('Configuration updated');
          apply();
        })
      );
    },
  });

  // Ctrl+Shift+V does not reach an extension while the integrated terminal has
  // focus unless the command is on VS Code's skip list, and VS Code has no
  // contribution point for that list — the reasoning, and why this only started
  // mattering, is in src/terminal/skip-shell.ts. Activation is where the write
  // belongs: it is the last moment before a user reaches for the shortcut.
  module.hostedServices.add({
    id: 'clipshot.terminalShortcut',
    inject: { settings: Settings.token, notifications: Notifications },
    start: async (context, { settings, notifications }) => {
      // Settled once the list has an answer in it. 'failed' is the one outcome
      // left unsettled: a settings.json that could not be written now may be
      // writable later, and a change event is a reasonable moment to retry.
      let settled = false;
      const apply = async (): Promise<void> => {
        const config = loadConfiguration(settings);
        if (settled || !config.terminal.registerShortcut) {
          return;
        }
        const logger = filterLogger(context.logger, config.logLevel);
        const outcome = await ensureSkipShellEntry(COMMANDS.PASTE_IMAGE, logger);
        settled = outcome !== 'failed';
        if (outcome === 'added' && wants(config.notifications.level, 'success')) {
          // Writing to a user's settings without telling them is the worse
          // trade. It fires once in the life of an installation.
          notifications.info(describeSkipShellOutcome(outcome), UNATTENDED);
        }
      };
      await apply();
      // Stopped while that ran: a subscription made now would outlive the stop.
      if (context.signal.aborted) {
        return;
      }
      // Turning the setting on is a request, not a preference to note for next
      // time, so it is acted on when it happens rather than at the next start.
      context.resources.own(
        settings.onDidChange(() => {
          void apply();
        })
      );
    },
  });

  // The clipboard manager holds a native handle and the temp file manager owns
  // files on disk; both are torn down asynchronously. That is the whole reason
  // this is a hosted service rather than a disposable: VS Code does not await
  // an async `dispose()`, and a hosted service's `stop` is awaited.
  module.hostedServices.add({
    id: 'clipshot.resources',
    start: () => undefined,
    stop: async () => {
      await disposeGlobalClipboardManager();
      await disposeGlobalTempFileManager();
    },
  });

  return undefined;
});

export const app = defineExtension({
  name: EXTENSION_NAME,
  modules: [clipshot],
});

export const activate = app.activate;
export const deactivate = app.deactivate;
