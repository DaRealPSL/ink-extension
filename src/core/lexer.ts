/**
 * Comment detection.
 *
 * A small single-pass lexer that finds comments in source text. It skips
 * string, character, regex and template literals so that comment markers
 * inside them are not mistaken for comments. It does not build a syntax tree:
 * anything that is not a comment or a literal is stepped over.
 */

import { BlockCommentSyntax, LanguageSyntax, StringSyntax } from './languages';

export interface Position {
  /** Zero-based line. */
  line: number;
  /** Zero-based UTF-16 column. */
  character: number;
}

/** One line of a comment's text, with the comment markers removed. */
export interface CommentLine {
  line: number;
  /** Column where `text` starts. */
  character: number;
  /** Trimmed content. Empty for blank or purely decorative lines. */
  text: string;
}

export interface CommentToken {
  kind: 'line' | 'block';
  /** The opening marker, for example `//`, `#` or `/*`. */
  marker: string;
  start: Position;
  end: Position;
  startOffset: number;
  endOffset: number;
  lines: CommentLine[];
}

const IDENTIFIER_START = /[\p{L}_$]/u;
const IDENTIFIER_PART = /[\p{L}\p{N}_$]/u;
const RUST_CHAR_LITERAL = /'(?:[^'\\\r\n]|\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F_]{1,6}\}|.))'/uy;
const CPP_RAW_PREFIXES = new Set(['R', 'LR', 'uR', 'UR', 'u8R']);
const RUST_RAW_PREFIXES = new Set(['r', 'br', 'cr']);
/** Keywords after which a `/` starts a regex rather than a division. */
const REGEX_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void',
  'throw', 'case', 'do', 'else', 'yield', 'await',
]);
/** Punctuation after which a `/` starts a regex rather than a division. */
const REGEX_PRECEDERS = new Set([...'(,=:[!&|?{};+-*%<>~^']);

/** Finds every comment in `text`, in source order. */
export function detectComments(text: string, syntax: LanguageSyntax): CommentToken[] {
  return new Lexer(text, syntax).run();
}

class Lexer {
  private readonly comments: CommentToken[] = [];
  private readonly lineStarts: number[] = [0];
  /** Brace depth inside each open `${ }` template interpolation. */
  private readonly templateStack: number[] = [];
  /** Last significant character outside comments, for the regex heuristic. */
  private previous = '';
  private previousWord = '';
  private pos = 0;

