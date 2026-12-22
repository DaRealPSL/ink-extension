/**
 * Organizes indexed annotations for display: filtering by category and
 * priority, sorting, and grouping by file or by category.
 */

import { Annotation, Priority } from './categories';
import { IndexedFile } from './commentIndex';
import { Position } from './lexer';

export type GroupBy = 'file' | 'category';

export interface AnnotationFilter {
  /** Category ids to leave out. */
  hiddenCategories: ReadonlySet<string>;
  /** Priorities to leave out. */
  hiddenPriorities: ReadonlySet<Priority>;
}

export const NO_FILTER: AnnotationFilter = { hiddenCategories: new Set(), hiddenPriorities: new Set() };

export interface FileAnnotations {
  uri: string;
  /** Sorted by position. */
  annotations: Annotation[];
}

export interface CategoryGroup {
  category: string;
  count: number;
  /** Files with annotations of this category, sorted by URI. */
  files: FileAnnotations[];
}

export function comparePositions(a: Position, b: Position): number {
  return a.line - b.line || a.character - b.character;
}

export function isFilterActive(filter: AnnotationFilter): boolean {
  return filter.hiddenCategories.size > 0 || filter.hiddenPriorities.size > 0;
}

export function passesFilter(annotation: Annotation, filter: AnnotationFilter): boolean {
  return !filter.hiddenCategories.has(annotation.category) && !filter.hiddenPriorities.has(annotation.priority);
}

/**
 * The files that have at least one annotation passing `filter`, sorted by URI,
 * each with its passing annotations sorted by position.
 */
export function visibleFiles(files: readonly IndexedFile[], filter: AnnotationFilter = NO_FILTER): FileAnnotations[] {
  const result: FileAnnotations[] = [];
  for (const file of files) {
    const annotations = file.annotations
      .filter((annotation) => passesFilter(annotation, filter))
      .sort((a, b) => comparePositions(a.start, b.start));
    if (annotations.length > 0) {
      result.push({ uri: file.uri, annotations });
    }
  }
  return result.sort((a, b) => compareStrings(a.uri, b.uri));
}

/**
 * Groups files by category. Categories follow `categoryOrder`; categories not
 * listed there (for example from a stale index) come last, alphabetically.
 * Empty categories are left out.
 */
export function groupByCategory(files: readonly FileAnnotations[], categoryOrder: readonly string[]): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>();
  for (const file of files) {
    const perCategory = new Map<string, Annotation[]>();
    for (const annotation of file.annotations) {
      const list = perCategory.get(annotation.category) ?? [];
      list.push(annotation);
      perCategory.set(annotation.category, list);
    }
    for (const [category, annotations] of perCategory) {
      let group = groups.get(category);
      if (!group) {
        group = { category, count: 0, files: [] };
        groups.set(category, group);
      }
      group.count += annotations.length;
      group.files.push({ uri: file.uri, annotations });
    }
  }
  const rank = (category: string) => {
    const index = categoryOrder.indexOf(category);
    return index < 0 ? categoryOrder.length : index;
  };
  return [...groups.values()].sort(
    (a, b) => rank(a.category) - rank(b.category) || compareStrings(a.category, b.category),
  );
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
