/**
 * Workspace-wide scanning.
 *
 * Runs a full scan of every supported file in the workspace, then keeps the
 * index current as documents are edited and files change on disk. Open
 * documents always win over disk contents, so unsaved edits are reflected.
 */

import * as vscode from 'vscode';
import { analyzeText } from '../core/analyzer';
import { Annotation, Categorizer } from '../core/categories';
import { CommentIndex } from '../core/commentIndex';
import { GlobSet } from '../core/glob';
import { LanguageSyntax, getLanguageForPath, resolveLanguage, supportedExtensions } from '../core/languages';
import { InkmarkConfig, readConfig } from './config';

/** Delay before re-analyzing a document after an edit. */
const EDIT_DEBOUNCE_MS = 300;
/** Files read in parallel during a full scan. */
const CONCURRENCY = 16;
/** Bytes inspected to decide whether a file is binary. */
const BINARY_SNIFF_BYTES = 8000;

export interface ScanSummary {
  /** Files found and included by the scan. */
  files: number;
  /** Files left out of the index: too large, binary or unreadable. */
  skipped: number;
  durationMs: number;
  /** The scan was cancelled or superseded by a newer one. */
  cancelled: boolean;
}

type IndexResult = 'indexed' | 'skipped';

export class WorkspaceScanner implements vscode.Disposable {
  private config!: InkmarkConfig;
  private categorizer!: Categorizer;
  private excluded!: GlobSet;
  private generation = 0;
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly decoder = new TextDecoder('utf-8');
  private activeScans = 0;
  private readonly scanningEmitter = new vscode.EventEmitter<boolean>();
  private readonly configEmitter = new vscode.EventEmitter<InkmarkConfig>();
  /** Fires `true` when a full scan starts and `false` when the last one ends. */
  readonly onDidChangeScanning = this.scanningEmitter.event;
  /** Fires after settings changed and the categories were rebuilt. */
  readonly onDidChangeConfig = this.configEmitter.event;

  constructor(private readonly index: CommentIndex, private readonly log: vscode.LogOutputChannel) {
    this.applyConfig();
  }

  get currentConfig(): InkmarkConfig {
    return this.config;
  }

  /** Matches keywords according to the current settings. */
  get currentCategorizer(): Categorizer {
    return this.categorizer;
  }

  get scanning(): boolean {
    return this.activeScans > 0;
  }

  /**
   * Analyzes a document right now, bypassing the index and its debounce.
   * Returns undefined for unsupported languages and oversized documents.
   */
  analyzeDocument(document: vscode.TextDocument): Annotation[] | undefined {
    const syntax = resolveLanguage(document.languageId, document.uri.path);
    const text = syntax ? document.getText() : '';
    if (!syntax || text.length > this.config.scan.maxFileSize) {
      return undefined;
    }
    return analyzeText(text, syntax, this.categorizer).annotations;
  }