  constructor(private readonly text: string, private readonly syntax: LanguageSyntax) {
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) {
        this.lineStarts.push(i + 1);
      }
    }
  }

  run(): CommentToken[] {
    const { text, syntax } = this;
    while (this.pos < text.length) {
      const ch = text[this.pos];

      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v') {
        this.pos++;
        continue;
      }

      const lineMarker = syntax.lineComments.find((marker) => text.startsWith(marker, this.pos));
      if (lineMarker) {
        this.readLineComment(lineMarker);
        continue;
      }

      const block = syntax.blockComments.find((b) => text.startsWith(b.open, this.pos));
      if (block) {
        this.readBlockComment(block);
        continue;
      }

      if (this.tryLiteral()) {
        continue;
      }

      if (IDENTIFIER_START.test(ch)) {
        this.readIdentifier();
        continue;
      }

      if (ch >= '0' && ch <= '9') {
        this.readNumber();
        continue;
      }

      this.readPunctuation(ch);
    }
    return this.comments;
  }

  // ---- comments -----------------------------------------------------------

  private readLineComment(marker: string): void {
    const start = this.pos;
    let end = this.text.indexOf('\n', start);
    if (end < 0) {
      end = this.text.length;
    }
    if (end > start && this.text[end - 1] === '\r') {
      end--;
    }
    this.pos = end;

    // Doc-comment variants such as `///`, `//!` and `##` keep their extra
    // marker characters out of the content.
    const repeat = marker[marker.length - 1];
    let contentStart = start + marker.length;
    while (contentStart < end && (this.text[contentStart] === repeat || this.text[contentStart] === '!')) {
      contentStart++;
    }
    this.comments.push({
      kind: 'line',
      marker,
      start: this.positionAt(start),
      end: this.positionAt(end),
      startOffset: start,
      endOffset: end,
      lines: [this.contentLine(contentStart, end)],
    });
  }

  private readBlockComment(block: BlockCommentSyntax): void {
    const { text } = this;
    const start = this.pos;
    let depth = 1;
    let i = start + block.open.length;
    let innerEnd = text.length;
    let end = text.length;
    while (i < text.length) {
      if (block.nested && text.startsWith(block.open, i)) {
        depth++;
        i += block.open.length;
      } else if (text.startsWith(block.close, i)) {
        depth--;
        i += block.close.length;
        if (depth === 0) {
          innerEnd = i - block.close.length;
          end = i;
          break;
        }
      } else {
        i++;
      }
    }
    this.pos = end;

    // Decoration characters: the opener's last character (`*` in `/**`) and
    // `!` (as in `/*!`) are stripped from the start of each line.
    const decoration = block.open[block.open.length - 1];
    const lines: CommentLine[] = [];
    let lineStart = start + block.open.length;
    let first = true;
    while (lineStart <= innerEnd) {
      let lineEnd = text.indexOf('\n', lineStart);
      const last = lineEnd < 0 || lineEnd >= innerEnd;
      if (last) {
        lineEnd = innerEnd;
      }
      let contentStart = lineStart;
      if (!first) {
        while (contentStart < lineEnd && isBlank(text[contentStart])) {
          contentStart++;
        }
      }
      while (contentStart < lineEnd && (text[contentStart] === decoration || (first && text[contentStart] === '!'))) {
        contentStart++;
      }
      let contentEnd = lineEnd;
      if (last) {
        while (contentEnd > contentStart && text[contentEnd - 1] === decoration) {
          contentEnd--;
        }
      }
      lines.push(this.contentLine(contentStart, contentEnd));
      if (last) {
        break;
      }
      lineStart = lineEnd + 1;
      first = false;
    }

    this.comments.push({
      kind: 'block',
      marker: block.open,
      start: this.positionAt(start),
      end: this.positionAt(end),
      startOffset: start,
      endOffset: end,
      lines,
    });
  }

  /** Builds a trimmed comment line from the range `[from, to)`. */
  private contentLine(from: number, to: number): CommentLine {
    while (from < to && isBlank(this.text[from])) {
      from++;
    }
    while (to > from && isBlank(this.text[to - 1])) {
      to--;
    }
    const position = this.positionAt(from);
    return { line: position.line, character: position.character, text: this.text.slice(from, to) };
  }

  // ---- literals -----------------------------------------------------------

  /**
   * Skips a string-like literal at the current position, if there is one.
   * Template literals record their own regex context; every other literal
   * leaves an operand behind, after which `/` means division.
   */
  private tryLiteral(): boolean {
    const template = this.text[this.pos] === '`' || this.text[this.pos] === '}';
    const found = this.tryLiteralAt();
    if (found && !template) {
      this.markOperand();
    }
    return found;
  }

  private tryLiteralAt(): boolean {
    const { text, syntax } = this;
    const ch = text[this.pos];

    if (ch === '"' && syntax.verbatimStrings && this.isVerbatimQuote()) {
      this.pos = this.skipVerbatim(this.pos + 1);
      return true;
    }

    const rule = syntax.strings.find((s) => text.startsWith(s.open, this.pos));
    if (rule) {
      this.pos = this.skipDelimited(this.pos + rule.open.length, rule);
      return true;
    }

    if (ch === "'" && syntax.charLiterals === 'standard') {
      this.pos = this.skipDelimited(this.pos + 1, { open: "'", close: "'", escape: true, multiline: false });
      return true;
    }

    if (ch === "'" && syntax.charLiterals === 'rust') {
      RUST_CHAR_LITERAL.lastIndex = this.pos;
      const match = RUST_CHAR_LITERAL.exec(text);
      // Anything else is a lifetime or loop label: step over the quote alone.
      this.pos += match ? match[0].length : 1;
      return true;
    }

    if (ch === '`' && syntax.templateLiterals) {
      this.continueTemplate(this.pos + 1);
      return true;
    }

    if (ch === '/' && syntax.regexLiterals && this.regexAllowed()) {
      const end = this.findRegexEnd(this.pos + 1);
      if (end >= 0) {
        this.pos = end;
        return true;
      }
    }

    if (ch === '}' && this.templateStack.length > 0) {
      const depth = this.templateStack.length - 1;
      if (this.templateStack[depth] === 0) {
        this.templateStack.pop();
        this.continueTemplate(this.pos + 1);
        return true;
      }
    }

    return false;
  }

  /** Returns the offset just past the literal whose body starts at `from`. */
  private skipDelimited(from: number, rule: StringSyntax): number {
    const { text } = this;
    let i = from;
    while (i < text.length) {
      const c = text[i];
      if (rule.escape && c === '\\') {
        i += 2;
      } else if (text.startsWith(rule.close, i)) {
        return i + rule.close.length;
      } else if (!rule.multiline && c === '\n') {
        return i; // unterminated: the literal ends with the line
      } else {
        i++;
      }
    }
    return text.length;
  }

  private isVerbatimQuote(): boolean {
    const before = this.text[this.pos - 1];
    return before === '@' || (before === '$' && this.text[this.pos - 2] === '@');
  }

  private skipVerbatim(from: number): number {
    const { text } = this;
    let i = from;
    while (i < text.length) {
      if (text[i] === '"') {
        if (text[i + 1] === '"') {
          i += 2;
          continue;
        }
        return i + 1;
      }
      i++;
    }
    return text.length;
  }

  /**
   * Scans template literal text starting at `from`. Stops either after the
   * closing backtick, or after a `${`, in which case the lexer resumes normal
   * scanning inside the interpolation until its matching `}`.
   */
  private continueTemplate(from: number): void {
    const { text } = this;
    let i = from;
    while (i < text.length) {
      const c = text[i];
      if (c === '\\') {
        i += 2;
      } else if (c === '`') {
        this.pos = i + 1;
        this.markOperand();
        return;
      } else if (c === '$' && text[i + 1] === '{') {
        this.templateStack.push(0);
        this.pos = i + 2;
        this.previous = '{';
        return;
      } else {
        i++;
      }
    }
    this.pos = text.length;
  }

  private regexAllowed(): boolean {
    if (this.previous === '') {
      return true;
    }
    if (this.previous === 'a') {
      return REGEX_KEYWORDS.has(this.previousWord);
    }
    return REGEX_PRECEDERS.has(this.previous);
  }

  /** Returns the offset past a regex literal starting at `from`, or -1. */
  private findRegexEnd(from: number): number {
    const { text } = this;
    let inClass = false;
    let i = from;
    while (i < text.length) {
      const c = text[i];
      if (c === '\n' || c === '\r') {
        return -1;
      }
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '[') {
        inClass = true;
      } else if (c === ']') {
        inClass = false;
      } else if (c === '/' && !inClass) {
        i++;
        while (i < text.length && IDENTIFIER_PART.test(text[i])) {
          i++; // flags
        }
        return i;
      }
      i++;
    }
    return -1;
  }

  // ---- other tokens -------------------------------------------------------

  private readIdentifier(): void {
    const { text } = this;
    const start = this.pos;
    let i = start + 1;
    while (i < text.length && IDENTIFIER_PART.test(text[i])) {
      i++;
    }
    const word = text.slice(start, i);
    this.pos = i;

    if (this.syntax.rawStrings === 'cpp' && CPP_RAW_PREFIXES.has(word) && text[i] === '"') {
      this.pos = this.skipCppRaw(i);
      this.markOperand();
      return;
    }
    if (this.syntax.rawStrings === 'rust' && RUST_RAW_PREFIXES.has(word) && (text[i] === '"' || text[i] === '#')) {
      const end = this.skipRustRaw(i);
      if (end >= 0) {
        this.pos = end;
        this.markOperand();
        return;
      }
    }

    this.previous = 'a';
    this.previousWord = word;
  }

  /** `R"delim( ... )delim"`, with `quote` at the opening quote. */
  private skipCppRaw(quote: number): number {
    const { text } = this;
    const paren = text.indexOf('(', quote + 1);
    if (paren < 0 || paren - quote - 1 > 16 || text.slice(quote + 1, paren).includes('\n')) {
      return this.skipDelimited(quote + 1, { open: '"', close: '"', escape: true, multiline: false });
    }
    const close = ')' + text.slice(quote + 1, paren) + '"';
    const end = text.indexOf(close, paren + 1);
    return end < 0 ? text.length : end + close.length;
  }

  /** `r#"..."#`, with `from` just after the `r`. Returns -1 if not a raw string. */
  private skipRustRaw(from: number): number {
    const { text } = this;
    let i = from;
    while (text[i] === '#') {
      i++;
    }
    if (text[i] !== '"') {
      return -1;
    }
    const close = '"' + '#'.repeat(i - from);
    const end = text.indexOf(close, i + 1);
    return end < 0 ? text.length : end + close.length;
  }

  private readNumber(): void {
    const { text } = this;
    let i = this.pos + 1;
    while (i < text.length) {
      const c = text[i];
      if (IDENTIFIER_PART.test(c) || c === '.') {
        i++;
      } else if (c === "'" && /[0-9a-fA-F]/.test(text[i + 1] ?? '') && this.syntax.charLiterals === 'standard') {
        i++; // C++14 / C23 digit separator
      } else {
        break;
      }
    }
    this.pos = i;
    this.markOperand();
  }

  private readPunctuation(ch: string): void {
    const depth = this.templateStack.length - 1;
    if (depth >= 0) {
      if (ch === '{') {
        this.templateStack[depth]++;
      } else if (ch === '}') {
        this.templateStack[depth]--;
      }
    }
    this.previous = ch;
    this.pos++;
  }

  /** Records that the last token was a value, after which `/` is division. */
  private markOperand(): void {
    this.previous = 'a';
    this.previousWord = '';
  }

  private positionAt(offset: number): Position {
    const starts = this.lineStarts;
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= offset) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return { line: low, character: offset - starts[low] };
  }
}

function isBlank(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v';
}
