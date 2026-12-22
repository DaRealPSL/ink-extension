/**
 * View state shared by the Comment Explorer, the Overview and navigation:
 * the grouping mode and the annotation filter. Persisted per workspace and
 * mirrored into context keys for menu `when` clauses.
 */

import * as vscode from 'vscode';
import { Priority } from '../core/categories';
import { AnnotationFilter, GroupBy, isFilterActive, NO_FILTER } from '../core/explorerModel';

const GROUP_BY_KEY = 'inkmark.explorer.groupBy';
const HIDDEN_CATEGORIES_KEY = 'inkmark.explorer.hiddenCategories';
const HIDDEN_PRIORITIES_KEY = 'inkmark.explorer.hiddenPriorities';

export class ExplorerState implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  private groupByValue: GroupBy;
  private filterValue: AnnotationFilter;

  constructor(private readonly memento: vscode.Memento) {
    this.groupByValue = memento.get<GroupBy>(GROUP_BY_KEY) === 'category' ? 'category' : 'file';
    this.filterValue = {
      hiddenCategories: new Set(memento.get<string[]>(HIDDEN_CATEGORIES_KEY) ?? []),
      hiddenPriorities: new Set(memento.get<Priority[]>(HIDDEN_PRIORITIES_KEY) ?? []),
    };
    this.updateContext();
  }

  get groupBy(): GroupBy {
    return this.groupByValue;
  }

  get filter(): AnnotationFilter {
    return this.filterValue;
  }

  setGroupBy(groupBy: GroupBy): void {
    if (groupBy !== this.groupByValue) {
      this.groupByValue = groupBy;
      void this.memento.update(GROUP_BY_KEY, groupBy);
      this.fire();
    }
  }

  /** Replaces the whole filter. Parts left out of `filter` hide nothing. */
  setFilter(filter: Partial<AnnotationFilter>): void {
    this.filterValue = { ...NO_FILTER, ...filter };
    void this.memento.update(HIDDEN_CATEGORIES_KEY, [...this.filterValue.hiddenCategories]);
    void this.memento.update(HIDDEN_PRIORITIES_KEY, [...this.filterValue.hiddenPriorities]);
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
    void vscode.commands.executeCommand('setContext', 'inkmark.groupBy', this.groupByValue);
    void vscode.commands.executeCommand('setContext', 'inkmark.filterActive', isFilterActive(this.filter));
  }
}
