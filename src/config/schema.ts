/**
 * Schema-driven configuration for ClipShot
 *
 * Mirrors package.json's contributes.configuration one-to-one, so the keys,
 * their types and their defaults are declared once. `assertManifestMatches`
 * in the test suite is what keeps the two halves honest.
 *
 * Numeric ranges are deliberately NOT declared here: a schema violation falls
 * back to the default value, whereas sanitizeConfiguration() clamps the value
 * into range, which stays closer to what the user asked for (e.g. a
 * jpegQuality of 200 becomes 100, not 80). Range checking therefore remains
 * the job of the validators module.
 *
 * Dotted keys are the ones package.json declares. VS Code resolves them
 * against the section, so `read().values['fileName.pattern']` reads
 * `clipshot.fileName.pattern`.
 */

import {
  defineSettings,
  setting,
  type SettingsScope,
} from '@kkdev92/vscode-ext-kit';

import { CONFIG_PREFIX, DEFAULTS } from '../core/constants';
import { sanitizeConfiguration } from './validators';
import type { ExtensionConfig } from '../core/types';

/**
 * Where a setting can be made: for the user, a workspace or a folder of it, and
 * for a language in each of them
 *
 * That is for what an image becomes. It holds for the others as well, because
 * all of them are read for the document of the paste, and VS Code reports a
 * read for a document of a setting that only a window can have.
 */
const scope = 'language-overridable';

/** Every `clipshot.*` setting, and the token its accessor is injected under. */
export const Settings = defineSettings({
  section: CONFIG_PREFIX,
  values: {
    enabled: setting.boolean({ default: DEFAULTS.ENABLED, scope }),
    logLevel: setting.enum({
      values: ['trace', 'debug', 'info', 'warn', 'error', 'silent'],
      default: DEFAULTS.LOG_LEVEL,
      scope,
    }),
    saveDirectory: setting.string({ default: DEFAULTS.SAVE_DIRECTORY, scope }),
    'fileName.pattern': setting.string({ default: DEFAULTS.FILE_NAME_PATTERN, scope }),
    'fileName.sequenceDigits': setting.integer({ default: DEFAULTS.SEQUENCE_DIGITS, scope }),
    'output.format': setting.enum({
      values: ['png', 'jpeg', 'webp'],
      default: DEFAULTS.OUTPUT_FORMAT,
      scope,
    }),
    'output.jpegQuality': setting.integer({ default: DEFAULTS.JPEG_QUALITY, scope }),
    'output.webpQuality': setting.integer({ default: DEFAULTS.WEBP_QUALITY, scope }),
    'output.webpLossless': setting.boolean({ default: DEFAULTS.WEBP_LOSSLESS, scope }),
    'output.pngPalette': setting.boolean({ default: DEFAULTS.PNG_PALETTE, scope }),
    'resize.mode': setting.enum({ values: ['off', 'fit'], default: DEFAULTS.RESIZE_MODE, scope }),
    // Clearable, but with a real default: `null` means "no bound", and the
    // manifest still ships 1200.
    'resize.maxWidth': setting.nullable(setting.integer({ default: 1200, scope })),
    'resize.maxHeight': setting.nullable(setting.integer({ default: 1200, scope })),
    // Unset until chosen: null is the default, and the manifest has to declare
    // it in the type before VS Code will accept that.
    'resize.preset': setting.nullable(
      setting.enum({
        values: ['ai-optimized', 'compact', 'standard', 'detail'],
        default: 'standard',
        scope,
      }),
      { default: DEFAULTS.RESIZE_PRESET }
    ),
    'insert.format': setting.enum({
      values: [
        'auto',
        'path',
        'markdown',
        'html',
        'asciidoc',
        'restructuredtext',
        'latex',
        'typst',
      ],
      default: DEFAULTS.INSERT_FORMAT,
      scope,
    }),
    // Empty for none, and not `null`: the settings page has no field for a text
    // that can be `null`
    'insert.template': setting.string({ default: DEFAULTS.INSERT_TEMPLATE, scope }),
    'insert.altSource': setting.enum({
      values: ['filename', 'literal'],
      default: DEFAULTS.ALT_SOURCE,
      scope,
    }),
    'insert.altLiteral': setting.string({ default: DEFAULTS.ALT_LITERAL, scope }),
    'insert.selectAlt': setting.boolean({ default: DEFAULTS.SELECT_ALT, scope }),
    'limits.maxFileSizeMB': setting.integer({ default: DEFAULTS.MAX_FILE_SIZE_MB, scope }),
    'notifications.level': setting.enum({
      values: ['all', 'errors', 'none'],
      default: DEFAULTS.NOTIFICATION_LEVEL,
      scope,
    }),
    'terminal.registerShortcut': setting.boolean({
      default: DEFAULTS.TERMINAL_REGISTER_SHORTCUT,
      scope,
    }),
    'terminal.target': setting.enum({
      values: ['terminal', 'clipboard'],
      default: DEFAULTS.TERMINAL_TARGET,
      scope,
    }),
    'terminal.delivery': setting.enum({
      values: ['auto', 'type', 'paste'],
      default: DEFAULTS.TERMINAL_DELIVERY,
      scope,
    }),
    // Empty for the one above, for the same reason
    'terminal.saveDirectory': setting.string({ default: DEFAULTS.TERMINAL_SAVE_DIRECTORY, scope }),
  },
});

