/**
 * Linux clipboard provider
 * Supports both X11 (xclip) and Wayland (wl-paste)
 */

import { exec, execFile } from 'child_process';
import { promisify } from 'util';
import * as vscode from 'vscode';
import type { ClipboardData } from '../../core/types';
import { ClipboardError } from '../../core/errors';
import { TIMEOUTS, LIMITS } from '../../core/constants';
import { BaseClipboardProvider } from '../clipboard-provider';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

// Upper bound for image data read from the clipboard via stdout
const MAX_CLIPBOARD_BYTES = LIMITS.MAX_FILE_SIZE_MB * 1024 * 1024;

/**
 * What a tool says when the clipboard is empty
 *
 * It ends with an error then, just as it does when it cannot reach the display
 * server, so what it says is all that tells the two apart. None of the tools
 * translates it.
 *
 * - wl-paste: "Nothing is copied", or "No selection" before 2.2
 * - another implementation of wl-paste: "The clipboard of the requested seat is empty"
 * - xclip 0.13: "Error: target TARGETS not available"
 * - xclip after that release, which some distributions build from: "There is no
 *   owner for the CLIPBOARD selection", or "... cannot convert CLIPBOARD
 *   selection to target 'TARGETS'"
 */
const EMPTY_CLIPBOARD =
  /nothing is copied|no selection|requested seat is empty|target TARGETS not available|no owner for the|to target 'TARGETS'/i;

/** How Node reports a tool that did not end well. */
interface ToolFailure {
  /** The exit code, or the error of Node */
  code?: string | number | null;
  /** Whether Node ended it, which it does after `timeout` */
  killed?: boolean;
  stderr?: Buffer | string;
}

/**
 * Detect display server type
 */
type DisplayServer = 'x11' | 'wayland' | 'unknown';

/**
 * Linux clipboard provider
 * Automatically detects and uses appropriate tool (xclip or wl-paste)
 *
 * The clipboard is read in two process spawns per paste: one to list the
 * offered MIME types (answers "has image?", "has text?" and selects the
 * format to request) and one to read the image bytes straight from stdout.
 * No temp files and no shell redirection are involved.
 */
export class LinuxClipboardProvider extends BaseClipboardProvider {
  private displayServer: DisplayServer | null = null;
  private availableTool: 'xclip' | 'wl-paste' | null = null;

  constructor() {
    super('linux');
  }

  async isAvailable(): Promise<boolean> {
    await this.detectEnvironment();
    return this.availableTool !== null;
  }

  private async detectEnvironment(): Promise<void> {
    // Detected once a tool is found. Until then, look again each time: the
    // missing tool may have been installed since, and the clipboard manager
    // asks again for exactly that reason.
    if (this.availableTool !== null) {
      return;
    }

    // Detect display server
    const xdgSessionType = process.env['XDG_SESSION_TYPE'];
    const waylandDisplay = process.env['WAYLAND_DISPLAY'];
    const display = process.env['DISPLAY'];

    if ((waylandDisplay !== undefined && waylandDisplay !== '') || xdgSessionType === 'wayland') {
      this.displayServer = 'wayland';
    } else if ((display !== undefined && display !== '') || xdgSessionType === 'x11') {
      this.displayServer = 'x11';
    } else {
      this.displayServer = 'unknown';
    }

    // Check for available tools
    if (this.displayServer === 'wayland' || this.displayServer === 'unknown') {
      if (await this.isToolAvailable('wl-paste')) {
        this.availableTool = 'wl-paste';
        return;
      }
    }

    if (this.displayServer === 'x11' || this.displayServer === 'unknown') {
      if (await this.isToolAvailable('xclip')) {
        this.availableTool = 'xclip';
        return;
      }
    }

    // Try both as fallback
    if (await this.isToolAvailable('wl-paste')) {
      this.availableTool = 'wl-paste';
    } else if (await this.isToolAvailable('xclip')) {
      this.availableTool = 'xclip';
    }
  }

