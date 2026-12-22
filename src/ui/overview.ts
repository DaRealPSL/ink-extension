/**
 * The Workspace Overview: comment statistics for the whole workspace, by
 * category, priority, owner and file. Category and priority entries filter the
 * Comment Explorer; file entries open the file.
 */

import * as vscode from 'vscode';
import { PRIORITIES } from '../core/categories';
import { CommentIndex } from '../core/commentIndex';
import { computeStatistics, WorkspaceStatistics } from '../core/statistics';
import { WorkspaceScanner } from '../workspace/scanner';
import { categoryIcon, priorityIconId, priorityLabel, relativePath } from './presentation';

const REFRESH_DEBOUNCE_MS = 500;

interface Entry {
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  icon?: vscode.ThemeIcon;
  resourceUri?: vscode.Uri;
  command?: vscode.Command;
  children?: Entry[];
}

export class OverviewView implements vscode.TreeDataProvider<Entry>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  private readonly disposables: vscode.Disposable[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly index: CommentIndex, private readonly scanner: WorkspaceScanner) {
    const view = vscode.window.createTreeView('inkmark.overview', { treeDataProvider: this });
    this.disposables.push(
      view,
      this.changed,
      index.onDidChange(() => this.scheduleRefresh()),
      scanner.onDidChangeConfig(() => this.scheduleRefresh()),
    );
  }

  getTreeItem(entry: Entry): vscode.TreeItem {
    const item = new vscode.TreeItem(
      entry.label,
      entry.children ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None,
    );
    item.id = entry.id;
    item.description = entry.description;
    item.tooltip = entry.tooltip;
    item.iconPath = entry.icon;
    item.resourceUri = entry.resourceUri;
    item.command = entry.command;
    return item;
  }

  getChildren(entry?: Entry): Entry[] {
    if (entry) {
      return entry.children ?? [];
    }
    if (!vscode.workspace.workspaceFolders?.length) {
      return [];
    }
    return buildEntries(computeStatistics(this.index.all(), this.scanner.currentConfig.categories));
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
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.changed.fire(undefined);
      }, REFRESH_DEBOUNCE_MS);
    }
  }
}

function buildEntries(stats: WorkspaceStatistics): Entry[] {
  const percent = (count: number) =>
    stats.annotations === 0 ? '' : ` - ${Math.round((count / stats.annotations) * 100)}%`;
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

  const entries: Entry[] = [
    {
      id: 'annotations',
      label: 'Annotations',
      description: `${stats.annotations} in ${plural(stats.filesWithAnnotations, 'file')}`,
      icon: new vscode.ThemeIcon('comment-discussion'),
    },
    {
      id: 'comments',
      label: 'Comments',
      description: `${stats.comments} in ${plural(stats.files, 'scanned file')}`,
      icon: new vscode.ThemeIcon('comment'),
    },
    {
      id: 'categories',
      label: 'By Category',
      children: stats.byCategory.map(({ category, label, count }) => ({
        id: `category:${category}`,
        label,
        description: `${count}${percent(count)}`,
        tooltip: `Show only ${label} in the Comment Explorer`,
        icon: categoryIcon(category),
        command: { command: 'inkmark.explorer.showOnlyCategory', title: 'Show Only Category', arguments: [category] },
      })),
    },
    {
      id: 'priorities',
      label: 'By Priority',
      children: PRIORITIES.map((priority) => ({
        id: `priority:${priority}`,
        label: priorityLabel(priority),
        description: `${stats.byPriority[priority]}${percent(stats.byPriority[priority])}`,
        tooltip: `Show only ${priority} priority in the Comment Explorer`,
        icon: new vscode.ThemeIcon(priorityIconId(priority)),
        command: { command: 'inkmark.explorer.showOnlyPriority', title: 'Show Only Priority', arguments: [priority] },
      })),
    },
  ];

  if (stats.byOwner.length > 0) {
    entries.push({
      id: 'owners',
      label: 'By Owner',
      children: stats.byOwner.map(({ owner, count }) => ({
        id: `owner:${owner}`,
        label: owner,
        description: String(count),
        icon: new vscode.ThemeIcon('person'),
      })),
    });
  }

  if (stats.topFiles.length > 0) {
    entries.push({
      id: 'files',
      label: 'Most Annotated Files',
      children: stats.topFiles.map(({ uri, count }) => {
        const resource = vscode.Uri.parse(uri);
        return {
          id: `file:${uri}`,
          label: relativePath(resource),
          description: String(count),
          resourceUri: resource,
          icon: vscode.ThemeIcon.File,
          command: { command: 'vscode.open', title: 'Open File', arguments: [resource] },
        };
      }),
    });
  }

  return entries;
}
