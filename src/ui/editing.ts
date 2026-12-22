/** Commands that write comments: quick insert, templates and formatting. */

import * as vscode from 'vscode';
import { DEFAULT_CATEGORIES } from '../core/categories';
import { formatComments, OffsetEdit } from '../core/formatter';
import { LanguageSyntax, resolveLanguage } from '../core/languages';
import { detectComments } from '../core/lexer';
import { findInsertPoint, renderAnnotation, renderTemplate } from '../core/templates';
import { WorkspaceScanner } from '../workspace/scanner';
import { categoryIconId } from './presentation';

const EXTENSION_ID = 'darealpsl.inkmark';

export function registerEditingCommands(scanner: WorkspaceScanner): vscode.Disposable[] {
  const register = vscode.commands.registerCommand;
  return [
    register('inkmark.insertAnnotation', (args?: { category?: unknown }) => insertAnnotation(scanner, args?.category)),
    ...DEFAULT_CATEGORIES.map(({ id }) =>
      register(`inkmark.insert.${id.toLowerCase()}`, () => insertAnnotation(scanner, id)),
    ),
    register('inkmark.insertTemplate', (args?: { name?: unknown }) => insertTemplate(scanner, args?.name)),
    register('inkmark.formatComments', () => formatActiveEditor(scanner)),
    register('inkmark.configureShortcuts', () =>
      vscode.commands.executeCommand('workbench.action.openGlobalKeybindings', `@ext:${EXTENSION_ID}`),
    ),
    vscode.workspace.onWillSaveTextDocument((event) => {
      // Like the editor's own format on save, leave delayed auto saves alone.
      if (scanner.currentConfig.format.onSave && event.reason !== vscode.TextDocumentSaveReason.AfterDelay) {
        event.waitUntil(Promise.resolve(toTextEdits(event.document, formatEdits(event.document, scanner) ?? [])));
      }
    }),
  ];
}

/** The active editor and its language, or undefined after telling the user why not. */
function activeTarget(): { editor: vscode.TextEditor; syntax: LanguageSyntax } | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showInformationMessage('Inkmark: Open a file first.');
    return undefined;
  }
  const syntax = resolveLanguage(editor.document.languageId, editor.document.uri.path);
  if (!syntax) {
    void vscode.window.showInformationMessage(`Inkmark: Comments in ${editor.document.languageId} files are not supported yet.`);
    return undefined;
  }
  return { editor, syntax };
}

/** @param id Category to insert. Asks for one when it is left out. */
async function insertAnnotation(scanner: WorkspaceScanner, id: unknown): Promise<void> {
  const target = activeTarget();
  if (!target) {
    return;
  }
  const { categories } = scanner.currentConfig;
  let category = categories.find((c) => c.id === id);
  if (!category && id !== undefined) {
    void vscode.window.showInformationMessage(`Inkmark: There is no enabled category "${String(id)}".`);
    return;
  }
  category ??= (
    await vscode.window.showQuickPick(
      categories.map((c) => ({
        label: `$(${categoryIconId(c.id)}) ${c.label}`,
        description: c.keywords.join(', '),
        category: c,
      })),
      { title: 'Insert Annotation', placeHolder: 'Select a category', matchOnDescription: true },
    )
  )?.category;
  if (category) {
    await insertComment(target.editor, target.syntax, renderAnnotation(category, target.syntax));
  }
}

/** @param name Template to insert. Asks for one when it is left out. */
async function insertTemplate(scanner: WorkspaceScanner, name: unknown): Promise<void> {
  const target = activeTarget();
  if (!target) {
    return;
  }
  const { templates } = scanner.currentConfig;
  let template = templates.find((t) => t.name === name);
  if (!template && name !== undefined) {
    void vscode.window.showInformationMessage(`Inkmark: There is no template "${String(name)}".`);
    return;
  }
  template ??= (
    await vscode.window.showQuickPick(
      templates.map((t) => ({ label: t.name, description: t.description, template: t })),
      { title: 'Insert Comment Template', placeHolder: 'Select a template', matchOnDescription: true },
    )
  )?.template;
  if (template) {
    await insertComment(target.editor, target.syntax, renderTemplate(template, target.syntax));
  }
}

async function insertComment(editor: vscode.TextEditor, syntax: LanguageSyntax, snippet: string): Promise<void> {
  const text = editor.document.getText();
  const point = findInsertPoint(text.split(/\r?\n/), editor.selection.start.line, detectComments(text, syntax));
  const body = { inline: snippet, above: `${snippet}\n`, below: `\n${snippet}` }[point.placement];
  // VS Code indents the following lines, including the pushed-down one, like the first.
  await editor.insertSnippet(new vscode.SnippetString(body), new vscode.Position(point.line, point.character));
}

async function formatActiveEditor(scanner: WorkspaceScanner): Promise<void> {
  const target = activeTarget();
  if (!target) {
    return;
  }
  const { editor } = target;
  const { document } = editor;
  const all = formatEdits(document, scanner);
  if (!all) {
    void vscode.window.showInformationMessage('Inkmark: This file is larger than inkmark.scan.maxFileSize.');
    return;
  }
  const selections = editor.selections.filter((selection) => !selection.isEmpty);
  const edits = toTextEdits(document, all).filter(
    ({ range }) =>
      selections.length === 0 || selections.some((s) => range.start.line <= s.end.line && range.end.line >= s.start.line),
  );
  if (edits.length > 0) {
    await editor.edit((builder) => edits.forEach((edit) => builder.replace(edit.range, edit.newText)));
  }
  const result = edits.length === 0 ? 'Comments are already formatted' : `Formatted ${edits.length} comment${edits.length === 1 ? '' : 's'}`;
  vscode.window.setStatusBarMessage(`Inkmark: ${result}`, 3000);
}

/** Returns undefined for unsupported languages and oversized documents. */
function formatEdits(document: vscode.TextDocument, scanner: WorkspaceScanner): OffsetEdit[] | undefined {
  const syntax = resolveLanguage(document.languageId, document.uri.path);
  const { format, scan } = scanner.currentConfig;
  const text = syntax ? document.getText() : '';
  if (!syntax || text.length > scan.maxFileSize) {
    return undefined;
  }
  return formatComments(text, syntax, scanner.currentCategorizer, format);
}

function toTextEdits(document: vscode.TextDocument, edits: readonly OffsetEdit[]): vscode.TextEdit[] {
  return edits.map(({ start, end, text }) =>
    vscode.TextEdit.replace(new vscode.Range(document.positionAt(start), document.positionAt(end)), text),
  );
}
