/**
 * In-memory store of the comments found in the workspace, keyed by file URI.
 *
 * Only annotations and comment counts are kept per file; full comment tokens
 * are discarded after analysis to keep memory use low on large workspaces.
 */

import { FileAnalysis } from './analyzer';
import { Annotation } from './categories';

export interface IndexedFile {
  uri: string;
  language: string;
  commentCount: number;
  annotations: readonly Annotation[];
}

export interface IndexStatistics {
  files: number;
  filesWithAnnotations: number;
  comments: number;
  annotations: number;
  /** Annotation count per category id. */
  byCategory: Record<string, number>;
}

export interface IndexChange {
  /** URIs that were added, updated or removed. Empty after `clear`. */
  uris: string[];
  cleared: boolean;
}

export type IndexListener = (change: IndexChange) => void;

export class CommentIndex {
  private readonly files = new Map<string, IndexedFile>();
  private readonly listeners = new Set<IndexListener>();

  get size(): number {
    return this.files.size;
  }

  set(uri: string, analysis: FileAnalysis): void {
    this.files.set(uri, {
      uri,
      language: analysis.language,
      commentCount: analysis.comments.length,
      annotations: analysis.annotations,
    });
    this.emit({ uris: [uri], cleared: false });
  }

  delete(uri: string): boolean {
    const removed = this.files.delete(uri);
    if (removed) {
      this.emit({ uris: [uri], cleared: false });
    }
    return removed;
  }

  /** Removes every file for which `predicate` returns true. */
  deleteWhere(predicate: (uri: string) => boolean): void {
    const removed = [...this.files.keys()].filter(predicate);
    for (const uri of removed) {
      this.files.delete(uri);
    }
    if (removed.length > 0) {
      this.emit({ uris: removed, cleared: false });
    }
  }

  clear(): void {
    this.files.clear();
    this.emit({ uris: [], cleared: true });
  }

  get(uri: string): IndexedFile | undefined {
    return this.files.get(uri);
  }

  has(uri: string): boolean {
    return this.files.has(uri);
  }

  all(): IndexedFile[] {
    return [...this.files.values()];
  }

  statistics(): IndexStatistics {
    const stats: IndexStatistics = { files: 0, filesWithAnnotations: 0, comments: 0, annotations: 0, byCategory: {} };
    for (const file of this.files.values()) {
      stats.files++;
      stats.comments += file.commentCount;
      stats.annotations += file.annotations.length;
      if (file.annotations.length > 0) {
        stats.filesWithAnnotations++;
      }
      for (const annotation of file.annotations) {
        stats.byCategory[annotation.category] = (stats.byCategory[annotation.category] ?? 0) + 1;
      }
    }
    return stats;
  }

  /** Registers a change listener. Returns a function that unregisters it. */
  onDidChange(listener: IndexListener): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  private emit(change: IndexChange): void {
    for (const listener of this.listeners) {
      listener(change);
    }
  }
}
