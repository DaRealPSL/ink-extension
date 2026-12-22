/**
 * Comment categorization.
 *
 * A comment belongs to a category when its text starts with one of the
 * category's keywords, for example `TODO: write tests` or
 * `FIXME(alex): off by one`.
 */

import { CommentToken, Position } from './lexer';

export type Priority = 'high' | 'medium' | 'low';

export interface CategoryDefinition {
  /** Unique identifier, for example `TODO`. */
  id: string;
  label: string;
  /** Words that mark a comment as this category. */
  keywords: string[];
  priority: Priority;
  color: CategoryColor;
}

/** `#rrggbb` colors for light and dark themes. */
export interface CategoryColor {
  light: string;
  dark: string;
}

/** Every priority, most important first. */
export const PRIORITIES: readonly Priority[] = ['high', 'medium', 'low'];

/**
 * The built-in categories. Priorities and colors here are only defaults: see
 * `resolveCategories` for how settings override them.
 */
export const DEFAULT_CATEGORIES: readonly CategoryDefinition[] = [
  { id: 'TODO', label: 'To Do', keywords: ['TODO'], priority: 'medium', color: { light: '#0969da', dark: '#58a6ff' } },
  { id: 'FIXME', label: 'Fix Me', keywords: ['FIXME'], priority: 'high', color: { light: '#bc4c00', dark: '#f0883e' } },
  { id: 'BUG', label: 'Bug', keywords: ['BUG'], priority: 'high', color: { light: '#cf222e', dark: '#ff7b72' } },
  { id: 'HACK', label: 'Hack', keywords: ['HACK', 'XXX'], priority: 'medium', color: { light: '#8250df', dark: '#bc8cff' } },
  { id: 'WARNING', label: 'Warning', keywords: ['WARNING', 'WARN'], priority: 'medium', color: { light: '#9a6700', dark: '#d29922' } },
  { id: 'NOTE', label: 'Note', keywords: ['NOTE', 'INFO'], priority: 'low', color: { light: '#1a7f37', dark: '#3fb950' } },
];

/** Used for custom categories that do not set their own. */
const FALLBACK_PRIORITY: Priority = 'medium';
const FALLBACK_COLOR: CategoryColor = { light: '#0e7490', dark: '#39c5cf' };

/** User-supplied category, as found in settings. Every field is unchecked. */
export interface CustomCategoryInput {
  id?: unknown;
  label?: unknown;
  keywords?: unknown;
  priority?: unknown;
  color?: unknown;
}

/** Per-category settings, keyed by category id. Values are unchecked. */
export interface CategoryOverrides {
  priorities?: Readonly<Record<string, unknown>>;
  colors?: Readonly<Record<string, unknown>>;
}

/**
 * Combines the built-in categories with user settings. A custom category with
 * the id of a built-in one changes only the fields it sets. `overrides` apply
 * last, to built-in and custom categories alike. Malformed values are ignored.
 */
export function resolveCategories(
  custom: readonly CustomCategoryInput[] = [],
  disabled: readonly string[] = [],
  overrides: CategoryOverrides = {},
): CategoryDefinition[] {
  const result = new Map<string, CategoryDefinition>();
  for (const category of DEFAULT_CATEGORIES) {
    result.set(category.id, { ...category, keywords: [...category.keywords] });
  }
  for (const entry of custom) {
    if (!entry || typeof entry.id !== 'string' || entry.id.trim() === '') {
      continue;
    }
    const id = entry.id.trim();
    const base = result.get(id);
    const keywords = Array.isArray(entry.keywords)
      ? entry.keywords.filter((k): k is string => typeof k === 'string' && k.trim() !== '').map((k) => k.trim())
      : [];
    result.set(id, {
      id,
      label: typeof entry.label === 'string' && entry.label.trim() !== '' ? entry.label.trim() : base?.label ?? id,
      keywords: keywords.length > 0 ? keywords : base?.keywords ?? [id],
      priority: parsePriority(entry.priority) ?? base?.priority ?? FALLBACK_PRIORITY,
      color: parseColor(entry.color) ?? base?.color ?? FALLBACK_COLOR,
    });
  }
  for (const id of disabled) {
    result.delete(id);
  }
  return [...result.values()].map((category) => ({
    ...category,
    priority: parsePriority(overrides.priorities?.[category.id]) ?? category.priority,
    color: parseColor(overrides.colors?.[category.id]) ?? category.color,
  }));
}

function parsePriority(value: unknown): Priority | undefined {
  return PRIORITIES.find((priority) => priority === value);
}

/** Accepts `#rgb` and `#rrggbb`; the color is used for light and dark themes. */
function parseColor(value: unknown): CategoryColor | undefined {
  if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
    return undefined;
  }
  const hex = value.length === 4 ? value.replace(/[0-9a-f]/gi, '$&$&') : value;
  return { light: hex, dark: hex };
}

