/**
 * What the Linux provider makes of a clipboard tool that fails
 *
 * child_process is mocked, so this runs on every platform: the stand-in answers
 * the way wl-paste and xclip do. Both end with exit code 1 when the clipboard is
 * empty, and with the same code when they cannot reach the display server.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { exec, execFile } from 'child_process';

vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>();
  return { ...actual, exec: vi.fn(), execFile: vi.fn() };
});

import { LinuxClipboardProvider } from '../../../src/clipboard/providers/linux-provider';
import { ClipboardError } from '../../../src/core/errors';
import { PNG_SIGNATURE, TIMEOUTS } from '../../../src/core/constants';

type Tool = 'wl-paste' | 'xclip';
type Answer = Buffer | string | Error;
type Done = (error: Error | null, result?: { stdout: Buffer; stderr: Buffer }) => void;

/** What Node reports when the tool ended with an error, and said why. */
function ended(stderr: string): Error {
  return Object.assign(new Error('Command failed'), {
    code: 1,
    killed: false,
    signal: null,
    stdout: Buffer.alloc(0),
    stderr: Buffer.from(stderr),
  });
}

/** What Node reports when the tool outlived `timeout` and was ended. */
function timedOut(): Error {
  return Object.assign(ended(''), { code: null, killed: true, signal: 'SIGTERM' });
}

/** What Node reports when the tool wrote more than `maxBuffer`. */
function tooMuch(): Error {
  return Object.assign(new RangeError('stdout maxBuffer length exceeded'), {
    code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
  });
}

const UNREACHABLE: Record<Tool, string> = {
  'wl-paste':
    'Failed to connect to a Wayland server: No such file or directory\n' +
    'Note: WAYLAND_DISPLAY is set to wayland-0\n',
  xclip: "Error: Can't open display: :0\n",
};

/**
 * Has one tool installed, which lists the types with `list` and gives `image`
 * for one of them.
 */
function install(tool: Tool, list: Answer, image: Answer = Buffer.alloc(0)): void {
  vi.stubEnv('XDG_SESSION_TYPE', tool === 'wl-paste' ? 'wayland' : 'x11');
  vi.stubEnv('WAYLAND_DISPLAY', tool === 'wl-paste' ? 'wayland-0' : '');
  vi.stubEnv('DISPLAY', ':0');

  vi.mocked(exec).mockImplementation(((command: string, _options: unknown, done: Done) => {
    // Only to look for the tool. Reading through a shell would lose what it says.
    const found = command.split(' ').length <= 3 && command.endsWith(` ${tool}`);
    done(found ? null : new Error(`${command}: not found`), {
      stdout: Buffer.alloc(0),
      stderr: Buffer.alloc(0),
    });
  }) as never);

  vi.mocked(execFile).mockImplementation(((
    file: string,
    args: readonly string[],
    _options: unknown,
    done: Done
  ) => {
    const answer =
      file !== tool
        ? Object.assign(new Error(`spawn ${file} ENOENT`), { code: 'ENOENT' })
        : args.includes('--list-types') || args.includes('TARGETS')
          ? list
          : image;
    if (answer instanceof Error) {
      done(answer);
    } else {
      done(null, { stdout: Buffer.from(answer as string), stderr: Buffer.alloc(0) });
    }
  }) as never);
}

describe.each<Tool>(['wl-paste', 'xclip'])('LinuxClipboardProvider with %s', (tool) => {
  let provider: LinuxClipboardProvider;

  beforeEach(() => {
    vi.mocked(exec).mockReset();
    vi.mocked(execFile).mockReset();
    provider = new LinuxClipboardProvider();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('gives the image the clipboard offers', async () => {
    install(tool, 'text/html\nimage/png\n', PNG_SIGNATURE);

    expect(await provider.getImageData()).toEqual({
      hasImage: true,
      hasText: false,
      imageBuffer: PNG_SIGNATURE,
    });
    expect(vi.mocked(execFile).mock.calls.map(([, , options]) => options)).toEqual([
      expect.objectContaining({ timeout: TIMEOUTS.CLIPBOARD_READ }),
      expect.objectContaining({ timeout: TIMEOUTS.CLIPBOARD_READ }),
    ]);
  });

  it('finds no image where the clipboard holds text', async () => {
    install(tool, 'text/plain\nUTF8_STRING\n');

    expect(await provider.getImageData()).toEqual({
      hasImage: false,
      hasText: true,
      imageBuffer: null,
    });
  });

  it.each(
    tool === 'wl-paste'
      ? [
          'Nothing is copied\n',
          'No selection\n',
          'Error: The clipboard of the requested seat is empty\n',
        ]
      : [
          'Error: target TARGETS not available\n',
          'xclip: Error: There is no owner for the CLIPBOARD selection\n',
          "xclip: Error: window id 0x1e00001 cannot convert CLIPBOARD selection to target 'TARGETS'\n",
        ]
  )('finds no image in an empty clipboard, which it reports as %j', async (said) => {
    install(tool, ended(said));

    expect(await provider.getImageData()).toEqual({
      hasImage: false,
      hasText: false,
      imageBuffer: null,
    });
    expect(await provider.hasImage()).toBe(false);
  });

  it('does not take a tool that cannot reach the clipboard for an empty one', async () => {
    install(tool, ended(UNREACHABLE[tool]));

    const reading = provider.getImageData();
    await expect(reading).rejects.toThrow(ClipboardError);
    await expect(reading).rejects.toThrow(UNREACHABLE[tool].trim());
  });

  it('does not take a tool that never answers for an empty clipboard', async () => {
    install(tool, timedOut());

    await expect(provider.getImageData()).rejects.toThrow('Clipboard read timed out');
  });

  it('says so when the image does not come in time', async () => {
    install(tool, 'image/png\n', timedOut());

    await expect(provider.getImageData()).rejects.toThrow('Clipboard read timed out');
  });

  it('says so when the image is larger than what is read', async () => {
    install(tool, 'image/png\n', tooMuch());

    await expect(provider.getImageData()).rejects.toMatchObject({
      name: 'ClipboardError',
      userMessage: 'Image too large (more than 100MB)',
    });
  });

  it('says so when the program that offers an image does not hand it over', async () => {
    install(tool, 'image/jpeg\n', ended('Error: target image/jpeg not available\n'));
    await expect(provider.getImageData()).rejects.toThrow('target image/jpeg not available');

    install(tool, 'image/png\n', Buffer.alloc(0));
    await expect(provider.getImageData()).rejects.toThrow(`${tool} got no data`);
  });
});
