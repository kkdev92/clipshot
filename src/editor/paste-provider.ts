/**
 * Pasting into an editor through VS Code's own paste
 *
 * `env.clipboard` gives an extension text and nothing else. An image is only
 * handed over in the middle of a paste, to a provider that turns what is on
 * the clipboard into the text to insert. So the shortcut asks VS Code to
 * paste, says which provider it wants, and is that provider.
 *
 * No clipboard tool has to start for this, which is most of the time a paste
 * used to take. And VS Code decides where the text goes: into the editor that
 * has the cursor, whatever an extension takes for the active one.
 */

import * as vscode from 'vscode';
import { withTimeout } from '@kkdev92/vscode-ext-kit';
import { EXTENSION_ID, VSCODE_COMMANDS } from '../core/constants';
import { toErrorFields } from '../core/errors';
import type { Logger } from '../core/types';
import type { Insertion } from '../document/insert-text';

/** What VS Code hands over in the middle of a paste. */
export interface Handover {
  /** The document with the cursor in it. */
  readonly document: vscode.TextDocument;
  /** What is selected in it, or where the cursors are. */
  readonly ranges: readonly vscode.Range[];
  readonly clipboard: vscode.DataTransfer;
}

/** A paste that had something to insert. */
export interface PastedText<Answer> {
  /** VS Code calls a paste off when the text or the cursor moves meanwhile. */
  readonly kind: 'inserted' | 'called-off';
  readonly document: vscode.TextDocument;
  readonly answer: Answer;
}

/** How a paste of VS Code ended. */
export type EditorPasteOutcome<Answer> = { readonly kind: 'nothing' } | PastedText<Answer>;

/**
 * Whatever a clipboard can hold
 *
 * A paste nobody has an edit for ends in a message at the cursor, so text has
 * to come here too, to be turned down. The last one stands for all of them; the
 * others are the ones the documentation names.
 */
const PASTE_TYPES = ['image/*', 'files', 'text/plain', 'text/uri-list', '*/*'];

/**
 * Every document, and ahead of the other providers
 *
 * A pattern that fits counts as much as the name of the language does. With
 * '*' alone, the provider VS Code has for Markdown would go first in a late
 * paste, and copy the image next to the document.
 */
const EVERY_DOCUMENT: vscode.DocumentSelector = [{ pattern: '**' }, '*'];

/** How long to wait for a late paste before looking for another way. */
const LATE_PASTE_MS = 150;

/** How long to wait for it when the other way is to paste the same text. */
const LATE_TEXT_MS = 1000;

/** How long a paste that is no longer wanted is kept out of the document. */
const STRAY_PASTE_MS = 3000;

/** How long VS Code can take to insert the text of a paste nobody waits for. */
const LATE_EDIT_MS = 2000;

/** What VS Code asked for. */
interface Ask<Answer> {
  readonly document: vscode.TextDocument;
  readonly answer: Promise<Answer | undefined>;
  /** The command was over by then, so nothing tells when the paste is. */
  readonly isLate: boolean;
}

/**
 * Whether VS Code asks for the text of a paste however late that comes
 *
 * With this setting off it does so only while its command is running. A paste
 * that comes later is out of reach then, and puts the name of the image file
 * into the document.
 */
export function canPasteThroughEditor(document: vscode.TextDocument | undefined): boolean {
  return vscode.workspace.getConfiguration('editor', document).get('pasteAs.enabled') !== false;
}

/**
 * One paste into the editor that has the cursor
 *
 * The provider exists for this one paste. If it was there all the time, VS
 * Code would ask it on every ordinary paste of text as well, and wait for the
 * answer.
 *
 * The paste can be late. The command of VS Code asks the main process for it,
 * and is over when that has answered; the paste itself takes another way to
 * the window, and on a busy machine that is the slower one. VS Code has
 * forgotten by then who asked, and makes an ordinary paste of it. So whoever
 * pastes in its place keeps this open, or the image is there twice.
 */
