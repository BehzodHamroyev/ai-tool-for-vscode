import fs from 'node:fs';
import { structuredPatch } from 'diff';
import type { DiffPreview } from '../app/types.js';
import { isSensitiveOrIgnoredPath } from './paths.js';
import { redactSecrets } from './redact.js';

const MAX_SNAPSHOT_BYTES = 256 * 1024; // 256 KB limit for safe diffing

export class FileSnapshotTracker {
  private snapshots = new Map<string, string>();

  /**
   * Captures a pre-modification snapshot of a file if it is safe, small, and text-based.
   */
  captureBefore(filePath: string): void {
    if (!filePath || isSensitiveOrIgnoredPath(filePath)) {
      return;
    }
    try {
      if (!fs.existsSync(filePath)) {
        this.snapshots.set(filePath, '');
        return;
      }
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size > MAX_SNAPSHOT_BYTES) {
        return;
      }
      const buffer = fs.readFileSync(filePath);
      // Skip binary files (null byte check)
      if (buffer.includes(0)) {
        return;
      }
      this.snapshots.set(filePath, buffer.toString('utf8'));
    } catch {
      // Ignore unreadable files
    }
  }

  /**
   * Computes a bounded DiffPreview after a file-modifying tool completes.
   */
  computeAfter(filePath: string): DiffPreview | undefined {
    if (!filePath || isSensitiveOrIgnoredPath(filePath)) {
      return undefined;
    }
    const before = this.snapshots.get(filePath);
    if (before === undefined) {
      return undefined;
    }
    this.snapshots.delete(filePath);

    try {
      let after = '';
      if (fs.existsSync(filePath)) {
        const stat = fs.statSync(filePath);
        if (!stat.isFile() || stat.size > MAX_SNAPSHOT_BYTES) {
          return undefined;
        }
        const buffer = fs.readFileSync(filePath);
        if (buffer.includes(0)) {
          return undefined;
        }
        after = buffer.toString('utf8');
      }

      if (before === after) {
        return undefined;
      }

      const patch = structuredPatch(filePath, filePath, before, after, 'before', 'after', {
        context: 2,
      });

      const hunks: string[] = [];
      let addedLines = 0;
      let removedLines = 0;

      for (const hunk of patch.hunks) {
        hunks.push(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`);
        for (const line of hunk.lines) {
          if (line.startsWith('+')) addedLines++;
          else if (line.startsWith('-')) removedLines++;
          if (hunks.length < 24) {
            hunks.push(redactSecrets(line));
          }
        }
      }

      if (hunks.length >= 24) {
        hunks.push('... (diff qisqartirildi)');
      }

      return {
        filePath,
        hunks,
        addedLines,
        removedLines,
      };
    } catch {
      return undefined;
    }
  }

  clear(): void {
    this.snapshots.clear();
  }
}
