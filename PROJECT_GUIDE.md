# ClipShot project guide

Before taking action, read the section for your task. Return here if the task changes.

[Report a problem](#reporting-a-problem) · [Develop](#development-instructions) · [Verify a change](#verifying-a-change) · [Edit documentation](#editing-documentation) · [Report privately](#security-and-private-reports)

## Reporting a problem

Include the OS, VS Code and extension versions. The clipboard source application and file type help explain platform-specific results. Share a redacted excerpt from **Output → ClipShot** if available.

Include the OS architecture and relevant `clipshot.*` settings. For clipboard problems, select Debug in the ClipShot Output channel and reproduce the issue using a non-sensitive image. Features must work without a network round trip.

## Working on the project

Use the platform-specific setup in the development instructions below when working on clipboard integrations. Setup and verification details appear below.

## Verifying a change

Use the rows that apply to your change when preparing a merge candidate.

| Change | What to check |
| --- | --- |
| Extension behavior | Run `npm run verify` before submission. Report the affected OS and architecture. |
| Clipboard, native dependency or packaging behavior | Follow the platform and packaging checks in the development instructions below. Record the targets tested and distinguish the local E2E results from CI. |
| Capture output | Use a non-sensitive clipboard example and record the output format and observed result. |

See the [shared contribution guidelines](https://github.com/kkdev92/.github/blob/main/CONTRIBUTING.md) for the two pull request options.

## Editing documentation

Update the [document format table](docs/documents.md) for new languages. For paste behavior, check the editor, integrated terminal and remote window separately. Keep the [settings reference](docs/configuration.md) aligned with the manifest.

Keep the first working example in the README easy to find. Put detailed settings, edge cases and diagnostics in the relevant guide. When a page moves, check links from package descriptions and other guides as well as the README.

## Development instructions

The following development and verification requirements apply when preparing product changes for merge. Reference implementations only need a short description of the idea.

## Getting Started

### Prerequisites

- Node.js 24.5 or later (CI builds on the newest 24)
- npm 11, which comes with it
- VS Code 1.147.0 or later — the minimum the extension declares
- Git

### Development Setup

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/YOUR_USERNAME/clipshot.git
   cd clipshot
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Compile the extension:
   ```bash
   npm run compile
   ```

4. Open in VS Code:
   ```bash
   code .
   ```

5. Press `F5` to launch the Extension Development Host

## Project Structure

```
src/
├── extension.ts          # Entry point
├── core/                 # Core types and constants
├── config/               # Configuration validation
├── security/             # Security utilities
├── keyboard/             # Paste handling: which way a press of the shortcut takes
├── editor/               # Pasting through VS Code, and the images it hands over
├── clipboard/            # Clipboard tools, for where VS Code hands over nothing
├── image/                # Image processing, and saving on this machine or a remote one
├── document/             # The text that refers to an image, and taking it out again
├── terminal/             # Getting the path, and the shortcut, into the terminal
└── cleanup/              # Finding the images that no file mentions any more

l10n/                     # What `src` says to the user, in Japanese
package.nls.json          # The texts of `package.json`, and in package.nls.ja.json in Japanese
```

## Development Workflow

### Making Changes

1. Create a feature branch:
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. Make your changes

3. Run the whole gate:
   ```bash
   npm run verify
   ```

   That is lint, both type checks, the unit tests with coverage, and — last —
   the end-to-end suite in a real VS Code.

   The individual lanes are still there (`lint`, `compile`, `typecheck:test`,
   `test`, `test:coverage`, `test:e2e`) and are what you want while iterating.
   `npm run verify` is what to run before pushing.

### Why `test:e2e` matters, and why CI does not run it

**CI runs everything except the end-to-end suite.** It needs a full VS Code
download and a real window per run, which is not free on hosted runners, so it
is deliberately a local step. That makes it the one lane a green PR does not
prove — run it yourself.

It is worth the minute. Two bugs have reached `main` that every unit test
passed through:

- a paste command that never resolved because it awaited its own notification,
  which only shows up when nobody is there to dismiss the toast
- a stale `dist/` making the suite test code that was no longer the source

The first is fixed; the second is why `test:e2e` now bundles before it runs, so
it cannot test a stale build. The first run downloads VS Code (a few hundred MB,
cached in `.vscode-test/`); after that the suite takes about five seconds.

Judge it by the exit code, not by the numbers it prints — a run can say
"11 passing" and still exit 1.

### Commit Messages

Follow conventional commit format:
- `feat: add new feature`
- `fix: fix bug in X`
- `docs: update documentation`
- `refactor: restructure X`
- `test: add tests for X`
- `chore: update dependencies`

## Coding Standards

### TypeScript

- Use strict TypeScript (`strict: true`)
- Prefer explicit types over inference for function parameters and return types
- Use `readonly` for immutable properties
- Avoid `any` - use `unknown` if type is truly unknown

### Security

- Never use string concatenation for shell commands
- Always validate user input
- Use `realpath()` for path validation
- Escape or encode all external inputs

### Error Handling

- Use custom error classes from `core/errors.ts`
- Include user-friendly messages
- Log technical details for debugging

### Texts for the User

Everything a user reads is in English and in Japanese:

- In `src`, write the English text in place: `vscode.l10n.t('Paste failed: {0}', reason)`. The Japanese one goes into `l10n/bundle.l10n.ja.json`, with the English text as its key
- In `package.json`, write `%key%`. The texts are in `package.nls.json` and `package.nls.ja.json`
- Make a whole sentence of every case. One that is put together from parts cannot be translated
- The log is in English in every language, so that an excerpt in a report can be read by anyone

`test/l10n.test.ts` fails when a translation is missing, is left over, or lacks a
placeholder.

### Testing

- Write unit tests for all new functionality
- Include both positive and negative test cases
- Test edge cases and error conditions

## Adding Platform Support

To add support for a new platform:

1. Create a new provider in `src/clipboard/providers/`
2. Implement the `IClipboardProvider` interface
3. Add platform detection in `clipboard-manager.ts`
4. Add appropriate tests
5. Update documentation

## Adding a Document Format

1. Add its name to `ReferenceFormat` in `src/core/types.ts` and to `insert.format` in `src/config/schema.ts`, and how it writes a reference to `FORMATS` in `src/document/formats.ts`
2. Name the languages that use it by default in `FORMAT_OF_LANGUAGE` there
3. Add the languages to the `when` clause of the entry in `editor/context` in `package.json`, and the format to `clipshot.insert.format`, with its description in both languages
4. Add cases to `test/document/`, among them a path with a space, and an alternative text with the characters that end it
5. Update the table in [Document formats](docs/documents.md)

## License

By contributing, you agree that your contributions will be licensed under the MIT License.

## Security and private reports

Follow this project’s private reporting instructions below. If its reporting form is unavailable and no other project contact is listed, use the [shared private contact](https://github.com/kkdev92/.github/blob/main/SECURITY.md#private-contact).

## Supported Versions

| Version         | Supported          |
| --------------- | ------------------ |
| Latest release  | :white_check_mark: |
| Older releases  | :x:                |

Fixes ship in a new release rather than as patches to earlier versions.

## Reporting a Vulnerability

If you discover a security vulnerability:

1. **Do NOT** create a public GitHub issue
2. Open a private report:
   <https://github.com/kkdev92/clipshot/security/advisories/new>

   That is the **Report a vulnerability** button in the repository's Security
   tab; the link goes straight to it. Private reporting is enabled, so the
   advisory stays between us until there is a fix to describe.

## Security Measures

This extension implements the following security measures:

### Command Injection Prevention

All shell commands are executed using:
- **Base64 Encoding** for PowerShell (`-EncodedCommand`)
- **Proper Escaping** for Unix shells
- **Environment Variables** for parameter passing

```typescript
// Safe PowerShell execution: a constant script, started without a shell
const encoded = encodePowerShellCommand(script);
execFile('powershell.exe', ['-NoProfile', '-EncodedCommand', encoded]);
```

### Path Traversal Prevention

- The saved image, and every folder created for it, is checked to be inside the workspace before it is written. In a window without a workspace folder, the folder of the document takes its place
- `realpath()` resolves symbolic links in the part of the path that already exists, so a link cannot lead the image outside the workspace
- A save directory that leads outside the workspace, through `..` or otherwise, is refused when the image is saved. One whose `..` stays inside the workspace resolves to the folder it names
- In a remote window the workspace is reached through `vscode.workspace.fs`, which tells that something is a symbolic link but not where it leads. A save directory with a link on the way to it, or with a folder that VS Code fails to look at, is refused there (`src/image/remote-file.ts`)

```typescript
// Path validation (src/security/path-validator.ts, simplified)
const realRoot = await fs.realpath(workspaceRoot);
const realTarget = await resolveExistingPrefix(targetPath, workspaceRoot);
const relative = path.relative(realRoot, realTarget);
if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
  throw new PathValidationError('Path is outside the workspace');
}
```

### Deleting Images

- A paste that is taken back deletes the images it has saved and no other, and only if the document does not mention them any more. If the document does not open, nothing is deleted
- The list of unused images starts with nothing selected, and nothing is deleted that is not selected in it
- That list has no image from outside the workspace folder, whatever the save directory says, and none that is reached through a symbolic link, or through a folder that VS Code fails to look at
- A file goes to the trash. Where there is none, the list asks before it deletes for good, and taking a paste back deletes only what is still the file that was saved

### Secure Temporary Files

- Cryptographically random file names (`crypto.randomBytes`)
- Exclusive file creation (`O_EXCL` flag)
- Automatic cleanup
- Restricted permissions (`0o600`)

### Input Validation

Settings are checked each time they are read:
- Numeric values are clamped to valid ranges, and a value of the wrong type falls back to the default
- A save directory that is absolute or contains `..`, and a file name pattern with shell metacharacters, are reported as configuration warnings in the ClipShot log. They are not what keeps writes inside the workspace; the check above is
- A save directory with a variable that ClipShot does not know is refused, before there is a folder with `${` in its name
- Each generated file name has control characters, and the characters a Windows file name cannot hold (`< > : " / \ | ? *`), removed. On Windows, a reserved name such as `CON` is prefixed
- A path typed into the terminal has control characters removed, since a line break is not the only one that stands for Enter: bash and zsh run the line on Ctrl+O, and a terminal on Windows reads keys in escape sequences. Nothing runs until you press Enter
- A notification shows a path as text: `[text](target)` in it is not drawn as a link, which could run a VS Code command when it is clicked

### Workspace Trust

The extension requires a trusted workspace and will not operate in untrusted workspaces.

### Agents Window

VS Code starts an extension that has code in its Agents window only if `capabilities.agentsWindow` in `package.json` says that it runs there, or a setting of the user names it. The folder of the session that is open is the workspace folder in that window, and it changes when the user opens another session, so ask VS Code for it at each paste. The window has no status bar: what a user has to know goes into a notification.

## Security Considerations for Users

1. **Review Save Directory**: Ensure `saveDirectory` is set to a reasonable location
2. **Check File Permissions**: Saved images have standard permissions
3. **Network Access**: This extension does not make any network requests
4. **Clipboard Access**: The extension only reads clipboard data when you explicitly trigger the paste command

## Known Limitations

- On Windows, PowerShell execution is required to paste an image outside an editor
- The extension cannot validate the content of images for malicious data
- Symbolic link resolution depends on filesystem support