export class EditorPaste<Answer extends Insertion> implements vscode.Disposable {
  private readonly kind = vscode.DocumentDropOrPasteEditKind.Empty.append(EXTENSION_ID, 'image');
  private readonly registrations: vscode.Disposable[];
  private onAsked!: () => void;
  private readonly asking = new Promise<void>((resolve) => (this.onAsked = resolve));
  private onInserted!: () => void;
  private readonly insertion = new Promise<void>((resolve) => (this.onInserted = resolve));

  private asked: Ask<Answer> | undefined;
  private expected: { readonly document: vscode.TextDocument; readonly line: string } | undefined;
  private isInserted = false;
  /** Whether a paste that has not come yet can still do so. */
  private canCome = vscode.window.activeTextEditor !== undefined;
  /** The clipboard held no text, so a paste that brings one is another paste. */
  private isWithoutText = false;
  /** The image comes from somewhere else. */
  private isReplaced = false;
  /**
   * The pastes that have not come and are not wanted any more, in their order,
   * each as the time until which it is kept out
   *
   * There was no text with any of them: a paste with one is waited for, or
   * takes its place.
   */
  private strays: readonly number[];
  /** Whoever pasted is done, and only keeps out what still comes. */
  private isReleased = false;

  /**
   * @param answerWith - Turns the clipboard into the text to insert. VS Code
   *   shows that a paste is running until it is done
   * @param previous - The paste before this one, which can still come. It comes
   *   first then, into whichever editor has the cursor by now
   */
  constructor(
    private readonly answerWith: (handover: Handover) => Promise<Answer | undefined>,
    private readonly logger: Logger,
    previous?: EditorPaste<Answer>
  ) {
    // Both would be asked about whatever comes, and only one can answer
    this.strays = previous?.strays ?? [];
    previous?.dispose();
    this.registrations = [
      vscode.languages.registerDocumentPasteEditProvider(
        EVERY_DOCUMENT,
        {
          provideDocumentPasteEdits: (document, ranges, clipboard, context) =>
            this.provide(
              { document, ranges, clipboard },
              context.triggerKind !== vscode.DocumentPasteTriggerKind.PasteAs
            ),
        },
        { providedPasteEditKinds: [this.kind], pasteMimeTypes: PASTE_TYPES }
      ),
      // The command says nothing about whether the text went in
      vscode.workspace.onDidChangeTextDocument((event) => this.watch(event)),
    ];
  }

  /**
   * Asks VS Code to paste
   *
   * @returns how that ended, or undefined when VS Code has not asked for the
   *   text: no editor has the cursor, it is read-only, or the paste is late
   */
  async run(): Promise<EditorPasteOutcome<Answer> | undefined> {
    try {
      // Comes back once the text is in the document. Before VS Code 1.147 it
      // came back at once, which is why older ones are not supported.
      await vscode.commands.executeCommand(VSCODE_COMMANDS.PASTE_AS, { kind: this.kind.value });
    } catch (error) {
      // This is the quick way to the image, not the only one
      this.logger.warn('VS Code could not run its paste', toErrorFields(error));
      this.canCome = false;
      return this.settle(0);
    }

    const outcome = await this.settle(LATE_PASTE_MS);
    if (outcome === undefined) {
      // The window can have been too busy to get that far. Whatever it asked
      // before it answers this is here by then.
      await Promise.resolve(vscode.env.clipboard.readText()).catch(() => undefined);
    }
    return outcome ?? this.settle(0);
  }

  /** Waits for a paste that is late, where the same text would follow it. */
  async waitForText(): Promise<EditorPasteOutcome<Answer> | undefined> {
    return this.settle(this.canCome ? LATE_TEXT_MS : 0);
  }

