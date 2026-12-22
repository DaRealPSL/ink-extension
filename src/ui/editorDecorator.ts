/**
 * Draws annotations in the visible editors: category highlighting, inline
 * labels and priority icons in the gutter.
 */

import * as vscode from 'vscode';
import { Priority, PRIORITIES, TextRange } from '../core/categories';
import { planDecorations } from '../core/decorationPlan';
import { WorkspaceScanner } from '../workspace/scanner';

/** Delay before redrawing after an edit. Existing decorations move with the text meanwhile. */
const EDIT_DEBOUNCE_MS = 100;
/** A column beyond the end of any line. */
const PAST_LINE_END = 1e6;
/** Two hex digits appended to a category color for the tag background. */
const BACKGROUND_ALPHA = '26';

interface DecorationTypes {
  tags: Map<string, vscode.TextEditorDecorationType>;
  texts: Map<string, vscode.TextEditorDecorationType>;
  gutter: Map<Priority, vscode.TextEditorDecorationType>;
  inline: vscode.TextEditorDecorationType;
}

export class EditorDecorator implements vscode.Disposable {
  private types: DecorationTypes;
  private readonly timers = new Map<vscode.TextDocument, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly scanner: WorkspaceScanner, private readonly extensionUri: vscode.Uri) {
    this.types = this.createTypes();
    this.disposables.push(
      vscode.window.onDidChangeVisibleTextEditors(() => this.refresh()),
      vscode.workspace.onDidChangeTextDocument((event) => this.schedule(event.document)),
      // Changing a document's language reopens it without changing the visible editors.
      vscode.workspace.onDidOpenTextDocument((document) => this.schedule(document)),
      scanner.onDidChangeConfig(() => {
        this.disposeTypes();
        this.types = this.createTypes();
        this.refresh();
      }),
    );
    this.refresh();
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.disposeTypes();
    for (const disposable of this.disposables.splice(0)) {
      disposable.dispose();
    }
  }

  private refresh(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      this.decorate(editor);
    }
  }

  private schedule(document: vscode.TextDocument): void {
    clearTimeout(this.timers.get(document));
    this.timers.set(
      document,
      setTimeout(() => {
        this.timers.delete(document);
        vscode.window.visibleTextEditors.filter((editor) => editor.document === document).forEach((editor) => this.decorate(editor));
      }, EDIT_DEBOUNCE_MS),
    );
  }

  private decorate(editor: vscode.TextEditor): void {
    const { categories, decorations } = this.scanner.currentConfig;
    const plan = planDecorations(this.scanner.analyzeDocument(editor.document) ?? [], categories, decorations);

    // Types without ranges are set too, which clears what they drew before.
    for (const [category, type] of this.types.tags) {
      editor.setDecorations(type, (plan.tags.get(category) ?? []).map(toRange));
    }
    for (const [category, type] of this.types.texts) {
      editor.setDecorations(type, (plan.texts.get(category) ?? []).map(toRange));
    }
    for (const [priority, type] of this.types.gutter) {
      editor.setDecorations(type, (plan.gutter.get(priority) ?? []).map((line) => new vscode.Range(line, 0, line, 0)));
    }
    editor.setDecorations(
      this.types.inline,
      plan.inline.map(({ line, text }) => {
        // VS Code moves this back to the line's end when it draws. The real end could be
        // outdated by then, which would put the label before the last typed letter.
        const end = new vscode.Position(line, PAST_LINE_END);
        return { range: new vscode.Range(end, end), renderOptions: { after: { contentText: text } } };
      }),
    );
  }

  private createTypes(): DecorationTypes {
    const { categories, tagStyle } = this.scanner.currentConfig;
    const create = vscode.window.createTextEditorDecorationType;
    const rangeBehavior = vscode.DecorationRangeBehavior.ClosedClosed;
    const tag = (color: string): vscode.ThemableDecorationRenderOptions => ({
      color,
      backgroundColor: tagStyle.background ? color + BACKGROUND_ALPHA : undefined,
      overviewRulerColor: tagStyle.overviewRuler ? color : undefined,
    });
    return {
      tags: new Map(
        categories.map(({ id, color }) => [
          id,
          create({
            rangeBehavior,
            borderRadius: '3px',
            fontWeight: tagStyle.bold ? 'bold' : undefined,
            overviewRulerLane: vscode.OverviewRulerLane.Center,
            light: tag(color.light),
            dark: tag(color.dark),
          }),
        ]),
      ),
      texts: new Map(
        categories.map(({ id, color }) => [
          id,
          create({ rangeBehavior, light: { color: color.light }, dark: { color: color.dark } }),
        ]),
      ),
      gutter: new Map(
        PRIORITIES.map((priority) => [
          priority,
          create({
            gutterIconPath: vscode.Uri.joinPath(this.extensionUri, 'media', `priority-${priority}.svg`),
            gutterIconSize: 'contain',
          }),
        ]),
      ),
      inline: create({
        rangeBehavior,
        after: {
          margin: '0 0 0 2em',
          color: new vscode.ThemeColor('editorCodeLens.foreground'),
          fontStyle: 'italic',
        },
      }),
    };
  }

  private disposeTypes(): void {
    const { tags, texts, gutter, inline } = this.types;
    for (const type of [...tags.values(), ...texts.values(), ...gutter.values(), inline]) {
      type.dispose();
    }
  }
}

function toRange({ start, end }: TextRange): vscode.Range {
  return new vscode.Range(start.line, start.character, end.line, end.character);
}
