/**
 * VSIX Dependency Verification Script
 *
 * Verifies that all dependencies listed in package.json are properly
 * included in the VSIX package. This prevents runtime errors due to
 * missing modules.
 *
 * Features:
 * - Automatically reads dependencies from package.json
 * - Verifies bundleDependencies matches dependencies
 * - Checks all required modules exist in VSIX
 * - Checks that the fallback of sharp has the version of sharp
 * - Loads sharp, with the binary of the target where this computer can run it
 * - Checks the files the manifest names, and its texts in other languages
 * - Checks that every package in the VSIX is in THIRD_PARTY_LICENSES.md, and
 *   that the license texts it links to are there
 * - Supports platform-specific VSIX verification
 *
 * Usage:
 *   node scripts/verify-vsix.mjs [target-platform]
 *
 * Examples:
 *   node scripts/verify-vsix.mjs              # Verify universal or current platform
 *   node scripts/verify-vsix.mjs win32-arm64  # Verify Windows ARM64 VSIX
 *   node scripts/verify-vsix.mjs linux-x64    # Verify Linux x64 VSIX
 */

import { execFileSync, execSync } from 'child_process';
import { existsSync, mkdtempSync, rmSync, readdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve, sep } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(__dirname, '..');

// Target platform from command line argument
const targetPlatform = process.argv[2] || null;

// Map vsce target to sharp @img package name
const TARGET_TO_SHARP_BINARY = {
  'win32-x64': '@img/sharp-win32-x64',
  'win32-arm64': '@img/sharp-win32-arm64',
  'linux-x64': '@img/sharp-linux-x64',
  'linux-arm64': '@img/sharp-linux-arm64',
  'darwin-x64': '@img/sharp-darwin-x64',
  'darwin-arm64': '@img/sharp-darwin-arm64',
};

// All platform-specific sharp binaries
const ALL_PLATFORM_BINARIES = Object.values(TARGET_TO_SHARP_BINARY).map(
  pkg => `node_modules/${pkg}`
);

// Known transitive dependencies that must be included
// Add entries here for dependencies that have important transitive deps
const TRANSITIVE_DEPS = {
  sharp: ['detect-libc'],
};

function loadPackageJson() {
  const pkgPath = join(projectRoot, 'package.json');
  return JSON.parse(readFileSync(pkgPath, 'utf-8'));
}

function findVsixFile() {
  const files = readdirSync(projectRoot).filter(f => f.endsWith('.vsix'));
  if (files.length === 0) {
    throw new Error('No .vsix file found. Run "npm run package" first.');
  }

  // If target platform specified, look for platform-specific VSIX
  if (targetPlatform) {
    const platformVsix = files.find(f => f.includes(`@${targetPlatform}`));
    if (platformVsix) {
      return join(projectRoot, platformVsix);
    }
    // Fall back to first VSIX if platform-specific not found
    console.log(`  Note: No VSIX with @${targetPlatform} found, using ${files[0]}`);
  }

  return join(projectRoot, files[0]);
}

function extractVsix(vsixPath, extractDir) {
  console.log(`Extracting ${vsixPath}...`);

  // VSIX is a ZIP file - use platform-appropriate unzip
  const isWindows = process.platform === 'win32';
  if (isWindows) {
    // The tar.exe that ships with Windows reads zip archives under any extension.
    // Expand-Archive is not used: Windows PowerShell started from Node inherits
    // PowerShell 7's module path, and the Archive module it then loads can fail
    // with an exit code of 0 and nothing extracted. The full path keeps another
    // tar earlier on PATH, one that cannot read zip archives, from being used.
    const tar = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    execFileSync(tar, ['-xf', vsixPath, '-C', extractDir], {
      stdio: 'pipe',
    });
  } else {
    execSync(`unzip -q "${vsixPath}" -d "${extractDir}"`, {
      stdio: 'pipe',
    });
  }

  // Every VSIX carries extension/package.json. Without it the archive was not
  // unpacked, and the checks below would report every module as missing.
  const manifestPath = join(extractDir, 'extension', 'package.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Extracting ${vsixPath} produced no extension/package.json`);
  }
}

