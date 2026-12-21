/**
 * Minimal glob matching for workspace-relative paths, so that file events can
 * be checked against the same exclude patterns used for the full scan.
 *
 * Supports `**`, `*`, `?`, `{a,b}` and `[...]`. Paths use `/` separators.
 */

export function globToRegExp(glob: string): RegExp {
  let source = '';
  let braceDepth = 0;
  let i = 0;
  while (i < glob.length) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const atSegmentStart = i === 0 || glob[i - 1] === '/';
        const atSegmentEnd = i + 2 === glob.length || glob[i + 2] === '/';
        if (atSegmentStart && atSegmentEnd) {
          if (glob[i + 2] === '/') {
            source += '(?:.*/)?'; // `**/`: zero or more directories
            i += 3;
          } else if (source.endsWith('/')) {
            source = source.slice(0, -1) + '(?:/.*)?'; // trailing `/**`
            i += 2;
          } else {
            source += '.*';
            i += 2;
          }
          continue;
        }
        source += '[^/]*';
        i += 2;
        continue;
      }
      source += '[^/]*';
    } else if (c === '?') {
      source += '[^/]';
    } else if (c === '{') {
      braceDepth++;
      source += '(?:';
    } else if (c === '}' && braceDepth > 0) {
      braceDepth--;
      source += ')';
    } else if (c === ',' && braceDepth > 0) {
      source += '|';
    } else if (c === '[') {
      const close = glob.indexOf(']', i + 1);
      if (close < 0) {
        source += '\\[';
      } else {
        let set = glob.slice(i + 1, close).replace(/\\/g, '\\\\');
        if (set.startsWith('!')) {
          set = '^' + set.slice(1);
        }
        source += `[${set}]`;
        i = close;
      }
    } else {
      source += c.replace(/[.+^$()|\\\]]/g, '\\$&');
    }
    i++;
  }
  return new RegExp(`^${source}$`);
}

/** Matches workspace-relative paths against a set of glob patterns. */
export class GlobSet {
  private readonly patterns: RegExp[];

  constructor(globs: readonly string[]) {
    this.patterns = globs.filter((g) => g.trim() !== '').map((g) => globToRegExp(g.trim()));
  }

  matches(relativePath: string): boolean {
    const path = relativePath.replace(/\\/g, '/');
    return this.patterns.some((pattern) => pattern.test(path));
  }
}