  /** Starts following document edits, file changes and setting changes. */
  start(): void {
    const include = `**/*.{${supportedExtensions().join(',')}}`;
    const fileWatcher = vscode.workspace.createFileSystemWatcher(include);
    // Folder deletions do not match the extension pattern, so watch them separately.
    const deleteWatcher = vscode.workspace.createFileSystemWatcher('**/*', true, true, false);

    this.disposables.push(
      fileWatcher,
      deleteWatcher,
      fileWatcher.onDidCreate((uri) => this.scheduleUri(uri, 0)),
      fileWatcher.onDidChange((uri) => this.scheduleUri(uri, 0)),
      deleteWatcher.onDidDelete((uri) => this.removeTree(uri)),
      vscode.workspace.onDidOpenTextDocument((document) => this.scheduleDocument(document, 0)),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.contentChanges.length > 0) {
          this.scheduleDocument(event.document, EDIT_DEBOUNCE_MS);
        }
      }),
      // A closed document may have had unsaved edits: fall back to the disk contents.
      vscode.workspace.onDidCloseTextDocument((document) => this.scheduleUri(document.uri, 0)),
      vscode.workspace.onDidChangeWorkspaceFolders(() => void this.scanWorkspace()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        const rescan =
          event.affectsConfiguration('inkmark.categories') ||
          event.affectsConfiguration('inkmark.scan') ||
          event.affectsConfiguration('files.exclude');
        if (rescan || event.affectsConfiguration('inkmark')) {
          this.applyConfig();
          this.configEmitter.fire(this.config);
        }
        if (rescan) {
          void this.scanWorkspace();
        }
      }),
    );
  }

  /**
   * Scans every supported file in the workspace. Starting a new scan cancels
   * one that is still running.
   */
  async scanWorkspace(token?: vscode.CancellationToken): Promise<ScanSummary> {
    if (this.activeScans++ === 0) {
      this.scanningEmitter.fire(true);
    }
    try {
      return await this.runScan(token);
    } finally {
      if (--this.activeScans === 0) {
        this.scanningEmitter.fire(false);
      }
    }
  }

  private async runScan(token?: vscode.CancellationToken): Promise<ScanSummary> {
    const generation = ++this.generation;
    const started = Date.now();
    const isCancelled = () => token?.isCancellationRequested === true || generation !== this.generation;
    const summary = (files: number, skipped: number): ScanSummary => ({
      files,
      skipped,
      durationMs: Date.now() - started,
      cancelled: isCancelled(),
    });

    if (!vscode.workspace.workspaceFolders?.length) {
      this.index.clear();
      return summary(0, 0);
    }

    const include = `**/*.{${supportedExtensions().join(',')}}`;
    // Patterns with braces or commas cannot be nested in the combined glob;
    // they are still applied by the filter below.
    const simple = this.config.scan.exclude.filter((glob) => !/[{},]/.test(glob));
    const exclude = simple.length > 0 ? `{${simple.join(',')}}` : undefined;

    const found = await vscode.workspace.findFiles(include, exclude, this.config.scan.maxFiles, token);
    if (isCancelled()) {
      return summary(0, 0);
    }
    const uris = found.filter((uri) => this.isIncluded(uri));
    if (found.length >= this.config.scan.maxFiles) {
      this.log.warn(`Workspace scan stopped at inkmark.scan.maxFiles (${this.config.scan.maxFiles}) files.`);
    }

    // Drop files that disappeared or became excluded since the last scan.
    const keys = new Set(uris.map((uri) => uri.toString()));
    this.index.deleteWhere((key) => !keys.has(key));

    let next = 0;
    let skipped = 0;
    const worker = async () => {
      while (next < uris.length && !isCancelled()) {
        const uri = uris[next++];
        if ((await this.indexUri(uri)) === 'skipped') {
          skipped++;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, uris.length) }, worker));

    const result = summary(uris.length, skipped);
    this.log.info(
      result.cancelled
        ? `Workspace scan cancelled after ${result.durationMs} ms.`
        : `Scanned ${result.files} files (${result.skipped} skipped) in ${result.durationMs} ms.`,
    );
    return result;
  }

  dispose(): void {
    this.generation++;
    for (const timer of this.pending.values()) {
      clearTimeout(timer);
    }
    this.pending.clear();
    this.scanningEmitter.dispose();
    this.configEmitter.dispose();
    for (const disposable of this.disposables.splice(0)) {
      disposable.dispose();
    }
  }

  private applyConfig(): void {
    this.config = readConfig();
    this.categorizer = new Categorizer(this.config.categories, { caseSensitive: this.config.caseSensitive });
    this.excluded = new GlobSet(this.config.scan.exclude);
  }

  private scheduleDocument(document: vscode.TextDocument, delay: number): void {
    this.schedule(document.uri, delay, () => this.indexDocument(document));
  }

  private scheduleUri(uri: vscode.Uri, delay: number): void {
    this.schedule(uri, delay, () => this.indexUri(uri));
  }

  private schedule(uri: vscode.Uri, delay: number, run: () => unknown): void {
    if (!this.isInWorkspace(uri)) {
      return;
    }
    const key = uri.toString();
    const existing = this.pending.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    this.pending.set(
      key,
      setTimeout(() => {
        this.pending.delete(key);
        Promise.resolve(run()).catch((error) => this.log.error(`Failed to analyze ${key}: ${error}`));
      }, delay),
    );
  }

  /** Indexes a file, preferring the open document's contents over the disk. */
  private async indexUri(uri: vscode.Uri): Promise<IndexResult> {
    const key = uri.toString();
    const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === key && !d.isClosed);
    if (document) {
      return this.indexDocument(document);
    }

    const syntax = getLanguageForPath(uri.path);
    if (!syntax || !this.isIncluded(uri)) {
      this.index.delete(key);
      return 'skipped';
    }

    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if ((stat.type & vscode.FileType.File) === 0 || stat.size > this.config.scan.maxFileSize) {
        this.index.delete(key);
        return 'skipped';
      }
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (looksBinary(bytes)) {
        this.index.delete(key);
        return 'skipped';
      }
      this.store(key, this.decoder.decode(bytes), syntax);
      return 'indexed';
    } catch (error) {
      // Usually a file deleted between discovery and reading.
      this.index.delete(key);
      if (!(error instanceof vscode.FileSystemError)) {
        this.log.error(`Failed to read ${key}: ${error}`);
      }
      return 'skipped';
    }
  }

  private indexDocument(document: vscode.TextDocument): IndexResult {
    const key = document.uri.toString();
    const syntax = resolveLanguage(document.languageId, document.uri.path);
    if (document.isClosed || !syntax || !this.isIncluded(document.uri)) {
      this.index.delete(key);
      return 'skipped';
    }
    const text = document.getText();
    if (text.length > this.config.scan.maxFileSize) {
      this.index.delete(key);
      return 'skipped';
    }
    this.store(key, text, syntax);
    return 'indexed';
  }

  private store(key: string, text: string, syntax: LanguageSyntax): void {
    this.index.set(key, analyzeText(text, syntax, this.categorizer));
  }

  private removeTree(uri: vscode.Uri): void {
    const key = uri.toString();
    const prefix = key.endsWith('/') ? key : `${key}/`;
    this.index.deleteWhere((candidate) => candidate === key || candidate.startsWith(prefix));
  }

  private isInWorkspace(uri: vscode.Uri): boolean {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    return folder !== undefined && folder.uri.scheme === uri.scheme;
  }

  private isIncluded(uri: vscode.Uri): boolean {
    return this.isInWorkspace(uri) && !this.excluded.matches(vscode.workspace.asRelativePath(uri, false));
  }
}

function looksBinary(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, BINARY_SNIFF_BYTES);
  for (let i = 0; i < end; i++) {
    if (bytes[i] === 0) {
      return true;
    }
  }
  return false;
}
