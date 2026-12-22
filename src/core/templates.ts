/**
 * Comment templates and annotation snippets.
 *
 * Bodies are plain comment text in VS Code snippet syntax (`${1:placeholder}`,
 * `$CURRENT_YEAR`, ...). Comment markers are added here to suit the language,
 * so one template works everywhere.
 */

import { CategoryDefinition } from './categories';
import { LanguageSyntax } from './languages';
import { CommentToken } from './lexer';

export type CommentStyle = 'line' | 'block';

export interface CommentTemplate {
  name: string;
  description: string;
  /** Lines of snippet text without comment markers. */
  body: string[];
  /** Defaults to block comments for several lines, line comments for one. */
  style?: CommentStyle;
}

export const DEFAULT_TEMPLATES: readonly CommentTemplate[] = [
  {
    name: 'Task',
    description: 'TODO with an owner, reason and deadline',
    body: ['TODO(${1:owner}): ${2:what needs to be done}', 'Why: ${3:reason}', 'By: ${4:$CURRENT_YEAR-$CURRENT_MONTH-$CURRENT_DATE}'],
  },
  {
    name: 'Bug Report',
    description: 'BUG with steps, expected and actual result',
    body: ['BUG: ${1:summary}', 'Steps: ${2:how to reproduce}', 'Expected: ${3:expected result}', 'Actual: ${4:actual result}'],
  },
  {
    name: 'Workaround',
    description: 'HACK with its reason and when to remove it',
    body: ['HACK: ${1:what this works around}', 'Reason: ${2:why it is needed}', 'Remove when: ${3:condition}'],
  },
  {
    name: 'File Header',
    description: 'File name, purpose and date',
    body: ['$TM_FILENAME', '', '${1:What this file does.}', '', 'Created: $CURRENT_YEAR-$CURRENT_MONTH-$CURRENT_DATE'],
  },
  {
    name: 'Section',
    description: 'Divider that names the code below it',
    body: ['---------- ${1:Section} ----------'],
  },
];

/** User-supplied template, as found in settings. Every field is unchecked. */
export interface CustomTemplateInput {
  name?: unknown;
  description?: unknown;
  body?: unknown;
  style?: unknown;
}

/**
 * Combines the built-in templates with user settings. A custom template with
 * the name of a built-in one replaces it; malformed entries are dropped.
 */
export function resolveTemplates(custom: readonly CustomTemplateInput[] = []): CommentTemplate[] {
  const result = new Map(DEFAULT_TEMPLATES.map((template) => [template.name, template]));
  for (const entry of custom) {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    const parts = Array.isArray(entry?.body) ? entry.body : [entry?.body];
    if (name === '' || parts.length === 0 || !parts.every((part): part is string => typeof part === 'string')) {
      continue;
    }
    const body = parts.flatMap((part) => part.split(/\r?\n/));
    if (body.every((line) => line.trim() === '')) {
      continue;
    }
    result.set(name, {
      name,
      description: typeof entry.description === 'string' ? entry.description : body.map(plainText).join(' ').trim(),
      body,
      style: entry.style === 'line' || entry.style === 'block' ? entry.style : undefined,
    });
  }
  return [...result.values()];
}

/** Adds comment markers to snippet lines. The result is snippet text again. */
export function renderTemplate(template: Pick<CommentTemplate, 'body' | 'style'>, syntax: LanguageSyntax): string {
  const { body } = template;
  const block = syntax.blockComments[0];
  const wantsBlock = (template.style ?? (body.length > 1 ? 'block' : 'line')) === 'block';
  // Text containing the closing marker would end a block comment early.
  if (!block || !wantsBlock || body.some((line) => line.includes(block.close))) {
    return body.map((line) => `${syntax.lineComments[0]} ${line}`.trimEnd()).join('\n');
  }
  if (body.length === 1) {
    return `${block.open} ${body[0]} ${block.close}`;
  }
  return [block.open, ...body.map((line) => ` * ${line}`.trimEnd()), ` ${block.close}`].join('\n');
}

/** Snippet for a new annotation, with the cursor where its text goes. */
export function renderAnnotation(category: CategoryDefinition, syntax: LanguageSyntax): string {
  const keyword = category.keywords[0];
  const tag = keyword.replace(/[\\$}]/g, '\\$&');
  // Keywords made of symbols, such as `!`, read better without a colon.
  return `${syntax.lineComments[0]} ${tag}${/[\p{L}\p{N}]$/u.test(keyword) ? ':' : ''} $0`;
}

export interface InsertPoint {
  line: number;
  character: number;
  /** Where the comment goes relative to what is already on the line. */
  placement: 'inline' | 'above' | 'below';
}

/**
 * Finds where to insert a comment for a cursor on `line`: on the line itself
 * when it is blank, otherwise above it. Never inside another block comment,
 * and never above a `#!` line, which must stay first.
 */
export function findInsertPoint(lines: readonly string[], line: number, comments: readonly CommentToken[]): InsertPoint {
  const enclosing = comments.find((c) => c.kind === 'block' && c.start.line < line && line <= c.end.line);
  const target = enclosing ? enclosing.start.line : line;
  const text = lines[target];
  if (text.trim() === '') {
    return { line: target, character: text.length, placement: 'inline' };
  }
  if (target === 0 && text.startsWith('#!')) {
    return { line: 0, character: text.length, placement: 'below' };
  }
  return { line: target, character: text.length - text.trimStart().length, placement: 'above' };
}

/** Rough text of a snippet line, for display: placeholders become their default. */
function plainText(line: string): string {
  return line.replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\{?\w+\}?/g, '');
}
