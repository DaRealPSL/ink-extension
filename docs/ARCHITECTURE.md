# Architecture

Ink is split into a **core** that knows nothing about VS Code and a thin
**workspace** layer that connects the core to the editor. The core can be
tested with plain Node.js; only the workspace layer and the entry point import
the `vscode` module.

```
src/
   extension.ts          Entry point: creates the index and scanner, registers commands
   core/                 Pure TypeScript, no VS Code dependency
       languages.ts      Comment and string syntax per language
       lexer.ts          Comment detection
       categories.ts     Categories, keyword matching and annotation extraction
       analyzer.ts       Runs detection and categorization over one file
       commentIndex.ts   In-memory store of results per file, with statistics
       glob.ts           Glob matching for exclude patterns
   workspace/            VS Code integration
       config.ts         Reads `ink.*` settings
       scanner.ts        Full workspace scan and incremental updates
   test/                 Unit tests for the core (`npm test`)
```

## Data flow

1. **Language lookup** — `languages.ts` maps a VS Code language id or a file
   extension to a `LanguageSyntax`: its comment markers, string delimiters and
   special literals (raw strings, regex literals, template literals, ...).
2. **Comment detection** — `lexer.ts` walks the text once. It steps over
   string, character, regex and template literals so that comment markers
   inside them are ignored, and returns `CommentToken`s with positions and the
   text of each comment line, markers and decoration removed.
3. **Categorization** — `categories.ts` matches the start of each comment line
   against the configured keywords (`TODO`, `FIXME`, ...) and produces
   `Annotation`s with category, priority, optional owner (`TODO(alex):`) and
   description. In block comments the following lines, up to a blank line or
   the next keyword, continue the annotation.
4. **Indexing** — `commentIndex.ts` stores the comment count and annotations
   per file URI, reports statistics and notifies listeners of changes. Future
   features (Comment Explorer, decorations, statistics views) read from here.
5. **Scanning** — `scanner.ts` fills the index:
   - a full scan uses `workspace.findFiles` for every supported extension,
     skipping excluded, oversized and binary files, reading files in parallel;
   - open documents are re-analyzed on edit (debounced), so unsaved changes
     show up immediately;
   - a file system watcher handles files created, changed or deleted outside
     the editor;
   - setting changes rebuild the categories and trigger a rescan.

## Adding a language

Add a `LanguageSyntax` entry to `LANGUAGES` in `src/core/languages.ts` with its
VS Code language ids, file extensions, comment markers and string delimiters.
If the language has literals that simple delimiter pairs cannot describe, add a
feature flag and handle it in `lexer.ts`. Add tests to
`src/test/lexer.test.ts`.

## Settings

| Setting | Default | Purpose |
|---|---|---|
| `ink.categories.custom` | `[]` | Extra categories, or replacements for built-in ones. |
| `ink.categories.disabled` | `[]` | Built-in category ids to ignore. |
| `ink.categories.caseSensitive` | `false` | Match keywords only in their configured casing. |
| `ink.scan.onStartup` | `true` | Scan the workspace when the extension starts. |
| `ink.scan.exclude` | dependency and build folders | Globs to skip, in addition to `files.exclude`. |
| `ink.scan.maxFileSize` | `1048576` | Skip larger files (bytes). |
| `ink.scan.maxFiles` | `20000` | Maximum files per scan. |