function verifyBundleDependencies(pkg) {
  console.log('\nVerifying bundleDependencies configuration...\n');

  const dependencies = Object.keys(pkg.dependencies || {});
  const bundleDeps = pkg.bundleDependencies || [];
  const errors = [];

  // Check that all dependencies are in bundleDependencies
  for (const dep of dependencies) {
    if (bundleDeps.includes(dep)) {
      console.log(`  ✓ ${dep} is in bundleDependencies`);
    } else {
      console.log(`  ✗ ${dep} is NOT in bundleDependencies`);
      errors.push(`Dependency "${dep}" must be added to bundleDependencies in package.json`);
    }
  }

  return errors;
}

function verifyModulesInVsix(extractDir, pkg) {
  const extensionDir = join(extractDir, 'extension');
  const errors = [];

  console.log('\nVerifying modules in VSIX...\n');

  // Get all dependencies to check
  const dependencies = Object.keys(pkg.dependencies || {});

  // Also add known transitive dependencies
  const allDeps = new Set(dependencies);
  for (const [dep, transitive] of Object.entries(TRANSITIVE_DEPS)) {
    if (dependencies.includes(dep)) {
      transitive.forEach(t => allDeps.add(t));
    }
  }

  // Check each dependency exists
  for (const dep of allDeps) {
    const modulePath = join(extensionDir, 'node_modules', dep);
    if (existsSync(modulePath)) {
      console.log(`  ✓ ${dep}`);
    } else {
      console.log(`  ✗ ${dep}: MISSING`);
      errors.push(`Missing module in VSIX: ${dep}`);
    }
  }

  // Check platform binaries for sharp
  if (dependencies.includes('sharp')) {
    console.log('\nVerifying sharp platform binaries...\n');

    if (targetPlatform && TARGET_TO_SHARP_BINARY[targetPlatform]) {
      // Platform-specific VSIX: check only the required binary
      const expectedBinary = TARGET_TO_SHARP_BINARY[targetPlatform];
      const binaryPath = `node_modules/${expectedBinary}`;
      const fullPath = join(extensionDir, binaryPath);

      if (existsSync(fullPath)) {
        console.log(`  ✓ ${binaryPath} (required for ${targetPlatform})`);
      } else {
        console.log(`  ✗ ${binaryPath}: MISSING (required for ${targetPlatform})`);
        errors.push(`Missing platform binary for ${targetPlatform}: ${expectedBinary}`);
      }
    } else {
      // Universal VSIX or unknown target: check for any binary
      const foundBinaries = [];
      for (const binaryPath of ALL_PLATFORM_BINARIES) {
        const fullPath = join(extensionDir, binaryPath);
        if (existsSync(fullPath)) {
          console.log(`  ✓ ${binaryPath}`);
          foundBinaries.push(binaryPath);
        }
      }

      if (foundBinaries.length === 0) {
        errors.push('No platform-specific sharp binaries found (@img/sharp-*)');
        console.log('  ✗ No platform binaries found');
      } else {
        console.log(`\n  Found ${foundBinaries.length} platform binary package(s)`);
      }
    }
  }

  return errors;
}

/**
 * sharp loads `@img/sharp-wasm32` when it cannot load the binary for the
 * platform, such as on a processor that is too old for it. It is a dependency of
 * its own in package.json, because sharp names it only by way of the packages for
 * other platforms, and npm 11 then leaves it out. The two come from one release,
 * and are made for each other.
 */
