/**
 * Comment formatting.
 *
 * Makes spacing inside comments consistent without touching code:
 * - one space between the comment marker and its text;
 * - aligned `*` columns in multi-line block comments;
 * - annotations written as `TAG(owner): text`;
 * - no trailing whitespace after line comments.
 *
 * Anything that may carry meaning to a tool is left alone: text starting with
 * a symbol (`//#region`, `//@ts-ignore`, `#!`, `/*#__PURE__`), Go directives
 * and indentation after the marker.
 */

import { Categorizer } from './categories';
import { LanguageSyntax } from './languages';
import { CommentToken, detectComments } from './lexer';

export interface FormatOptions {
  /** Also normalize the case and punctuation of annotation tags. */
  annotations: boolean;
}

/** Replaces the text between two offsets. */
export interface OffsetEdit {
  start: number;
  end: number;
  text: string;
}

const STARTS_WITH_WORD = /^[\p{L}\p{N}]/u;
/** `//go:build`, `//nolint:x`, `//export Name`: these must not get a space. */
const GO_DIRECTIVE = /^(?:[a-z0-9]+:[a-z0-9]|(?:export|extern|line) |nolint\b)/;

/** Returns the edits that format the comments in `text`, in source order. */
export function formatComments(
  text: string,
  syntax: LanguageSyntax,
  categorizer: Categorizer,
  options: FormatOptions,
): OffsetEdit[] {
  const content = (body: string) => formatContent(body, syntax, categorizer, options);
  const edits: OffsetEdit[] = [];
  for (const comment of detectComments(text, syntax)) {
    const before = text.slice(comment.startOffset, comment.endOffset);
    const after = comment.kind === 'line' ? formatLine(text, comment, syntax, content) : formatBlock(text, comment, syntax, content);
    if (after !== before) {
      edits.push(minimalEdit(comment.startOffset, before, after));
    }
  }
  return edits;
}

type FormatContent = (body: string) => string;

function formatLine(text: string, comment: CommentToken, syntax: LanguageSyntax, content: FormatContent): string {
  const raw = text.slice(comment.startOffset, comment.endOffset);
  const previous = text[comment.startOffset - 1];
  // `http://` or `<p>//` in JSX text looks like a comment to the lexer but is not one.
  const suspicious = previous === ':' || (syntax.regexLiterals && previous === '>');
  if (suspicious || (comment.startOffset === 0 && raw.startsWith('#!'))) {
    return raw;
  }
  const markerEnd = skipDecoration(raw, comment.marker);
  const formatted = raw.slice(0, markerEnd) + content(raw.slice(markerEnd));
  const trimmed = formatted.trimEnd();
  // Trailing spaces are line breaks in Markdown doc comments, and a final
  // backslash would continue the comment onto the next line in C.
  return markerEnd > comment.marker.length || trimmed.endsWith('\\') ? formatted : trimmed;
}

function formatBlock(text: string, comment: CommentToken, syntax: LanguageSyntax, content: FormatContent): string {
  const raw = text.slice(comment.startOffset, comment.endOffset);
  const close = syntax.blockComments.find((block) => block.open === comment.marker)?.close;
  if (!close || raw.length < comment.marker.length + close.length || !raw.endsWith(close)) {
    return raw; // unterminated
  }
  const inner = raw.slice(0, -close.length);
  const [first, ...rest] = inner.split('\n');
  const openEnd = skipDecoration(first, comment.marker);
  const open = first.slice(0, openEnd);

  if (rest.length === 0) {
    const [, body, stars] = /^(.*?)(\**)$/s.exec(first.slice(openEnd))!;
    if (!/^[\s\p{L}\p{N}]/u.test(body) || body.trim() === '') {
      return raw;
    }
    const formatted = content(body);
    return open + formatted + (/\s$/.test(formatted) ? '' : ' ') + stars + close;
  }

  const lineStart = text.lastIndexOf('\n', comment.startOffset - 1) + 1;
  const indent = text.slice(lineStart, comment.startOffset);
  const starred =
    indent.trim() === '' && rest.every((line, i) => /^\s*\*/.test(line) || (i === rest.length - 1 && line.trim() === ''));

  const lines = rest.map((line, i) => {
    const eol = line.endsWith('\r') ? '\r' : '';
    const body = eol ? line.slice(0, -1) : line;
    const trimmed = body.trimStart();
    if (!starred) {
      // Keep the author's layout; only the annotation itself may change.
      return trimmed === '' ? line : body.slice(0, body.length - trimmed.length) + content(` ${trimmed}`).slice(1) + eol;
    }
    if (trimmed === '') {
      return i === rest.length - 1 ? `${indent} ` : line;
    }
    return `${indent} *${content(trimmed.slice(1))}${eol}`;
  });
  const firstEol = first.endsWith('\r') ? '\r' : '';
  const firstBody = first.slice(openEnd, first.length - firstEol.length);
  return [open + content(firstBody) + firstEol, ...lines].join('\n') + close;
}

/** Formats the text that follows a comment marker, including its leading space. */
function formatContent(body: string, syntax: LanguageSyntax, categorizer: Categorizer, options: FormatOptions): string {
  const annotation = options.annotations ? formatAnnotation(body.trimStart(), categorizer) : undefined;
  if (annotation !== undefined) {
    return ` ${annotation}`;
  }
  if (!STARTS_WITH_WORD.test(body) || (syntax.id === 'go' && GO_DIRECTIVE.test(body))) {
    return body;
  }
  return ` ${body}`;
}

/** Rewrites an annotation as `TAG(owner): text`, or returns undefined to leave it. */
function formatAnnotation(text: string, categorizer: Categorizer): string | undefined {
  const match = categorizer.match(text);
  if (!match || !text.startsWith(match.tag) || !/[\p{L}\p{N}]$/u.test(match.tag)) {
    return undefined; // no annotation, a doc tag such as `@todo`, or a symbol
  }
  const head = text.slice(0, match.length);
  const hasColon = head.endsWith(':');
  const tail = text.slice(match.length);
  // `TODO/FIXME`, `BUG's` or `NOTE::x` are not a tag followed by its text.
  if (tail.startsWith(':') || (!hasColon && !match.owner && tail !== '' && !/^\s/.test(tail))) {
    return undefined;
  }
  const { keywords } = match.category;
  const keyword = keywords.includes(match.tag)
    ? match.tag
    : keywords.find((k) => k.toLowerCase() === match.tag.toLowerCase()) ?? match.tag;
  const tag = match.owner ? `${keyword}(${match.owner})` : keyword;
  if (match.description.trim() === '') {
    return tag + (hasColon ? ':' : '') + tail;
  }
  return `${tag}: ${match.description}`;
}

/** Offset past the marker and doc variants of it, such as `///`, `//!` or `/**`. */
function skipDecoration(raw: string, marker: string): number {
  const repeat = marker[marker.length - 1];
  let end = marker.length;
  while (raw[end] === repeat || raw[end] === '!') {
    end++;
  }
  return end;
}

/** Drops the common start and end, so that cursors outside the change stay put. */
function minimalEdit(offset: number, before: string, after: string): OffsetEdit {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) {
    start++;
  }
  let tail = 0;
  while (tail < shortest - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) {
    tail++;
  }
  return { start: offset + start, end: offset + before.length - tail, text: after.slice(start, after.length - tail) };
}
