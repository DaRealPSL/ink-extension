/**
 * The Comment Explorer: a tree of the workspace's annotations, grouped by
 * file or by category, honoring the annotation filter.
 */

import * as vscode from 'vscode';
import { Annotation, PRIORITIES } from '../core/categories';
import { CommentIndex } from '../core/commentIndex';
import { CategoryGroup, FileAnnotations, groupByCategory, isFilterActive, visibleFiles } from '../core/explorerModel';
import { WorkspaceScanner } from '../workspace/scanner';
import { ExplorerState } from './explorerState';
import { annotationLabel, annotationTag, annotationTooltip, categoryIcon, displayLine, relativePath } from './presentation';

/** Delay that batches index updates during a scan into one refresh. */
const REFRESH_DEBOUNCE_MS = 250;

type Node =
  | { kind: 'category'; id: string; group: CategoryGroup }
  | { kind: 'file'; id: string; file: FileAnnotations }
  | { kind: 'annotation'; id: string; uri: string; annotation: Annotation };

export class CommentExplorer implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  private readonly view: vscode.TreeView<Node>;
  private readonly disposables: vscode.Disposable[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly index: CommentIndex,
    private readonly scanner: WorkspaceScanner,
    private readonly state: ExplorerState,
  ) {
    this.view = vscode.window.createTreeView('inkmark.explorer', { treeDataProvider: this, showCollapseAll: true });
    this.disposables.push(
      this.view,
      this.changed,
      index.onDidChange(() => this.scheduleRefresh()),
      state.onDidChange(() => this.refresh()),
      scanner.onDidChangeConfig(() => this.refresh()),
      scanner.onDidChangeScanning((scanning) => {
        this.view.message = scanning ? 'Scanning workspace…' : undefined;
      }),
    );
    this.updateHeader();
  }

  refresh(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.changed.fire(undefined);
    this.updateHeader();
  }

  getTreeItem(node: Node): vscode.TreeItem {
    switch (node.kind) {
      case 'category': {
        const definition = this.scanner.currentConfig.categories.find((c) => c.id === node.group.category);
        const item = new vscode.TreeItem(definition?.label ?? node.group.category, vscode.TreeItemCollapsibleState.Expanded);
        item.id = node.id;
        item.description = String(node.group.count);
        item.iconPath = categoryIcon(node.group.category);
        item.contextValue = 'category';
        return item;
      }
      case 'file': {
        const uri = vscode.Uri.parse(node.file.uri);
        const state =
          this.state.groupBy === 'file' ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
        const item = new vscode.TreeItem(uri, state);
        item.id = node.id;
        const path = relativePath(uri);
        const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        const count = String(node.file.annotations.length);
        item.description = folder ? `${folder} - ${count}` : count;
        item.iconPath = vscode.ThemeIcon.File;
        item.contextValue = 'file';
        return item;
      }
      case 'annotation': {
        const uri = vscode.Uri.parse(node.uri);
        const { annotation } = node;
        const item = new vscode.TreeItem(annotationLabel(annotation), vscode.TreeItemCollapsibleState.None);
        item.id = node.id;
        item.description =
          this.state.groupBy === 'file'
            ? `${annotationTag(annotation)} - line ${displayLine(annotation)}`
            : `line ${displayLine(annotation)}`;
        item.tooltip = annotationTooltip(uri, annotation);
        item.iconPath = categoryIcon(annotation.category);
        item.contextValue = 'annotation';
        item.command = {
          command: 'inkmark.openAnnotation',
          title: 'Open Annotation',
          arguments: [node.uri, annotation.start.line, annotation.start.character],
        };
        return item;
      }
    }
  }

  getChildren(node?: Node): Node[] {
    if (!node) {
      const files = visibleFiles(this.index.all(), this.state.filter);
      if (this.state.groupBy === 'file') {
        return files.map((file) => ({ kind: 'file', id: `file:${file.uri}`, file }));
      }
      const order = this.scanner.currentConfig.categories.map((c) => c.id);
      return groupByCategory(files, order).map((group) => ({ kind: 'category', id: `category:${group.category}`, group }));
    }
    switch (node.kind) {
      case 'category':
        return node.group.files.map((file) => ({ kind: 'file', id: `${node.id}/${file.uri}`, file }));
      case 'file':
        return node.file.annotations.map((annotation) => ({
          kind: 'annotation',
          id: `${node.id}#${annotation.start.line}:${annotation.start.character}`,
          uri: node.file.uri,
          annotation,
        }));
      case 'annotation':
        return [];
    }
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    for (const disposable of this.disposables.splice(0)) {
      disposable.dispose();
    }
  }

  private scheduleRefresh(): void {
    if (!this.timer) {
      this.timer = setTimeout(() => this.refresh(), REFRESH_DEBOUNCE_MS);
    }
  }

  private updateHeader(): void {
    const files = visibleFiles(this.index.all(), this.state.filter);
    const count = files.reduce((sum, file) => sum + file.annotations.length, 0);
    this.view.badge = count > 0 ? { value: count, tooltip: `${count} annotations` } : undefined;
    if (isFilterActive(this.state.filter)) {
      const { hiddenCategories, hiddenPriorities } = this.state.filter;
      const categories = this.scanner.currentConfig.categories.map((c) => c.id);
      const shownCategories = categories.filter((id) => !hiddenCategories.has(id));
      const shownPriorities = PRIORITIES.filter((priority) => !hiddenPriorities.has(priority));
      const parts: string[] = [];
      if (shownCategories.length < categories.length) {
        parts.push(shownCategories.join(', '));
      }
      if (shownPriorities.length < PRIORITIES.length) {
        parts.push(`${shownPriorities.join(', ')} priority`);
      }
      const hidesAll = shownCategories.length === 0 || shownPriorities.length === 0;
      this.view.description = hidesAll ? 'Everything hidden' : parts.length > 0 ? `Showing ${parts.join(' - ')}` : undefined;
    } else {
      this.view.description = undefined;
    }
  }
}