function verifyFallback(extractDir) {
  const modulesDir = join(extractDir, 'extension', 'node_modules');
  const versionOf = name => {
    const file = join(modulesDir, name, 'package.json');
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')).version : undefined;
  };

  console.log('\nVerifying the fallback of sharp...\n');

  const [expected, actual] = [versionOf('sharp'), versionOf('@img/sharp-wasm32')];
  if (expected !== undefined && actual === expected) {
    console.log(`  ✓ @img/sharp-wasm32@${actual}`);
    return [];
  }
  console.log(`  ✗ @img/sharp-wasm32: ${actual ?? 'MISSING'}, with sharp ${expected ?? 'MISSING'}`);
  return [`@img/sharp-wasm32 is ${actual ?? 'missing'}, and sharp is ${expected ?? 'missing'}: they have to be the same version`];
}

function verifyManifestFiles(extractDir, pkg) {
  const extensionDir = join(extractDir, 'extension');
  const errors = [];

  console.log('\nVerifying the files of the manifest...\n');

  // VS Code shows the keys of the texts when package.nls.json is missing, and
  // English when one of the others is. Neither is reported anywhere.
  const translations = readdirSync(projectRoot).filter(f => /^package\.nls(\.[\w-]+)?\.json$/.test(f));
  const bundles = readdirSync(join(projectRoot, pkg.l10n)).map(f => join(pkg.l10n, f));

  for (const file of [pkg.main, pkg.icon, ...translations, ...bundles]) {
    if (existsSync(join(extensionDir, file))) {
      console.log(`  ✓ ${file}`);
    } else {
      console.log(`  ✗ ${file}: MISSING`);
      errors.push(`Missing file in VSIX: ${file}`);
    }
  }

  return errors;
}

function verifyNotices(extractDir) {
  const extensionDir = join(extractDir, 'extension');
  const notices = readFileSync(join(extensionDir, 'THIRD_PARTY_LICENSES.md'), 'utf-8');
  // The names in the first column, as links or as code
  const listed = new Set([...notices.matchAll(/^\| [[`]([^\]`]+)/gm)].map(([, name]) => name));
  const modulesDir = join(extensionDir, 'node_modules');
  const errors = [];

  console.log('\nVerifying the license notices...\n');

  const packages = readdirSync(modulesDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
    .flatMap(({ name }) =>
      name.startsWith('@') ? readdirSync(join(modulesDir, name)).map(inner => `${name}/${inner}`) : [name]
    );

  for (const name of packages) {
    // The packages of sharp for one platform are in the list as a group. The one
    // for WebAssembly has other licenses, and an entry of its own.
    if (listed.has(name.replace(/^(@img\/sharp-libvips|@img\/sharp)-(?!wasm32$).+$/, '$1-*'))) {
      console.log(`  ✓ ${name}`);
    } else {
      console.log(`  ✗ ${name}: NOT LISTED`);
      errors.push(`Package without an entry in THIRD_PARTY_LICENSES.md: ${name}`);
    }
  }

  // The LGPL asks for a copy of itself and of the GPL next to the library
  const texts = [...notices.matchAll(/\]\((third-party\/[^)]+\.txt)\)/g)].map(([, file]) => file);
  if (texts.length === 0) {
    errors.push('THIRD_PARTY_LICENSES.md links to no license text in third-party/');
  }
  for (const file of texts) {
    if (existsSync(join(extensionDir, file))) {
      console.log(`  ✓ ${file}`);
    } else {
      console.log(`  ✗ ${file}: MISSING`);
      errors.push(`Missing license text in VSIX: ${file}`);
    }
  }

  return errors;
}