export interface CategorizerOptions {
  /**
   * When false, keywords also match in other casings, but only when followed
   * by `:` or `(`, so that prose such as "Note that..." is not caught.
   */
  caseSensitive: boolean;
}

export interface TagMatch {
  category: CategoryDefinition;
  /** The keyword as written in the source. */
  tag: string;
  /** Text inside parentheses after the tag, as in `TODO(alex)`. */
  owner?: string;
  /** The comment text after the tag and its separator. */
  description: string;
  /** Length of the tag with its `@`, owner and colon, as in `@TODO(alex):`. */
  length: number;
}

export class Categorizer {
  readonly categories: readonly CategoryDefinition[];
  private readonly pattern: RegExp | undefined;
  private readonly exact = new Map<string, CategoryDefinition>();
  private readonly folded = new Map<string, CategoryDefinition>();

  constructor(categories: readonly CategoryDefinition[], private readonly options: CategorizerOptions = { caseSensitive: false }) {
    this.categories = categories;
    const keywords: string[] = [];
    for (const category of categories) {
      for (const keyword of category.keywords) {
        if (!this.exact.has(keyword)) {
          this.exact.set(keyword, category);
          keywords.push(keyword);
        }
        if (!this.folded.has(keyword.toLowerCase())) {
          this.folded.set(keyword.toLowerCase(), category);
        }
      }
    }
    if (keywords.length > 0) {
      // Longest first, so that `WARNING` wins over `WARN`.
      const alternatives = keywords.sort((a, b) => b.length - a.length).map(escapeRegExp).join('|');
      const flags = options.caseSensitive ? 'u' : 'iu';
      this.pattern = new RegExp(`^(@?)(${alternatives})(?![\\p{L}\\p{N}_])(?:\\(([^)]*)\\))?(\\s*:)?`, flags);
    }
  }

  /** Matches the start of one line of comment text against the known keywords. */
  match(text: string): TagMatch | undefined {
    if (!this.pattern) {
      return undefined;
    }
    const m = this.pattern.exec(text);
    if (!m) {
      return undefined;
    }
    const [whole, , tag, owner, colon] = m;
    let category = this.exact.get(tag);
    if (!category) {
      if (this.options.caseSensitive || (owner === undefined && colon === undefined)) {
        return undefined;
      }
      category = this.folded.get(tag.toLowerCase());
      if (!category) {
        return undefined;
      }
    }
    // A dash separates only when it stands alone: `TODO - x`, not `BUG: -1 returned`.
    const separator = colon === undefined ? /^\s*(?:[-\u2013\u2014]\s+)?/u : /^\s*/;
    const description = text.slice(whole.length).replace(separator, '');
    return {
      category,
      tag,
      owner: owner?.trim() || undefined,
      description,
      length: whole.length,
    };
  }
}

export interface TextRange {
  start: Position;
  end: Position;
}

export interface Annotation {
  /** Category id. */
  category: string;
  priority: Priority;
  /** The keyword as written in the source. */
  tag: string;
  owner?: string;
  /** Description text, joined across continuation lines. */
  text: string;
  /** From the start of the tag to the end of the annotation's last line. */
  start: Position;
  end: Position;
  /** End of the tag, including its owner and colon. */
  tagEnd: Position;
  /** The annotation's text on each line, without comment markers. */
  lines: TextRange[];
}

/**
 * Finds the categorized annotations inside a list of comments.
 *
 * Each comment line that starts with a keyword begins an annotation. In block
 * comments the lines that follow, up to a blank line or the next keyword, are
 * part of the same annotation.
 */
export function extractAnnotations(comments: readonly CommentToken[], categorizer: Categorizer): Annotation[] {
  const annotations: Annotation[] = [];
  for (const comment of comments) {
    let current: Annotation | undefined;
    for (const line of comment.lines) {
      const match = line.text === '' ? undefined : categorizer.match(line.text);
      const start = { line: line.line, character: line.character };
      const end = { line: line.line, character: line.character + line.text.length };
      if (match) {
        current = {
          category: match.category.id,
          priority: match.category.priority,
          tag: match.tag,
          owner: match.owner,
          text: match.description,
          start,
          end,
          tagEnd: { line: line.line, character: line.character + match.length },
          lines: [{ start, end }],
        };
        annotations.push(current);
      } else if (current && comment.kind === 'block' && line.text !== '') {
        current.text = current.text === '' ? line.text : `${current.text} ${line.text}`;
        current.end = end;
        current.lines.push({ start, end });
      } else {
        current = undefined;
      }
    }
  }
  return annotations;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