  /**
   * Gives way to another reading of the image
   *
   * The paste can still come while that is going on, and is as good as before.
   * After that it would be one too many, and gets nothing.
   *
   * @returns how the paste ended, if it came in time and with an image
   */
  async giveWayTo(reading: Promise<unknown>): Promise<PastedText<Answer> | undefined> {
    this.isWithoutText = true;
    await Promise.allSettled([reading]);
    const outcome = await this.settle(0);
    if (outcome !== undefined && outcome.kind !== 'nothing') {
      return outcome;
    }
    this.isReplaced = true;
    return undefined;
  }

  /** Stops listening, as soon as there is no paste left to keep out. */
  release(): void {
    this.isReleased = true;
    const now = Date.now();
    if (this.asked === undefined && this.canCome) {
      this.strays = [...this.strays, now + STRAY_PASTE_MS];
    }
    const last = this.strays.at(-1) ?? 0;
    if (last > now) {
      setTimeout(() => this.dispose(), last - now);
    } else {
      this.dispose();
    }
  }

  dispose(): void {
    this.canCome = false;
    for (const registration of this.registrations.splice(0)) {
      registration.dispose();
    }
  }

  private async provide(
    handover: Handover,
    isLate: boolean
  ): Promise<vscode.DocumentPasteEdit[] | undefined> {
    const { document, clipboard } = handover;
    const hasText = clipboard.get('text/plain') !== undefined;
    if (isLate && !hasText && this.takeStray()) {
      return [this.editOf({ text: '' })];
    }
    const isTaken = this.asked !== undefined || this.isReleased;
    if (isLate && (isTaken || (this.isWithoutText && hasText))) {
      // An ordinary paste that happens to fall into the same moment
      return undefined;
    }
    this.asked ??= {
      document,
      isLate,
      answer: this.isReplaced ? Promise.resolve(undefined) : this.answerWith(handover),
    };
    this.onAsked();
    // A failure is for the caller to report; to VS Code it is an empty paste
    const insertion: Insertion = (await this.asked.answer.catch(() => undefined)) ?? { text: '' };
    this.expected = {
      document,
      line: insertion.text.split(/\r?\n/).find((line) => line !== '') ?? '',
    };
    return [this.editOf(insertion)];
  }

  /** @returns whether what has come is a paste that is not wanted any more */
  private takeStray(): boolean {
    const [stray, ...others] = this.strays.filter((until) => until > Date.now());
    this.strays = others;
    return stray !== undefined;
  }

  private editOf({ text, snippet }: Insertion): vscode.DocumentPasteEdit {
    return new vscode.DocumentPasteEdit(snippet ?? text, vscode.l10n.t('Paste image'), this.kind);
  }

  /** Only one line counts, because the lines can be indented on the way, or end in another way. */
  private watch({ document, contentChanges }: vscode.TextDocumentChangeEvent): void {
    const { expected } = this;
    if (expected === undefined || expected.line === '' || expected.document !== document) {
      return;
    }
    if (contentChanges.some((change) => change.text.includes(expected.line))) {
      this.isInserted = true;
      this.onInserted();
    }
  }

  /** @returns undefined when VS Code has not asked within `ms` */
  private async settle(ms: number): Promise<EditorPasteOutcome<Answer> | undefined> {
    if (this.asked === undefined && ms > 0) {
      await waitFor(this.asking, ms);
    }
    const { asked } = this;
    if (asked === undefined) {
      return undefined;
    }

    // A paste that was called off returns before the answer is ready
    const answer = await asked.answer;
    if (answer === undefined) {
      return { kind: 'nothing' };
    }
    if (asked.isLate) {
      this.logger.debug('The paste came after the command of VS Code was over');
      await waitFor(this.insertion, LATE_EDIT_MS);
    }
    return { kind: this.isInserted ? 'inserted' : 'called-off', document: asked.document, answer };
  }
}

/** Waits until something has happened, but no longer than `ms`. */
async function waitFor(event: Promise<void>, ms: number): Promise<void> {
  await withTimeout(event, ms).catch(() => undefined);
}