function testSharpLoad(extractDir) {
  console.log('\nTesting sharp module load...\n');

  const extensionDir = join(extractDir, 'extension');
  const sharpPath = join(extensionDir, 'node_modules/sharp');

  if (!existsSync(sharpPath)) {
    return { success: false, error: 'sharp module not found' };
  }

  try {
    // Try to require sharp from the extracted location
    // This tests if all dependencies are present
    //
    // Without a shell: cmd.exe ends a command at the first line break. A script of
    // several lines did nothing there, and the check passed whatever was missing.
    const script = `
      require(${JSON.stringify(sharpPath)});
      console.log(Object.keys(require.cache).filter(file => file.endsWith('.node')).join());
    `;
    const loaded = execFileSync(process.execPath, ['-e', script], {
      stdio: 'pipe',
      cwd: extensionDir,
      encoding: 'utf-8',
    }).trim();

    // When the binary does not load, sharp uses its fallback and reports nothing.
    // On a computer of the target that is a broken package, and on any other the
    // only way to load it.
    const host = `${process.platform}-${process.arch}`;
    const binary = TARGET_TO_SHARP_BINARY[host];
    if (loaded.split(sep).join('/').includes(`/${binary}/`)) {
      console.log(`  ✓ sharp module loads, with ${binary}`);
    } else if (targetPlatform && targetPlatform !== host) {
      console.log(`  ✓ sharp module loads, with its fallback: ${host} cannot run the binary for ${targetPlatform}`);
    } else {
      console.log(`  ✗ sharp module loads, but not with ${binary}`);
      return { success: false, error: `${binary} does not load, and sharp used its fallback` };
    }
    return { success: true };
  } catch (error) {
    const errorMessage = error.stderr?.toString() || error.message;
    console.log('  ✗ sharp module failed to load');
    console.log(`    Error: ${errorMessage.split('\n')[0]}`);
    return { success: false, error: errorMessage };
  }
}

async function main() {
  console.log('='.repeat(60));
  console.log('VSIX Dependency Verification');
  console.log('='.repeat(60));

  // Outside the repository: in there, Node would find what the package lacks in
  // the node_modules of the repository
  const extractDir = mkdtempSync(join(tmpdir(), 'clipshot-vsix-'));
  const allErrors = [];

  try {
    // Load package.json
    const pkg = loadPackageJson();
    console.log(`\nPackage: ${pkg.name}@${pkg.version}`);
    console.log(`Target: ${targetPlatform || 'universal'}`);
    console.log(`Dependencies: ${Object.keys(pkg.dependencies || {}).join(', ')}`);

    // Step 1: Verify bundleDependencies configuration
    const configErrors = verifyBundleDependencies(pkg);
    allErrors.push(...configErrors);

    // Step 2: Find and extract VSIX
    const vsixPath = findVsixFile();
    console.log(`\nFound VSIX: ${vsixPath}`);
    extractVsix(vsixPath, extractDir);

    // Step 3: Verify modules in VSIX
    const moduleErrors = verifyModulesInVsix(extractDir, pkg);
    allErrors.push(...moduleErrors);

    // Step 4: Verify that sharp has its fallback
    allErrors.push(...verifyFallback(extractDir));

    // Step 5: Verify the files the manifest names
    allErrors.push(...verifyManifestFiles(extractDir, pkg));

    // Step 6: Verify the license notices
    allErrors.push(...verifyNotices(extractDir));

    // Step 7: Test sharp load (if sharp is a dependency)
    if (Object.keys(pkg.dependencies || {}).includes('sharp')) {
      const loadResult = testSharpLoad(extractDir);
      if (!loadResult.success) {
        allErrors.push(`sharp load test failed: ${loadResult.error}`);
      }
    }

    // Print summary
    console.log('\n' + '='.repeat(60));
    console.log('SUMMARY');
    console.log('='.repeat(60));

    if (allErrors.length > 0) {
      console.log('\nErrors:');
      allErrors.forEach(e => console.log(`  ✗ ${e}`));
      console.log('\n❌ VSIX verification FAILED');
      console.log('\nTo fix:');
      console.log('  1. Ensure all dependencies are listed in bundleDependencies');
      console.log('  2. Run "npm run package" again');
      console.log('  3. Run "npm run verify:vsix" to re-verify\n');
      process.exitCode = 1;
      return;
    }

    console.log('\n✅ VSIX verification PASSED\n');
  } catch (error) {
    console.error(`\n❌ Verification failed: ${error.message}\n`);
    process.exitCode = 1;
  } finally {
    // Not reached by way of `process.exit`, which ends the process at once
    rmSync(extractDir, { recursive: true, force: true });
  }
}

main();
