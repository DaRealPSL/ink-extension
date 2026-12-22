# Inkmark

**A better way to work with code comments.**

Inkmark is a Visual Studio Code extension designed to improve how developers write, organize, navigate, and manage code comments.

From simple TODO annotations to project-wide comment management, Inkmark aims to make comments more useful, discoverable, and consistent throughout your development workflow.

## Overview

Code comments are an essential part of software development, but managing them across larger projects can quickly become inconvenient.

Important TODOs get buried, temporary workarounds become permanent, and useful explanations become difficult to locate.

Inkmark addresses these problems by providing a centralized toolkit for working with code comments directly inside Visual Studio Code.

The goal is simple: make comments a more effective part of the development process without getting in the developer's way.

## Features

### Comment Detection & Organization

Automatically discover and organize comments throughout your workspace.

- **Automatic Detection** — Discover comments across project files.
- **Comment Categorization** — Recognize common annotation keywords such as `TODO`, `FIXME`, `NOTE`, `HACK`, `BUG`, and `WARNING`.
- **Custom Tags** — Configure additional comment categories and keywords.
- **Workspace Overview** — View discovered comments in a centralized interface.
- **Comment Navigation** — Jump directly to the corresponding location in the editor.
- **Filtering** — Filter comments by category, file, or other available properties.
- **Search** — Find specific comments across your workspace.

### Visual Enhancements

Improve readability and make important annotations easier to identify.

- **Custom Highlighting** — Configure visual styles for different comment categories.
- **Inline Decorations** — Display contextual indicators alongside relevant comments.
- **Priority Indicators** — Visually distinguish important annotations.
- **Custom Colors** — Personalize the appearance of individual comment types.
- **Configurable Styling** — Adjust visual enhancements to suit your editing preferences.

### Comment Utilities

Streamline common commenting operations.

- **Comment Templates** — Create reusable comment structures.
- **Quick Insert** — Insert predefined annotations through commands and keyboard shortcuts.
- **Comment Formatting** — Maintain consistent spacing and formatting.
- **Comment Conversion** — Convert between supported comment styles.
- **Selection Utilities** — Quickly comment or uncomment selected code.

### Comment Management

Keep track of outstanding tasks and important notes.

- **Comment Statuses** — Organize annotations by their completion state.
- **Pinned Comments** — Keep important comments easily accessible.
- **Comment History** — Track relevant changes to comments.
- **Stale Comment Detection** — Identify potentially outdated annotations.
- **Bulk Management** — Manage multiple comments efficiently.

### Productivity

Additional functionality designed to improve everyday development workflows.

- Dedicated command palette integration.
- Configurable keyboard shortcuts.
- Workspace-level settings.
- Project-wide comment statistics.
- Recent comment navigation.

## Supported Languages

Inkmark is intended to support a broad range of programming languages.

Initial development priorities include:

| Language | Comment Syntax |
|---|---|
| C | `//`, `/* */` |
| C++ | `//`, `/* */` |
| Rust | `//`, `/* */` |
| JavaScript | `//`, `/* */` |
| TypeScript | `//`, `/* */` |
| Python | `#` |
| Java | `//`, `/* */` |
| C# | `//`, `/* */` |
| Go | `//`, `/* */` |

Language support and comment parsing capabilities may vary depending on the implementation.

## Interface

Inkmark integrates directly into Visual Studio Code, providing a dedicated interface for discovering and managing workspace comments.

The intended interface consists of:

- **Comment Explorer** — Browse comments organized by workspace and file.
- **Category Filters** — Quickly isolate specific comment types.
- **Workspace Overview** — Get an overview of comment distribution and outstanding annotations.
- **Editor Integration** — Navigate between comments without leaving the editor.

## Configuration

Inkmark is designed with customization in mind.

Planned configuration options include:

| Setting | Description |
|---|---|
| Comment categories | Enable, disable, or customize recognized tags. |
| Highlighting | Configure colors and visual decorations. |
| Priorities | Define priority levels for comment categories. |
| Templates | Customize reusable comment templates. |
| Scanning | Configure which files and directories are included. |
| Navigation | Customize comment navigation behavior. |

Configuration will be accessible through the standard Visual Studio Code settings interface.

### Comment Templates

