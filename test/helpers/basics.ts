/**
 * Small parts of VS Code that the kit's mock leaves out
 */

/**
 * `l10n.t` for a language nothing is translated into
 *
 * The one of the kit returns a message as it is written in the source.
 */
function translate(message: string, ...values: readonly unknown[]): string {
  return message.replace(/\{(\d+)\}/g, (placeholder, index: string) =>
    Number(index) < values.length ? String(values[Number(index)]) : placeholder
  );
}

/** A token that says whether it has been cancelled, and tells nobody. */
class CancellationTokenSource {
  readonly token = { isCancellationRequested: false };

  cancel(): void {
    this.token.isCancellationRequested = true;
  }

  dispose(): void {}
}

/** The one of the kit keeps the folder under another name. */
class RelativePattern {
  constructor(
    readonly baseUri: unknown,
    readonly pattern: string
  ) {}
}

/** What the mock of `vscode` needs besides what the kit puts there. */
export function addBasics<T extends { l10n: object; window: object }>(vscode: T): T {
  Object.assign(vscode.l10n, { t: translate });
  Object.assign(vscode.window, { terminals: [] });
  return Object.assign(vscode, { CancellationTokenSource, RelativePattern });
}
