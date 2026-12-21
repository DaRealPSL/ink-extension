/** Workspace-wide numbers for the Overview view. */

import { CategoryDefinition, Priority } from './categories';
import { IndexedFile } from './commentIndex';

export interface CategoryCount {
  category: string;
  label: string;
  count: number;
}

export interface WorkspaceStatistics {
  /** Files scanned. */
  files: number;
  filesWithAnnotations: number;
  comments: number;
  annotations: number;
  /** Every configured category in configured order, then unknown ones, including zeros. */
  byCategory: CategoryCount[];
  byPriority: Record<Priority, number>;
  /** Owners named as in `TODO(alex)`, most annotations first. */
  byOwner: Array<{ owner: string; count: number }>;
  /** Files with the most annotations, most first. */
  topFiles: Array<{ uri: string; count: number }>;
}

export function computeStatistics(
  files: readonly IndexedFile[],
  categories: readonly CategoryDefinition[],
  topFileCount = 5,
): WorkspaceStatistics {
  const categoryCounts = new Map<string, number>(categories.map((c) => [c.id, 0]));
  const ownerCounts = new Map<string, number>();
  const byPriority: Record<Priority, number> = { high: 0, medium: 0, low: 0 };
  const stats: WorkspaceStatistics = {
    files: files.length,
    filesWithAnnotations: 0,
    comments: 0,
    annotations: 0,
    byCategory: [],
    byPriority,
    byOwner: [],
    topFiles: [],
  };

  for (const file of files) {
    stats.comments += file.commentCount;
    stats.annotations += file.annotations.length;
    if (file.annotations.length > 0) {
      stats.filesWithAnnotations++;
      stats.topFiles.push({ uri: file.uri, count: file.annotations.length });
    }
    for (const annotation of file.annotations) {
      categoryCounts.set(annotation.category, (categoryCounts.get(annotation.category) ?? 0) + 1);
      byPriority[annotation.priority]++;
      if (annotation.owner) {
        ownerCounts.set(annotation.owner, (ownerCounts.get(annotation.owner) ?? 0) + 1);
      }
    }
  }

  const labels = new Map(categories.map((c) => [c.id, c.label]));
  stats.byCategory = [...categoryCounts].map(([category, count]) => ({
    category,
    label: labels.get(category) ?? category,
    count,
  }));
  stats.byOwner = [...ownerCounts]
    .map(([owner, count]) => ({ owner, count }))
    .sort((a, b) => b.count - a.count || a.owner.localeCompare(b.owner));
  stats.topFiles = stats.topFiles
    .sort((a, b) => b.count - a.count || (a.uri < b.uri ? -1 : 1))
    .slice(0, topFileCount);
  return stats;
}