Add your own templates with `inkmark.templates.custom`. Write only the text: Inkmark adds the comment markers for the language you are in. Templates support VS Code [snippet syntax](https://code.visualstudio.com/docs/editor/userdefinedsnippets#_snippet-syntax).

```json
"inkmark.templates.custom": [
  { "name": "Performance", "body": ["NOTE: ${1:what is slow}", "Measured: ${2:result}"] }
]
```

### Keyboard Shortcuts

Press `Ctrl+Alt+K` (`Cmd+Alt+K` on macOS), release it, then press:

| Key | Command |
|---|---|
| `I` | Insert Annotation |
| `T` | Insert TODO |
| `M` | Insert Comment Template |
| `F` | Format Comments |
| `N` / `P` | Go to Next / Previous Annotation |
| `G` | Go to Annotation |

Run **Inkmark: Configure Keyboard Shortcuts** to change them. You can also bind a key to one category or template in `keybindings.json`:

```json
{ "key": "ctrl+alt+r", "command": "inkmark.insertAnnotation", "args": { "category": "REVIEW" }, "when": "editorTextFocus" }
```

## Technology Stack

Inkmark is developed using the following technologies:

- **TypeScript** — Primary development language.
- **Visual Studio Code Extension API** — Editor integration and extension functionality.
- **VS Code TreeView API** — Workspace comment navigation and organization.
- **VS Code Decoration API** — Editor highlighting and visual enhancements.
- **VS Code Workspace API** — Workspace discovery and file management.

The project prioritizes native VS Code APIs and aims to minimize unnecessary external dependencies.

## Development

### Prerequisites

- [Visual Studio Code](https://code.visualstudio.com/)
- [Node.js](https://nodejs.org/)
- npm
- Git

### Installation

Clone the repository:

```bash
git clone https://github.com/DaRealPSL/ink-extension.git
cd ink-extension
```

Install dependencies:

```bash
npm install
```

### Running the Extension

Open the project in Visual Studio Code:

```bash
code .
```

Press `F5` to launch an Extension Development Host with Inkmark loaded.

### Building

Compile the TypeScript source:

```bash
npm run compile
```

Watch for changes during development:

```bash
npm run watch
```

Run the unit tests:

```bash
npm test
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the source is organized.

*Available scripts may change as development progresses.*

## Roadmap

Inkmark is intended to evolve into a comprehensive comment management toolkit.

### Foundation
- [x] Establish the extension architecture.
- [x] Implement comment detection.
- [x] Implement comment categorization.
- [x] Support common programming languages.
- [x] Introduce workspace-wide scanning.

### Interface & Navigation
- [x] Implement the Comment Explorer.
- [x] Organize comments by file and category.
- [x] Add comment navigation.
- [x] Implement category filtering.
- [x] Introduce workspace statistics.

### Visual Enhancements
- [x] Implement configurable comment highlighting.
- [x] Add inline decorations.
- [x] Introduce customizable category colors.
- [x] Add priority indicators.

### Utilities
- [x] Implement comment templates.
- [x] Add quick-insert commands.
- [x] Implement comment formatting.
- [x] Introduce configurable keyboard shortcuts.

### Advanced Management
- [ ] Implement comment statuses.
- [ ] Add pinned comments.
- [ ] Introduce stale comment detection.
- [ ] Explore Git integration.
- [ ] Implement bulk comment management.

## Design Principles

Inkmark follows a few core principles:

**1. Developer Experience First**

Features should improve existing workflows rather than introduce unnecessary complexity.

**2. Non-Intrusive by Design**

Visual enhancements should remain useful without overwhelming the editor.

**3. Customizable**

Developers should be able to adapt Inkmark to their personal preferences and coding conventions.

**4. Performance Conscious**

Workspace scanning and editor decorations should remain efficient, including in larger projects.

**5. Native Integration**

Inkmark should feel like a natural extension of Visual Studio Code rather than a separate application.

## Contributing

Contributions, suggestions, and bug reports are welcome.

If you encounter an issue or have an idea for improving Inkmark, consider opening a GitHub issue.

When contributing code, please aim to:

- Follow the existing project architecture.
- Maintain consistent TypeScript conventions.
- Avoid unnecessary dependencies.
- Include relevant tests for new functionality.
- Keep changes focused and maintainable.

## License

This project is distributed under the terms of its license.

See [LICENSE](LICENSE) for additional information.