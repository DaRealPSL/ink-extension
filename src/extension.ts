/**
 * Extension entry point: wires the comment index, the workspace scanner and
 * the commands together.
 */

import * as vscode from 'vscode';
import { CommentIndex } from './core/commentIndex';
import { WorkspaceScanner } from './workspace/scanner';

/** Public API returned from `activate`, for tests and future features. */
export interface InkApi {
  index: CommentIndex;
  scanner: WorkspaceScanner;
}

export function activate(context: vscode.ExtensionContext): InkApi {
  const log = vscode.window.createOutputChannel('Ink', { log: true });
  const index = new CommentIndex();
  const scanner = new WorkspaceScanner(index, log);
  context.subscriptions.push(log, scanner);

  context.subscriptions.push(
    vscode.commands.registerCommand('ink.scanWorkspace', async () => {
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Ink: Scanning workspace comments', cancellable: true },
        (_progress, token) => scanner.scanWorkspace(token),
      );
      if (result.cancelled) {
        return;
      }
      const stats = index.statistics();
      log.info(`Index: ${stats.files} files, ${stats.comments} comments, ${stats.annotations} annotations.`);
      for (const category of scanner.currentConfig.categories) {
        log.info(`  ${category.id}: ${stats.byCategory[category.id] ?? 0}`);
      }
      log.show(true);
      void vscode.window.showInformationMessage(
        `Ink found ${stats.annotations} annotations in ${stats.comments} comments across ${stats.files} files.`,
      );
    }),
  );

  scanner.start();
  if (scanner.currentConfig.scan.onStartup) {
    void vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: 'Ink: Scanning comments' },
      () => scanner.scanWorkspace(),
    );
  }

  return { index, scanner };
}

export function deactivate(): void {
  // Everything is disposed through the extension context.
}
