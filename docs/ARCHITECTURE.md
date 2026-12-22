# Architecture

Ink is split into a **core** that knows nothing about VS Code, a **workspace**
layer that keeps the core's index current, and a **ui** layer with the views
and commands. The core can be tested with plain Node.js; only the workspace
layer, the ui layer and the entry point import the `vscode` module.

```
src/
   extension.ts          Entry point: creates the index, scanner and views
   core/                 Pure TypeScript, no VS Code dependency
       languages.ts      Comment and string syntax per language
       lexer.ts          Comment detection
       categories.ts     Categories, keyword matching and annotation extraction
       analyzer.ts       Runs detection and categorization over one file
       commentIndex.ts   In-memory store of results per file, with statistics
       glob.ts           Glob matching for exclude patterns
       explorerModel.ts  Category and priority filter, sorting and grouping for display
       navigation.ts     Finds the next or previous annotation from the cursor
       statistics.ts     Workspace statistics for the Overview
       decorationPlan.ts What to highlight and where to place indicators
       templates.ts      Comment templates, and where to insert new comments
       formatter.ts      Comment formatting, as a list of text edits
   workspace/            VS Code integration
       config.ts         Reads `ink.*` settings
       scanner.ts        Full workspace scan and incremental updates
   ui/                   Views and commands
       explorerState.ts  Grouping mode and annotation filter, persisted per workspace
       commentExplorer.ts  Comment Explorer tree view
       overview.ts       Workspace Overview tree view
       editorDecorator.ts  Draws highlights, inline labels and gutter icons
       editing.ts        Quick insert, template and formatting commands
       commands.ts       Navigation, Go to Annotation, filter and grouping commands
       presentation.ts   Shared labels and icons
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
   per file URI, reports statistics and notifies listeners of changes. The
   views and commands read from here.
5. **Scanning** — `scanner.ts` fills the index:
   - a full scan uses `workspace.findFiles` for every supported extension,
     skipping excluded, oversized and binary files, reading files in parallel;
   - open documents are re-analyzed on edit (debounced), so unsaved changes
     show up immediately;
   - a file system watcher handles files created, changed or deleted outside
     the editor;
   - setting changes rebuild the categories and trigger a rescan.
6. **Interface** — the views refresh from index change events (debounced, so a
   full scan causes one refresh rather than one per file):
   - the **Comment Explorer** (`ink.explorer`) lists annotations grouped by file
     or by category, honoring the filter in `ExplorerState`;
   - the **Overview** (`ink.overview`) shows counts by category, priority,
     owner and file; clicking a category or priority shows only that one in the
     explorer;
   - the **editor decorator** draws what `planDecorations` returns for each
     visible editor. It analyzes the document itself, shortly after each edit,
     and ignores the explorer's filter;
   - **navigation** commands find the next or previous annotation with
     `navigation.ts`. The active document is re-analyzed at that moment, so
     navigation sees edits the index has not caught up with yet.

## Writing comments

- **Templates** are plain text in VS Code snippet syntax. `renderTemplate` adds
  the comment markers, so one template works in every language.
- **Inserting** uses the cursor's line when it is blank and goes above it
  otherwise, but never inside another block comment (`findInsertPoint`).
- **Formatting** may only change text inside comments. `formatComments` leaves
  text that starts with a symbol alone, because it is often meant for a tool
  (`//#region`, `//@ts-ignore`, `/*#__PURE__*/`), as well as Go directives. A
  test runs it over real source files to check that code never changes and
  that formatting twice gives the same result.

## Adding a language

Add a `LanguageSyntax` entry to `LANGUAGES` in `src/core/languages.ts` with its
VS Code language ids, file extensions, comment markers and string delimiters.
If the language has literals that simple delimiter pairs cannot describe, add a
feature flag and handle it in `lexer.ts`. Add tests to
`src/test/lexer.test.ts`.

## Priorities and colors

`DEFAULT_CATEGORIES` holds only defaults. `resolveCategories` builds the final
categories in this order, each step overriding the one before:

1. the built-in defaults;
2. `ink.categories.custom`, which adds categories or changes the given fields
   of built-in ones. New categories default to medium priority;
3. `ink.categories.priorities` and `ink.categories.colors`, keyed by category
   id, which work for built-in and custom categories alike.

```json
{
  "ink.categories.custom": [{ "id": "REVIEW", "keywords": ["REVIEW", "CR"], "priority": "high", "color": "#d946ef" }],
  "ink.categories.priorities": { "TODO": "low" },
  "ink.categories.colors": { "TODO": "#3b82f6" }
}
```

## Settings

| Setting | Default | Purpose |
|---|---|---|
| `ink.categories.custom` | `[]` | Extra categories, or changes to built-in ones. |
| `ink.categories.disabled` | `[]` | Built-in category ids to ignore. |
| `ink.categories.priorities` | `{}` | Priority per category id: `high`, `medium` or `low`. |
| `ink.categories.colors` | `{}` | Highlight color per category id, as `#rgb` or `#rrggbb`. |
| `ink.categories.caseSensitive` | `false` | Match keywords only in their configured casing. |
| `ink.scan.onStartup` | `true` | Scan the workspace when the extension starts. |
| `ink.scan.exclude` | dependency and build folders | Globs to skip, in addition to `files.exclude`. |
| `ink.scan.maxFileSize` | `1048576` | Skip larger files (bytes). |
| `ink.scan.maxFiles` | `20000` | Maximum files per scan. |
| `ink.navigation.wrap` | `true` | Continue from the other end when there is no next or previous annotation. |
| `ink.navigation.acrossFiles` | `false` | Let next/previous continue into other files. |
| `ink.highlight.enabled` | `true` | Highlight annotations in the editor. |
| `ink.highlight.scope` | `tag` | Highlight the `tag` alone, or the whole `comment` text. |
| `ink.highlight.bold` | `true` | Bold tags. |
| `ink.highlight.background` | `true` | Tinted background behind tags. |
| `ink.highlight.overviewRuler` | `true` | Mark tags in the scrollbar. |
| `ink.indicators.inline` | `high` | Category and priority after the line: `off`, `high` or `all`. |
| `ink.indicators.gutter` | `all` | Priority icon next to the line number: `off`, `high` or `all`. |
| `ink.templates.custom` | `[]` | Extra comment templates, or replacements for built-in ones by `name`. |
| `ink.format.annotations` | `true` | Also write annotations as `TAG(owner): text` when formatting. |
| `ink.format.onSave` | `false` | Format comments when a file is saved. |

## Commands

| Command | Purpose |
|---|---|
| `Ink: Scan Workspace Comments` | Rescan every file. |
| `Ink: Go to Next Annotation` / `Go to Previous Annotation` | Move the cursor between annotations. |
| `Ink: Go to Annotation...` | Search all annotations by text, tag or file and jump to one. |
| `Ink: Group by File` / `Group by Category` | Change how the Comment Explorer is organized. |
| `Ink: Filter Annotations...` / `Clear Filter` | Choose which categories and priorities the explorer and navigation show. |
| `Ink: Insert Annotation...` | Pick a category and insert its tag. Takes `{ "category": "ID" }` in a keybinding. |
| `Ink: Insert TODO`, `Insert FIXME`, ... | Insert the tag of one built-in category. |
| `Ink: Insert Comment Template...` | Pick a template and insert it. Takes `{ "name": "Template" }` in a keybinding. |
| `Ink: Format Comments` | Format the comments in the selection, or in the whole file. |
| `Ink: Configure Keyboard Shortcuts` | Open VS Code's shortcut editor on Ink's commands. |
