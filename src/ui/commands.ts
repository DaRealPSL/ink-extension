/** Commands for navigating annotations and controlling the Comment Explorer. */

import * as vscode from 'vscode';
import { CommentIndex } from '../core/commentIndex';
import { comparePositions, FileAnnotations, visibleFiles } from '../core/explorerModel';
import { Direction, findAdjacentAnnotation } from '../core/navigation';
import { WorkspaceScanner } from '../workspace/scanner';
import { ExplorerState } from './explorerState';
import { annotationLabel, annotationTag, categoryIconId, displayLine, relativePath, revealAnnotation } from './presentation';

export function registerCommands(index: CommentIndex, scanner: WorkspaceScanner, state: ExplorerState): vscode.Disposable[] {
  const register = vscode.commands.registerCommand;
  return [
    register('ink.openAnnotation', (uri: string, line: number, character: number) =>
      revealAnnotation(vscode.Uri.parse(uri), { start: { line, character } }),
    ),
    register('ink.nextAnnotation', () => navigate('next', index, scanner, state)),
    register('ink.previousAnnotation', () => navigate('previous', index, scanner, state)),
    register('ink.goToAnnotation', () => goToAnnotation(index, scanner, state)),

    register('ink.explorer.groupByFile', () => state.setGroupBy('file')),
    register('ink.explorer.groupByCategory', () => state.setGroupBy('category')),
    register('ink.explorer.filter', () => pickCategories(index, scanner, state)),
    register('ink.explorer.editFilter', () => pickCategories(index, scanner, state)),
    register('ink.explorer.clearFilter', () => state.setHiddenCategories([])),
    register('ink.explorer.showOnlyCategory', async (category: string) => {
      const all = new Set([...scanner.currentConfig.categories.map((c) => c.id), ...state.hiddenCategories]);
      all.delete(category);
      state.setHiddenCategories(all);
      await vscode.commands.executeCommand('ink.explorer.focus');
    }),
  ];
}

/**
 * The filtered annotations of the workspace, with the active document's
 * entry re-analyzed so that navigation sees edits the index has not caught
 * up with yet.
 */
function currentFiles(index: CommentIndex, scanner: WorkspaceScanner, state: ExplorerState): FileAnnotations[] {
  const files = visibleFiles(index.all(), state.filter);
  const document = vscode.window.activeTextEditor?.document;
  const fresh = document && scanner.analyzeDocument(document);
  if (!document || !fresh) {
    return files;
  }
  const uri = document.uri.toString();
  const annotations = fresh
    .filter((annotation) => !state.hiddenCategories.has(annotation.category))
    .sort((a, b) => comparePositions(a.start, b.start));
  const others = files.filter((file) => file.uri !== uri);
  if (annotations.length === 0) {
    return others;
  }
  return [...others, { uri, annotations }].sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
}

async function navigate(direction: Direction, index: CommentIndex, scanner: WorkspaceScanner, state: ExplorerState) {
  const editor = vscode.window.activeTextEditor;
  const current = editor
    ? {
        uri: editor.document.uri.toString(),
        position: { line: editor.selection.active.line, character: editor.selection.active.character },
      }
    : // Without an editor, start from before the first file (or after the last one).
      { uri: direction === 'next' ? '' : '\uffff', position: { line: 0, character: 0 } };

  const options = scanner.currentConfig.navigation;
  const target = findAdjacentAnnotation(currentFiles(index, scanner, state), current, direction, {
    ...options,
    acrossFiles: options.acrossFiles || !editor,
  });
  if (!target) {
    vscode.window.setStatusBarMessage(`Ink: No ${direction} annotation`, 3000);
    return;
  }
  await revealAnnotation(vscode.Uri.parse(target.uri), target.annotation);
}

interface AnnotationPick extends vscode.QuickPickItem {
  uri: vscode.Uri;
  start: { line: number; character: number };
}

async function goToAnnotation(index: CommentIndex, scanner: WorkspaceScanner, state: ExplorerState) {
  const items: AnnotationPick[] = [];
  for (const file of currentFiles(index, scanner, state)) {
    const uri = vscode.Uri.parse(file.uri);
    const path = relativePath(uri);
    for (const annotation of file.annotations) {
      items.push({
        label: `$(${categoryIconId(annotation.category)}) ${annotationLabel(annotation)}`,
        description: `${annotationTag(annotation)} · ${path}:${displayLine(annotation)}`,
        uri,
        start: annotation.start,
      });
    }
  }
  if (items.length === 0) {
    void vscode.window.showInformationMessage('Ink: No annotations found.');
    return;
  }
  const picked = await vscode.window.showQuickPick(items, {
    title: 'Go to Annotation',
    placeHolder: 'Search annotations by text, tag or file',
    matchOnDescription: true,
  });
  if (picked) {
    await revealAnnotation(picked.uri, picked);
  }
}

async function pickCategories(index: CommentIndex, scanner: WorkspaceScanner, state: ExplorerState) {
  const counts = index.statistics().byCategory;
  const items = scanner.currentConfig.categories.map((category) => ({
    label: `$(${categoryIconId(category.id)}) ${category.label}`,
    description: `${category.id} · ${counts[category.id] ?? 0}`,
    picked: !state.hiddenCategories.has(category.id),
    id: category.id,
  }));
  const picked = await vscode.window.showQuickPick(items, {
    title: 'Show Categories',
    placeHolder: 'Select the categories to show in the Comment Explorer',
    canPickMany: true,
  });
  if (picked) {
    const shown = new Set(picked.map((item) => item.id));
    state.setHiddenCategories(items.filter((item) => !shown.has(item.id)).map((item) => item.id));
  }
}
