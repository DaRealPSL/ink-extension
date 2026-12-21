/**
 * View state shared by the Comment Explorer, the Overview and navigation:
 * the grouping mode and the category filter. Persisted per workspace and
 * mirrored into context keys for menu `when` clauses.
 */

import * as vscode from 'vscode';
import { AnnotationFilter, GroupBy, isFilterActive } from '../core/explorerModel';

const GROUP_BY_KEY = 'ink.explorer.groupBy';
const HIDDEN_KEY = 'ink.explorer.hiddenCategories';

export class ExplorerState implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  private groupByValue: GroupBy;
  private hidden: Set<string>;

  constructor(private readonly memento: vscode.Memento) {
    this.groupByValue = memento.get<GroupBy>(GROUP_BY_KEY) === 'category' ? 'category' : 'file';
    this.hidden = new Set(memento.get<string[]>(HIDDEN_KEY) ?? []);
    this.updateContext();
  }

  get groupBy(): GroupBy {
    return this.groupByValue;
  }

  get filter(): AnnotationFilter {
    return { hiddenCategories: this.hidden };
  }

  get hiddenCategories(): ReadonlySet<string> {
    return this.hidden;
  }

  setGroupBy(groupBy: GroupBy): void {
    if (groupBy !== this.groupByValue) {
      this.groupByValue = groupBy;
      void this.memento.update(GROUP_BY_KEY, groupBy);
      this.fire();
    }
  }

  setHiddenCategories(categories: Iterable<string>): void {
    this.hidden = new Set(categories);
    void this.memento.update(HIDDEN_KEY, [...this.hidden]);
    this.fire();
  }

  dispose(): void {
    this.changed.dispose();
  }

  private fire(): void {
    this.updateContext();
    this.changed.fire();
  }

  private updateContext(): void {
    void vscode.commands.executeCommand('setContext', 'ink.groupBy', this.groupByValue);
    void vscode.commands.executeCommand('setContext', 'ink.filterActive', isFilterActive(this.filter));
  }
}
