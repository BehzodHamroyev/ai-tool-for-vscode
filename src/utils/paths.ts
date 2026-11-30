import fs from 'node:fs';
import path from 'node:path';

export interface PathValidationResult {
  valid: boolean;
  resolvedPath: string;
  insideRoot: boolean;
  reason?: string;
}

/**
 * Normalizes a path for case-insensitive comparison on Windows,
 * or exact comparison on POSIX systems.
 */
export function normalizeForCompare(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Checks whether `targetPath` resolves inside `projectRoot`,
 * resolving symlinks when the path (or its nearest existing parent) exists on disk.
 */
export function validatePathWithinRoot(
  targetPath: string,
  projectRoot: string,
): PathValidationResult {
  if (!targetPath || typeof targetPath !== 'string') {
    return {
      valid: false,
      resolvedPath: '',
      insideRoot: false,
      reason: 'Empty or invalid path',
    };
  }

  const rootResolved = path.resolve(projectRoot);
  const candidate = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(rootResolved, targetPath);

  let realRoot = rootResolved;
  try {
    realRoot = fs.realpathSync.native(rootResolved);
  } catch {
    // Keep resolved root if realpath fails
  }

  const realCandidate = resolveNearestRealpath(candidate);
  const normRoot = normalizeForCompare(realRoot);
  const normCandidate = normalizeForCompare(realCandidate);

  const insideRoot =
    normCandidate === normRoot ||
    normCandidate.startsWith(normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep);

  return {
    valid: true,
    resolvedPath: realCandidate,
    insideRoot,
    reason: insideRoot ? undefined : `Path "${realCandidate}" is outside project root "${realRoot}"`,
  };
}

/**
 * Resolves symlinks for the deepest existing ancestor of `targetPath` and
 * re-attaches remaining non-existent segments.
 */
function resolveNearestRealpath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const segmentsToAppend: string[] = [];
  let current = resolved;

  while (true) {
    try {
      const real = fs.realpathSync.native(current);
      return segmentsToAppend.length > 0
        ? path.join(real, ...segmentsToAppend.reverse())
        : real;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return resolved;
      }
      segmentsToAppend.push(path.basename(current));
      current = parent;
    }
  }
}

/**
 * Validates that a directory exists and is accessible.
 */
export function validateDirectory(dirPath: string): { ok: true; resolved: string } | { ok: false; error: string } {
  try {
    const resolved = path.resolve(dirPath);
    if (!fs.existsSync(resolved)) {
      return { ok: false, error: `Directory does not exist: ${resolved}` };
    }
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return { ok: false, error: `Path is not a directory: ${resolved}` };
    }
    return { ok: true, resolved };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to access directory',
    };
  }
}

/**
 * Checks if a relative or absolute path points to sensitive or ignored directories/files.
 */
export function isSensitiveOrIgnoredPath(targetPath: string): boolean {
  const normalized = targetPath.replace(/\\/g, '/').toLowerCase();
  const segments = normalized.split('/');
  const ignoredDirs = new Set(['.git', 'node_modules', 'dist', '.next', 'coverage']);
  if (segments.some((s) => ignoredDirs.has(s))) {
    return true;
  }
  const base = path.basename(normalized);
  if (base === '.env' || base.startsWith('.env.') && base !== '.env.example') {
    return true;
  }
  return false;
}