  private async isToolAvailable(tool: string): Promise<boolean> {
    try {
      // Part of every shell, while `which` is a program that can be missing
      await execAsync(`command -v ${tool}`, { timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * List the MIME types currently offered by the clipboard.
   * One process spawn answers image presence, text presence, and which
   * image format to request.
   *
   * @throws ClipboardError when the tool failed, which says nothing about what
   *         the clipboard holds
   */
  private async listClipboardTypes(): Promise<string> {
    try {
      const types = await this.runTool(
        ['--list-types'],
        ['-selection', 'clipboard', '-t', 'TARGETS', '-o']
      );
      return types.toString('utf8');
    } catch (error) {
      if (EMPTY_CLIPBOARD.test(String((error as ToolFailure).stderr))) {
        return '';
      }
      throw this.toClipboardError(error);
    }
  }

  private static hasImageType(types: string): 'image/png' | 'image/jpeg' | null {
    if (types.includes('image/png')) {
      return 'image/png';
    }
    if (types.includes('image/jpeg')) {
      return 'image/jpeg';
    }
    return null;
  }

  private static hasTextType(types: string): boolean {
    return types.includes('text/plain') || types.includes('UTF8_STRING');
  }

  async hasImage(): Promise<boolean> {
    await this.detectEnvironment();

    if (!this.availableTool) {
      return false;
    }

    return LinuxClipboardProvider.hasImageType(await this.listClipboardTypes()) !== null;
  }

  async getImageData(): Promise<ClipboardData> {
    await this.detectEnvironment();

    if (!this.availableTool) {
      throw new ClipboardError('No clipboard tool available (install xclip or wl-clipboard)');
    }

    const types = await this.listClipboardTypes();
    const hasText = LinuxClipboardProvider.hasTextType(types);
    const imageType = LinuxClipboardProvider.hasImageType(types);

    if (imageType === null) {
      return {
        hasImage: false,
        hasText,
        imageBuffer: null,
      };
    }

    return {
      hasImage: true,
      hasText,
      imageBuffer: await this.readClipboardImage(imageType),
    };
  }

  /**
   * Read the clipboard image of the given MIME type directly from the
   * tool's stdout.
   *
   * @throws ClipboardError when no image comes. The clipboard offers one, so
   *         this is not a clipboard without an image.
   */
  private async readClipboardImage(mimeType: string): Promise<Buffer> {
    let image: Buffer;
    try {
      image = await this.runTool(
        ['--type', mimeType],
        ['-selection', 'clipboard', '-t', mimeType, '-o']
      );
    } catch (error) {
      throw this.toClipboardError(error);
    }
    if (image.length === 0) {
      throw new ClipboardError(
        `Failed to read clipboard: it offers ${mimeType}, but ${this.availableTool} got no data`
      );
    }
    return image;
  }

  /**
   * Run the clipboard tool and give what it writes. execFile with a buffer
   * encoding avoids both the shell (no escaping concerns, and nothing between
   * Node and the tool when it has to be ended) and the temp-file round-trip.
   */
  private async runTool(wlPasteArgs: string[], xclipArgs: string[]): Promise<Buffer> {
    const { stdout } = await execFileAsync(
      this.availableTool ?? 'xclip',
      this.availableTool === 'wl-paste' ? wlPasteArgs : xclipArgs,
      {
        timeout: TIMEOUTS.CLIPBOARD_READ,
        encoding: 'buffer',
        maxBuffer: MAX_CLIPBOARD_BYTES,
      }
    );
    return stdout;
  }

  private toClipboardError(error: unknown): ClipboardError {
    const { code, killed, stderr } = error as ToolFailure;
    if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      return new ClipboardError(
        `The image in the clipboard is larger than ${LIMITS.MAX_FILE_SIZE_MB} MB`,
        vscode.l10n.t('Image too large (more than {0}MB)', LIMITS.MAX_FILE_SIZE_MB)
      );
    }
    if (killed === true) {
      return new ClipboardError('Clipboard read timed out');
    }
    const said = String(stderr ?? '').trim();
    return new ClipboardError(
      `Failed to read clipboard: ${said !== '' ? said : error instanceof Error ? error.message : String(error)}`
    );
  }

  async cleanup(): Promise<void> {
    // Clipboard data is read from stdout — no temp files to clean up
  }

  /**
   * Get the detected display server
   */
  getDisplayServer(): DisplayServer {
    return this.displayServer ?? 'unknown';
  }

  /**
   * Get the clipboard tool being used
   */
  getClipboardTool(): string | null {
    return this.availableTool;
  }
}
