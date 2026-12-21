/** Finds the annotation to move to when navigating from a cursor position. */

import { Annotation } from './categories';
import { comparePositions, FileAnnotations } from './explorerModel';
import { Position } from './lexer';

export type Direction = 'next' | 'previous';

export interface NavigationOptions {
  /** Continue into other files when the current one has no further annotation. */
  acrossFiles: boolean;
  /** Start over from the other end when there is no further annotation. */
  wrap: boolean;
}

export interface NavigationTarget {
  uri: string;
  annotation: Annotation;
}

/**
 * @param files Files with their annotations, in navigation order (as returned
 *   by `visibleFiles`). Files without annotations are ignored.
 * @param current The cursor: the active file's URI and position.
 */
export function findAdjacentAnnotation(
  files: readonly FileAnnotations[],
  current: { uri: string; position: Position },
  direction: Direction,
  options: NavigationOptions,
): NavigationTarget | undefined {
  const forward = direction === 'next';
  const nonEmpty = files.filter((file) => file.annotations.length > 0);
  const own = nonEmpty.find((file) => file.uri === current.uri);

  // 1. Within the current file.
  if (own) {
    const candidates = own.annotations.filter((annotation) => {
      const order = comparePositions(annotation.start, current.position);
      return forward ? order > 0 : order < 0;
    });
    const annotation = forward ? candidates[0] : candidates[candidates.length - 1];
    if (annotation) {
      return { uri: own.uri, annotation };
    }
  }

  const edge = (file: FileAnnotations): NavigationTarget => ({
    uri: file.uri,
    annotation: forward ? file.annotations[0] : file.annotations[file.annotations.length - 1],
  });

  if (!options.acrossFiles) {
    return own && options.wrap ? edge(own) : undefined;
  }

  // 2. The following (or preceding) files, by URI order.
  const others = forward
    ? nonEmpty.filter((file) => file.uri > current.uri)
    : nonEmpty.filter((file) => file.uri < current.uri).reverse();
  if (others.length > 0) {
    return edge(others[0]);
  }

  // 3. Wrap around the workspace, which may land back in the current file.
  if (options.wrap && nonEmpty.length > 0) {
    return edge(forward ? nonEmpty[0] : nonEmpty[nonEmpty.length - 1]);
  }
  return undefined;
}
