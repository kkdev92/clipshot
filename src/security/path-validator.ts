/**
 * Path validation utilities for security
 * Prevents path traversal attacks and symlink escapes
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { PathValidationError } from '../core/errors';
import { getPlatform } from './sanitizer';

/**
 * Validate that a target path is within the workspace root
 * Uses realpath to resolve symlinks and prevent escape attacks
 *
 * @param targetPath - The path to validate
 * @param workspaceRoot - The workspace root path
 * @returns True if path is valid and inside workspace
 * @throws PathValidationError if path is invalid or outside workspace
 */
export async function validatePathInsideWorkspace(
  targetPath: string,
  workspaceRoot: string
): Promise<boolean> {
  try {
    // Resolve workspace root to real path (resolve symlinks)
    const realWorkspaceRoot = await fs.realpath(workspaceRoot);

    // Normalize both paths
    const normalizedWorkspace = normalizePath(realWorkspaceRoot);

    // Resolve the target through links as far as it exists
    const realTargetPath = await resolveExistingPrefix(targetPath, workspaceRoot);

    const normalizedTarget = normalizePath(realTargetPath);

    // Calculate relative path
    const relative = path.relative(normalizedWorkspace, normalizedTarget);

    // Check if path escapes workspace. A name can begin with two dots as well.
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new PathValidationError(
        `Path '${targetPath}' is outside workspace`,
        vscode.l10n.t('Path is outside the workspace')
      );
    }

    return true;
  } catch (error) {
    if (error instanceof PathValidationError) {
      throw error;
    }
    throw new PathValidationError(
      `Failed to validate path: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Resolve a path through links as far as it exists, then append the rest.
 *
 * `realpath` fails on a path that does not exist yet, so the nearest ancestor
 * that does exist is resolved instead and the missing segments are appended to
 * it. Resolving less than that — only the parent, or nothing once the parent is
 * missing too — lets a link in the existing part lead out of the workspace
 * unseen, while a workspace that is itself reached through a link stops looking
 * like it contains its own new folders.
 *
 * @param targetPath - The path to resolve; a relative path is taken from the workspace root
 * @param workspaceRoot - The workspace root path
 * @returns The real path of the existing part, followed by the missing segments
 */
async function resolveExistingPrefix(targetPath: string, workspaceRoot: string): Promise<string> {
  const absolute = path.isAbsolute(targetPath) ? targetPath : path.join(workspaceRoot, targetPath);
  const missing: string[] = [];
  let current = absolute;

  for (;;) {
    try {
      const real = await fs.realpath(current);
      return path.join(real, ...missing.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        // Not even the root resolved: compare the path as given
        return path.resolve(absolute);
      }
      missing.push(path.basename(current));
      current = parent;
    }
  }
}

/**
 * Normalize a path for consistent comparison
 * Handles cross-platform differences
 *
 * @param inputPath - The path to normalize
 * @returns Normalized path
 */
export function normalizePath(inputPath: string): string {
  // Convert to forward slashes for consistent comparison
  let normalized = inputPath.replace(/\\/g, '/');

  // Remove trailing slashes
  normalized = normalized.replace(/\/+$/, '');

  // Resolve . and .. segments
  const segments = normalized.split('/');
  const result: string[] = [];

  for (const segment of segments) {
    if (segment === '.') {
      continue;
    }
    if (segment === '..') {
      result.pop();
    } else if (segment !== '') {
      result.push(segment);
    }
  }

  // Preserve leading slash for absolute paths
  if (normalized.startsWith('/')) {
    return '/' + result.join('/');
  }

  // Preserve drive letter for Windows
  const platform = getPlatform();
  if (platform === 'win32' && /^[a-zA-Z]:/.test(normalized)) {
    const drive = normalized.slice(0, 2);
    if (result[0] === drive.replace(':', '')) {
      result.shift();
    }
    return drive + '/' + result.join('/');
  }

  return result.join('/') || '.';
}
