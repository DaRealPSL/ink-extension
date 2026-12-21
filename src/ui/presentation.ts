/** Shared labels and icons for annotations in the views and pickers. */

import * as vscode from 'vscode';
import { Annotation, Priority } from '../core/categories';

const CATEGORY_ICONS: Record<string, string> = {
  TODO: 'checklist',
  FIXME: 'tools',
  BUG: 'bug',
  HACK: 'flame',
  WARNING: 'warning',
  NOTE: 'note',
};

export function categoryIconId(category: string): string {
  return CATEGORY_ICONS[category] ?? 'comment';
}

export function categoryIcon(category: string): vscode.ThemeIcon {
  return new vscode.ThemeIcon(categoryIconId(category));
}

const PRIORITY_ICONS: Record<Priority, string> = { high: 'arrow-up', medium: 'dash', low: 'arrow-down' };

export function priorityIconId(priority: Priority): string {
  return PRIORITY_ICONS[priority];
}

export function priorityLabel(priority: Priority): string {
  return priority[0].toUpperCase() + priority.slice(1);
}

/** The annotation's text, or its tag when it has none. */
export function annotationLabel(annotation: Annotation): string {
  return annotation.text || annotation.tag;
}

/** `TAG(owner)` as written. */
export function annotationTag(annotation: Annotation): string {
  return annotation.owner ? `${annotation.tag}(${annotation.owner})` : annotation.tag;
}

/** One-based line number for display. */
export function displayLine(annotation: Annotation): number {
  return annotation.start.line + 1;
}

export function relativePath(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri);
}

export function annotationTooltip(uri: vscode.Uri, annotation: Annotation): vscode.MarkdownString {
  const tooltip = new vscode.MarkdownString();
  tooltip.appendMarkdown('**');
  tooltip.appendText(annotationTag(annotation));
  tooltip.appendMarkdown('** ');
  tooltip.appendText(annotation.text);
  tooltip.appendMarkdown('\n\n');
  tooltip.appendText(`${relativePath(uri)}:${displayLine(annotation)} · ${annotation.priority} priority`);
  return tooltip;
}

/** Opens a file with the cursor at the start of an annotation. */
export async function revealAnnotation(uri: vscode.Uri, annotation: Pick<Annotation, 'start'>): Promise<void> {
  const position = new vscode.Position(annotation.start.line, annotation.start.character);
  const editor = await vscode.window.showTextDocument(uri, { selection: new vscode.Range(position, position) });
  editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}
