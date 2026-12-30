/**
 * Windows clipboard provider tests
 *
 * These tests verify:
 * 1. PowerShell script can resolve .NET types correctly (Windows only)
 * 2. parseResultOutput function works correctly (all platforms)
 */

import { describe, it, expect } from 'vitest';
import { exec, execFile } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';
import {
  CLIPBOARD_SCRIPT,
  POWERSHELL_ARGUMENTS,
  WindowsClipboardProvider,
} from '../../../src/clipboard/providers/windows-provider';
import { PNG_SIGNATURE } from '../../../src/core/constants';
import { encodePowerShellCommand } from '../../../src/security/sanitizer';
import { VALID_PNG_BUFFER } from '../../helpers/image-fixtures';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

describe('WindowsClipboardProvider', () => {

  describe('CLIPBOARD_SCRIPT', () => {
    it('should be a non-empty string', () => {
      expect(typeof CLIPBOARD_SCRIPT).toBe('string');
      expect(CLIPBOARD_SCRIPT.length).toBeGreaterThan(0);
    });

    it('should contain required .NET type references', () => {
      expect(CLIPBOARD_SCRIPT).toContain('System.Windows.Forms');
      expect(CLIPBOARD_SCRIPT).toContain('System.Drawing');
      expect(CLIPBOARD_SCRIPT).toContain('[System.Drawing.Imaging.ImageFormat]::Png');
    });

    it('should contain result output marker', () => {
      expect(CLIPBOARD_SCRIPT).toContain('::RESULT::');
    });
  });

  describe('WindowsClipboardProvider class', () => {
    it('should instantiate without throwing', () => {
      const provider = new WindowsClipboardProvider();
      expect(provider).toBeDefined();
      expect(provider.getPlatform()).toBe('windows');
    });

    it('should have isAvailable method', () => {
      const provider = new WindowsClipboardProvider();
      expect(typeof provider.isAvailable).toBe('function');
    });

    it('should have getImageData method', () => {
      const provider = new WindowsClipboardProvider();
      expect(typeof provider.getImageData).toBe('function');
    });

    it('should have cleanup method', () => {
      const provider = new WindowsClipboardProvider();
      expect(typeof provider.cleanup).toBe('function');
    });

    it('should return false for isAvailable on non-Windows', async () => {
      if (process.platform !== 'win32') {
        const provider = new WindowsClipboardProvider();
        const isAvailable = await provider.isAvailable();
        expect(isAvailable).toBe(false);
      }
    });
  });

  // Windows-only tests for actual PowerShell execution.
  //
  // Each of these starts Windows PowerShell and has it load a .NET assembly,
  // which on a cold CI runner is seconds of work before any of the test's own
  // code runs. At 10s they failed on GitHub's windows-latest twice in an hour —
  // always with the exec timeout, never with a wrong answer — and passed on
  // re-run every time. What they check is that a type resolves, not how fast,
  // so the budget is now generous enough that a slow runner is not a failure.
  // It stays under vitest's own 30s testTimeout, so a genuine hang still fails
  // rather than hanging the suite.
  const POWERSHELL_TIMEOUT_MS = 25_000;

  describe('PowerShell .NET Type Resolution (Windows only)', () => {
    it('should resolve System.Drawing.Imaging.ImageFormat.Png', async () => {
      if (process.platform !== 'win32') {
        // Skip on non-Windows platforms
        return;
      }

      // This test verifies that ImageFormat.Png can be resolved
      // This would have caught the bug where we tried to use numeric value "1"
      const { stdout, stderr } = await execAsync(
        'powershell.exe -NoProfile -Command "Add-Type -AssemblyName System.Drawing; [System.Drawing.Imaging.ImageFormat]::Png.Guid.ToString()"',
        { timeout: POWERSHELL_TIMEOUT_MS }
      );

      expect(stderr).toBe('');
      // ImageFormat.Png has a specific GUID: b96b3caf-0728-11d3-9d7b-0000f81ef32e
      expect(stdout.trim()).toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    });

    it('should resolve System.Windows.Forms.Clipboard', async () => {
      if (process.platform !== 'win32') {
        return;
      }

      const { stdout, stderr } = await execAsync(
        'powershell.exe -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard].FullName"',
        { timeout: POWERSHELL_TIMEOUT_MS }
      );

      expect(stderr).toBe('');
      expect(stdout.trim()).toBe('System.Windows.Forms.Clipboard');
    });

    it('should have valid PowerShell script syntax', async () => {
      if (process.platform !== 'win32') {
        return;
      }

      // Encode script for syntax check
      const encodedScript = Buffer.from(CLIPBOARD_SCRIPT, 'utf16le').toString('base64');

      // Use PowerShell parser to validate syntax without executing
      const { stderr } = await execAsync(
        `powershell.exe -NoProfile -Command "$script = [System.Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${encodedScript}')); $null = [System.Management.Automation.PSParser]::Tokenize($script, [ref]$null); Write-Output 'OK'"`,
        { timeout: POWERSHELL_TIMEOUT_MS }
      );

      expect(stderr).toBe('');
    });

    it('should run the clipboard script when started the way the provider starts it', async () => {
      if (process.platform !== 'win32') {
        return;
      }

      // The same executable and argument array as the provider, without a
      // shell: this is where an argument mangled on its way to PowerShell
      // would show. Only reads the clipboard; an image on it lands in the
      // temporary folder removed below.
      const folder = mkdtempSync(join(tmpdir(), 'clipshot-test-'));
      try {
        const { stdout } = await execFileAsync('powershell.exe', [...POWERSHELL_ARGUMENTS], {
          timeout: POWERSHELL_TIMEOUT_MS,
          env: { ...process.env, CLIP_TEMP_PATH: join(folder, 'clipboard.png') },
          windowsHide: true,
        });

        expect(stdout).toMatch(/^::RESULT::(True|False),(True|False),/m);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });
  });

  // The whole script in Windows PowerShell, with a class in the place of the
  // clipboard: what it answers when the clipboard refuses, on a machine whose
  // own clipboard stays out of it.
  describe('CLIPBOARD_SCRIPT with a clipboard that refuses (Windows only)', () => {
    // CLIPBRD_E_CANT_OPEN, which .NET throws when another program has it open
    const REFUSE =
      'throw new System.Runtime.InteropServices.ExternalException("no", unchecked((int)0x800401D0));';

    interface Answer {
      code: number;
      stdout: string;
      image: Buffer;
    }

    /**
     * Run the script on a clipboard that refuses everything but what is given
     * here. The class is compiled, as the real one is: PowerShell goes on after
     * an error in a method of .NET, and not after one in a class of its own.
     */
    async function run(methods: Record<string, string> = {}): Promise<Answer> {
      const method = (type: string, name: string, parameters = ''): string =>
        `public static ${type} ${name}(${parameters}) { ${methods[name] ?? REFUSE} }`;
      const standIn = `Add-Type -ReferencedAssemblies System.Drawing,System.Windows.Forms -TypeDefinition '
        public static class FakeClipboard {
          public static int Asked;
          ${method('bool', 'ContainsText')}
          ${method('bool', 'ContainsImage')}
          ${method('bool', 'ContainsData', 'string format')}
          ${method('object', 'GetDataObject')}
          ${method('object', 'GetImage')}
        }'`;
      const clipboard = '[System.Windows.Forms.Clipboard]';
      expect(CLIPBOARD_SCRIPT).toContain(clipboard);
      const script = `${standIn}\n${CLIPBOARD_SCRIPT.replace(clipboard, '[FakeClipboard]')}`;

      const folder = mkdtempSync(join(tmpdir(), 'clipshot-test-'));
      const target = join(folder, 'clipboard.png');
      writeFileSync(target, '');
      try {
        const { code, stdout } = await execFileAsync(
          'powershell.exe',
          [...POWERSHELL_ARGUMENTS.slice(0, -1), encodePowerShellCommand(script)],
          {
            timeout: POWERSHELL_TIMEOUT_MS,
            env: { ...process.env, CLIP_TEMP_PATH: target },
            windowsHide: true,
          }
        ).then(
          (result) => ({ code: 0, stdout: result.stdout }),
          (error: unknown) => error as { code: number; stdout: string }
        );
        return { code, stdout, image: readFileSync(target) };
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    }

    it('should answer with the error, and not that there is no image', async () => {
      if (process.platform !== 'win32') {
        return;
      }

      const { code, stdout } = await run();

      expect(stdout.trim()).toBe('::ERROR::ExternalException 0x800401D0');
      expect(code).toBe(1);
    });

    it('should ask again when another program is done with the clipboard soon', async () => {
      if (process.platform !== 'win32') {
        return;
      }

      const { code, stdout } = await run({
        ContainsText: `if (++Asked < 4) ${REFUSE} return true;`,
        ContainsImage: 'return false;',
        ContainsData: 'return false;',
      });

      expect(stdout.trim()).toBe('::RESULT::False,True,');
      expect(code).toBe(0);
    });

    it('should take PNG data that no bitmap comes with', async () => {
      if (process.platform !== 'win32') {
        return;
      }

      const { code, stdout, image } = await run({
        ContainsText: 'return false;',
        ContainsImage: 'return false;',
        ContainsData: 'return format == "PNG";',
        GetDataObject: `
          var data = new System.Windows.Forms.DataObject();
          data.SetData("PNG", false, new System.IO.MemoryStream(
            System.Convert.FromBase64String("${VALID_PNG_BUFFER.toString('base64')}")));
          return data;`,
      });

      expect(stdout.trim()).toMatch(/^::RESULT::True,False,/);
      expect(code).toBe(0);
      expect(image.equals(VALID_PNG_BUFFER)).toBe(true);
    });

    it('should take the image the other way when its PNG data is refused', async () => {
      if (process.platform !== 'win32') {
        return;
      }

      const { code, stdout, image } = await run({
        ContainsText: 'return false;',
        ContainsImage: 'return true;',
        GetImage: 'return new System.Drawing.Bitmap(3, 2);',
      });

      expect(stdout.trim()).toMatch(/^::RESULT::True,False,/);
      expect(code).toBe(0);
      expect(image.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(true);
      expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([3, 2]);
    });
  });
});