/**
 * Reads every setting into the one nested object the rest of the extension
 * works with.
 *
 * Flat-to-nested is a shape change, not a policy: the manifest is flat because
 * VS Code's settings editor is, and the code is nested because that is how the
 * paste pipeline reads. Values arrive already validated (an invalid one having
 * fallen back to its default) and are then clamped into their documented
 * ranges.
 *
 * @param settings - The accessor of the settings
 * @param scope - The file and the language to read them for. Without one, what
 *   counts is what is set for the window
 *
 * @example
 * ```ts
 * const current = loadConfiguration(settings);
 * ```
 */
export function loadConfiguration(
  settings: {
    read(scope?: SettingsScope): { readonly values: Readonly<Record<string, unknown>> };
  },
  scope?: SettingsScope
): ExtensionConfig {
  const v = settings.read(scope).values as {
    enabled: boolean;
    logLevel: ExtensionConfig['logLevel'];
    saveDirectory: string;
    'fileName.pattern': string;
    'fileName.sequenceDigits': number;
    'output.format': ExtensionConfig['output']['format'];
    'output.jpegQuality': number;
    'output.webpQuality': number;
    'output.webpLossless': boolean;
    'output.pngPalette': boolean;
    'resize.mode': ExtensionConfig['resize']['mode'];
    'resize.maxWidth': number | null;
    'resize.maxHeight': number | null;
    'resize.preset': ExtensionConfig['resize']['preset'];
    'insert.format': ExtensionConfig['insert']['format'];
    'insert.template': string;
    'insert.altSource': ExtensionConfig['insert']['altSource'];
    'insert.altLiteral': string;
    'insert.selectAlt': boolean;
    'limits.maxFileSizeMB': number;
    'notifications.level': ExtensionConfig['notifications']['level'];
    'terminal.registerShortcut': boolean;
    'terminal.target': ExtensionConfig['terminal']['target'];
    'terminal.delivery': ExtensionConfig['terminal']['delivery'];
    'terminal.saveDirectory': string;
  };

  const raw: ExtensionConfig = {
    enabled: v.enabled,
    logLevel: v.logLevel,
    saveDirectory: v.saveDirectory,
    fileName: {
      pattern: v['fileName.pattern'],
      sequenceDigits: v['fileName.sequenceDigits'],
    },
    output: {
      format: v['output.format'],
      jpegQuality: v['output.jpegQuality'],
      webpQuality: v['output.webpQuality'],
      webpLossless: v['output.webpLossless'],
      pngPalette: v['output.pngPalette'],
    },
    resize: {
      mode: v['resize.mode'],
      maxWidth: v['resize.maxWidth'],
      maxHeight: v['resize.maxHeight'],
      preset: v['resize.preset'],
    },
    insert: {
      format: v['insert.format'],
      template: v['insert.template'],
      altSource: v['insert.altSource'],
      altLiteral: v['insert.altLiteral'],
      selectAlt: v['insert.selectAlt'],
    },
    limits: {
      maxFileSizeMB: v['limits.maxFileSizeMB'],
    },
    notifications: {
      level: v['notifications.level'],
    },
    terminal: {
      registerShortcut: v['terminal.registerShortcut'],
      target: v['terminal.target'],
      delivery: v['terminal.delivery'],
      saveDirectory: v['terminal.saveDirectory'],
    },
  };

  return { ...raw, ...sanitizeConfiguration(raw) } as ExtensionConfig;
}

/**
 * Every directory that images can be saved in, with its variables
 *
 * @param settings - The accessor of the settings
 * @param folder - The workspace folder that the directories are in
 */
export function saveDirectoriesIn(
  settings: Parameters<typeof loadConfiguration>[0] & {
    inspect(
      key: 'saveDirectory',
      scope: SettingsScope
    ): { readonly languageIds?: readonly string[] | undefined } | undefined;
  },
  folder: NonNullable<SettingsScope['resource']>
): readonly string[] {
  // VS Code names the languages that the setting has a value of its own for
  const { languageIds = [] } = settings.inspect('saveDirectory', { resource: folder }) ?? {};
  return [undefined, ...languageIds].flatMap((languageId) => {
    const { saveDirectory, terminal } = loadConfiguration(settings, {
      resource: folder,
      languageId,
    });
    return terminal.saveDirectory === null
      ? [saveDirectory]
      : [saveDirectory, terminal.saveDirectory];
  });
}
