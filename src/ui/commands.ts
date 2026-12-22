/** Commands for navigating annotations and controlling the Comment Explorer. */

import * as vscode from 'vscode';
import { CommentIndex } from '../core/commentIndex';
import { Priority, PRIORITIES } from '../core/categories';
import { comparePositions, FileAnnotations, passesFilter, visibleFiles } from '../core/explorerModel';
import { Direction, findAdjacentAnnotation } from '../core/navigation';
import { computeStatistics } from '../core/statistics';
import { WorkspaceScanner } from '../workspace/scanner';
import { ExplorerState } from './explorerState';
import { annotationLabel, annotationTag, categoryIconId, displayLine, priorityIconId, priorityLabel, relativePath, revealAnnotation } from './presentation';

export function registerCommands(index: CommentIndex, scanner: WorkspaceScanner, state: ExplorerState): vscode.Disposable[] {
  const register = vscode.commands.registerCommand;
  return [
    register('inkmark.openAnnotation', (uri: string, line: number, character: number) =>
      revealAnnotation(vscode.Uri.parse(uri), { start: { line, character } }),
    ),
    register('inkmark.nextAnnotation', () => navigate('next', index, scanner, state)),
    register('inkmark.previousAnnotation', () => navigate('previous', index, scanner, state)),
    register('inkmark.goToAnnotation', () => goToAnnotation(index, scanner, state)),

    register('inkmark.explorer.groupByFile', () => state.setGroupBy('file')),
    register('inkmark.explorer.groupByCategory', () => state.setGroupBy('category')),
    register('inkmark.explorer.filter', () => pickFilter(index, scanner, state)),
    register('inkmark.explorer.editFilter', () => pickFilter(index, scanner, state)),
    register('inkmark.explorer.clearFilter', () => state.setFilter({})),
    register('inkmark.explorer.showOnlyCategory', async (category: string) => {
      const others = scanner.currentConfig.categories.map((c) => c.id).filter((id) => id !== category);
      state.setFilter({ hiddenCategories: new Set(others) });
      await vscode.commands.executeCommand('inkmark.explorer.focus');
    }),
    register('inkmark.explorer.showOnlyPriority', async (priority: Priority) => {
      state.setFilter({ hiddenPriorities: new Set(PRIORITIES.filter((p) => p !== priority)) });
      await vscode.commands.executeCommand('inkmark.explorer.focus');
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
    .filter((annotation) => passesFilter(annotation, state.filter))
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
    vscode.window.setStatusBarMessage(`Inkmark: No ${direction} annotation`, 3000);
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
        description: `${annotationTag(annotation)} - ${path}:${displayLine(annotation)}`,
        uri,
        start: annotation.start,
      });
    }
  }
  if (items.length === 0) {
    void vscode.window.showInformationMessage('Inkmark: No annotations found.');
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

interface FilterPick extends vscode.QuickPickItem {
  category?: string;
  priority?: Priority;
}

async function pickFilter(index: CommentIndex, scanner: WorkspaceScanner, state: ExplorerState) {
  const { categories } = scanner.currentConfig;
  const { hiddenCategories, hiddenPriorities } = state.filter;
  const stats = computeStatistics(index.all(), categories);
  const items: FilterPick[] = [
    { label: 'Categories', kind: vscode.QuickPickItemKind.Separator },
    ...categories.map(({ id, label }) => ({
      label: `$(${categoryIconId(id)}) ${label}`,
      description: `${id} - ${stats.byCategory.find((c) => c.category === id)?.count ?? 0}`,
      picked: !hiddenCategories.has(id),
      category: id,
    })),
    { label: 'Priorities', kind: vscode.QuickPickItemKind.Separator },
    ...PRIORITIES.map((priority) => ({
      label: `$(${priorityIconId(priority)}) ${priorityLabel(priority)}`,
      description: String(stats.byPriority[priority]),
      picked: !hiddenPriorities.has(priority),
      priority,
    })),
  ];
  const picked = await vscode.window.showQuickPick(items, {
    title: 'Filter Annotations',
    placeHolder: 'Select the categories and priorities to show in the Comment Explorer',
    canPickMany: true,
  });
  if (picked) {
    state.setFilter({
      hiddenCategories: new Set(categories.map((c) => c.id).filter((id) => !picked.some((p) => p.category === id))),
      hiddenPriorities: new Set(PRIORITIES.filter((priority) => !picked.some((p) => p.priority === priority))),
    });
  }
}
