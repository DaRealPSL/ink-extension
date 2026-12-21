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
}

export const DEFAULT_CATEGORIES: readonly CategoryDefinition[] = [
  { id: 'TODO', label: 'To Do', keywords: ['TODO'], priority: 'medium' },
  { id: 'FIXME', label: 'Fix Me', keywords: ['FIXME'], priority: 'high' },
  { id: 'BUG', label: 'Bug', keywords: ['BUG'], priority: 'high' },
  { id: 'HACK', label: 'Hack', keywords: ['HACK', 'XXX'], priority: 'medium' },
  { id: 'WARNING', label: 'Warning', keywords: ['WARNING', 'WARN'], priority: 'medium' },
  { id: 'NOTE', label: 'Note', keywords: ['NOTE', 'INFO'], priority: 'low' },
];

const PRIORITIES: readonly Priority[] = ['high', 'medium', 'low'];

/** User-supplied category, as found in settings. Every field is unchecked. */
export interface CustomCategoryInput {
  id?: unknown;
  label?: unknown;
  keywords?: unknown;
  priority?: unknown;
}

/**
 * Combines the built-in categories with user settings. Custom categories
 * replace built-in ones with the same id; malformed entries are dropped.
 */
export function resolveCategories(
  custom: readonly CustomCategoryInput[] = [],
  disabled: readonly string[] = [],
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
    const keywords = Array.isArray(entry.keywords)
      ? entry.keywords.filter((k): k is string => typeof k === 'string' && k.trim() !== '').map((k) => k.trim())
      : [];
    result.set(id, {
      id,
      label: typeof entry.label === 'string' && entry.label.trim() !== '' ? entry.label.trim() : id,
      keywords: keywords.length > 0 ? keywords : [id],
      priority: PRIORITIES.includes(entry.priority as Priority) ? (entry.priority as Priority) : 'medium',
    });
  }
  for (const id of disabled) {
    result.delete(id);
  }
  return [...result.values()];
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
    const description = text.slice(whole.length).replace(/^\s*[-\u2013\u2014:]?\s*/u, '');
    return {
      category,
      tag,
      owner: owner?.trim() || undefined,
      description,
    };
  }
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
      if (match) {
        current = {
          category: match.category.id,
          priority: match.category.priority,
          tag: match.tag,
          owner: match.owner,
          text: match.description,
          start: { line: line.line, character: line.character },
          end: { line: line.line, character: line.character + line.text.length },
        };
        annotations.push(current);
      } else if (current && comment.kind === 'block' && line.text !== '') {
        current.text = current.text === '' ? line.text : `${current.text} ${line.text}`;
        current.end = { line: line.line, character: line.character + line.text.length };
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
