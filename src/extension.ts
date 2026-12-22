/**
 * Extension entry point: wires the comment index, the workspace scanner, the
 * views, the editor decorations and the commands together.
 */

import * as vscode from 'vscode';
import { CommentIndex } from './core/commentIndex';
import { registerCommands } from './ui/commands';
import { CommentExplorer } from './ui/commentExplorer';
import { EditorDecorator } from './ui/editorDecorator';
import { registerEditingCommands } from './ui/editing';
import { ExplorerState } from './ui/explorerState';
import { OverviewView } from './ui/overview';
import { WorkspaceScanner } from './workspace/scanner';

/** Public API returned from `activate`, for tests and future features. */
export interface InkmarkApi {
  index: CommentIndex;
  scanner: WorkspaceScanner;
  state: ExplorerState;
  explorer: CommentExplorer;
  overview: OverviewView;
}

export function activate(context: vscode.ExtensionContext): InkmarkApi {
  const log = vscode.window.createOutputChannel('Inkmark', { log: true });
  const index = new CommentIndex();
  const scanner = new WorkspaceScanner(index, log);
  const state = new ExplorerState(context.workspaceState);
  context.subscriptions.push(log, scanner, state);

  const explorer = new CommentExplorer(index, scanner, state);
  const overview = new OverviewView(index, scanner);
  context.subscriptions.push(
    explorer,
    overview,
    new EditorDecorator(scanner, context.extensionUri),
    scanner.onDidChangeScanning((scanning) => {
      void vscode.commands.executeCommand('setContext', 'inkmark.scanning', scanning);
    }),
    ...registerCommands(index, scanner, state),
    ...registerEditingCommands(scanner),
    vscode.commands.registerCommand('inkmark.scanWorkspace', () => scanWithProgress(scanner, index, log)),
  );

  scanner.start();
  if (scanner.currentConfig.scan.onStartup) {
    void scanWithProgress(scanner, index, log);
  }

  return { index, scanner, state, explorer, overview };
}

export function deactivate(): void {
  // Everything is disposed through the extension context.
}

async function scanWithProgress(scanner: WorkspaceScanner, index: CommentIndex, log: vscode.LogOutputChannel) {
  const result = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: 'Inkmark: Scanning comments' },
    () => scanner.scanWorkspace(),
  );
  if (!result.cancelled) {
    const stats = index.statistics();
    log.info(`Index: ${stats.files} files, ${stats.comments} comments, ${stats.annotations} annotations.`);
  }
  return result;
}
