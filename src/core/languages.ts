/**
 * Comment and string syntax for every language Inkmark understands.
 *
 * The lexer needs to know about strings as well as comments: a `//` inside a
 * string literal is not a comment. Each language describes its delimiters
 * here, and opts into the few lexical features that cannot be expressed as
 * simple delimiter pairs.
 */

export interface BlockCommentSyntax {
  open: string;
  close: string;
  /** Block comments of this kind may contain nested block comments (Rust). */
  nested?: boolean;
}

export interface StringSyntax {
  open: string;
  close: string;
  /** A backslash escapes the next character. */
  escape: boolean;
  /** The literal may span several lines. */
  multiline: boolean;
}

export interface LanguageSyntax {
  /** Stable identifier used inside Inkmark. */
  id: string;
  /** Human-readable name. */
  name: string;
  /** VS Code language identifiers handled by this syntax. */
  languageIds: string[];
  /** Lower-case file extensions, including the leading dot. */
  extensions: string[];
  lineComments: string[];
  blockComments: BlockCommentSyntax[];
  /** Delimited string literals. Longer openers must come first. */
  strings: StringSyntax[];
  /** `'x'` character literals; `rust` also tells them apart from lifetimes. */
  charLiterals?: 'standard' | 'rust';
  /** JavaScript-style `/regex/` literals. */
  regexLiterals?: boolean;
  /** JavaScript-style template literals with `${}` interpolation. */
  templateLiterals?: boolean;
  /** Raw string literals: Rust `r#"..."#` or C++ `R"delim(...)delim"`. */
  rawStrings?: 'rust' | 'cpp';
  /** C# verbatim strings: `@"..."`, where `""` is an escaped quote. */
  verbatimStrings?: boolean;
}

const DOUBLE_QUOTED: StringSyntax = { open: '"', close: '"', escape: true, multiline: false };
const SINGLE_QUOTED: StringSyntax = { open: "'", close: "'", escape: true, multiline: false };
const C_LINE = ['//'];
const C_BLOCK: BlockCommentSyntax[] = [{ open: '/*', close: '*/' }];

export const LANGUAGES: readonly LanguageSyntax[] = [
  {
    id: 'c',
    name: 'C',
    languageIds: ['c'],
    extensions: ['.c', '.h'],
    lineComments: C_LINE,
    blockComments: C_BLOCK,
    strings: [DOUBLE_QUOTED],
    charLiterals: 'standard',
  },
  {
    id: 'cpp',
    name: 'C++',
    languageIds: ['cpp', 'cuda-cpp'],
    extensions: ['.cpp', '.cc', '.cxx', '.c++', '.hpp', '.hh', '.hxx', '.h++', '.ipp', '.inl', '.cu'],
    lineComments: C_LINE,
    blockComments: C_BLOCK,
    strings: [DOUBLE_QUOTED],
    charLiterals: 'standard',
    rawStrings: 'cpp',
  },
  {
    id: 'rust',
    name: 'Rust',
    languageIds: ['rust'],
    extensions: ['.rs'],
    lineComments: C_LINE,
    blockComments: [{ open: '/*', close: '*/', nested: true }],
    strings: [{ open: '"', close: '"', escape: true, multiline: true }],
    charLiterals: 'rust',
    rawStrings: 'rust',
  },
  {
    id: 'javascript',
    name: 'JavaScript',
    languageIds: ['javascript', 'javascriptreact'],
    extensions: ['.js', '.mjs', '.cjs', '.jsx'],
    lineComments: C_LINE,
    blockComments: C_BLOCK,
    strings: [DOUBLE_QUOTED, SINGLE_QUOTED],
    regexLiterals: true,
    templateLiterals: true,
  },
  {
    id: 'typescript',
    name: 'TypeScript',
    languageIds: ['typescript', 'typescriptreact'],
    extensions: ['.ts', '.mts', '.cts', '.tsx'],
    lineComments: C_LINE,
    blockComments: C_BLOCK,
    strings: [DOUBLE_QUOTED, SINGLE_QUOTED],
    regexLiterals: true,
    templateLiterals: true,
  },
  {
    id: 'python',
    name: 'Python',
    languageIds: ['python'],
    extensions: ['.py', '.pyw', '.pyi'],
    lineComments: ['#'],
    blockComments: [],
    strings: [
      { open: '"""', close: '"""', escape: true, multiline: true },
      { open: "'''", close: "'''", escape: true, multiline: true },
      DOUBLE_QUOTED,
      SINGLE_QUOTED,
    ],
  },
  {
    id: 'java',
    name: 'Java',
    languageIds: ['java'],
    extensions: ['.java'],
    lineComments: C_LINE,
    blockComments: C_BLOCK,
    strings: [{ open: '"""', close: '"""', escape: true, multiline: true }, DOUBLE_QUOTED],
    charLiterals: 'standard',
  },
  {
    id: 'csharp',
    name: 'C#',
    languageIds: ['csharp'],
    extensions: ['.cs', '.csx'],
    lineComments: C_LINE,
    blockComments: C_BLOCK,
    strings: [{ open: '"""', close: '"""', escape: false, multiline: true }, DOUBLE_QUOTED],
    charLiterals: 'standard',
    verbatimStrings: true,
  },
  {
    id: 'go',
    name: 'Go',
    languageIds: ['go'],
    extensions: ['.go'],
    lineComments: C_LINE,
    blockComments: C_BLOCK,
    strings: [DOUBLE_QUOTED, { open: '`', close: '`', escape: false, multiline: true }],
    charLiterals: 'standard',
  },
];

const byLanguageId = new Map<string, LanguageSyntax>();
const byExtension = new Map<string, LanguageSyntax>();
for (const language of LANGUAGES) {
  for (const id of language.languageIds) {
    byLanguageId.set(id, language);
  }
  for (const extension of language.extensions) {
    byExtension.set(extension, language);
  }
}

/** Looks up a syntax by VS Code language identifier. */
export function getLanguageById(languageId: string): LanguageSyntax | undefined {
  return byLanguageId.get(languageId);
}

/** Looks up a syntax by the extension of a file path. */
export function getLanguageForPath(path: string): LanguageSyntax | undefined {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) {
    return undefined;
  }
  return byExtension.get(name.slice(dot).toLowerCase());
}

/** Looks up a syntax by language identifier, falling back to the file extension. */
export function resolveLanguage(languageId: string, path: string): LanguageSyntax | undefined {
  return getLanguageById(languageId) ?? getLanguageForPath(path);
}

/** Every file extension Inkmark can scan, without the leading dot. */
export function supportedExtensions(): string[] {
  return [...byExtension.keys()].map((extension) => extension.slice(1));
}
