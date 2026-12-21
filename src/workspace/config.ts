/** Reads Ink's settings from the VS Code configuration. */

import * as vscode from 'vscode';
import { CategoryDefinition, CustomCategoryInput, resolveCategories } from '../core/categories';

export interface ScanConfig {
  onStartup: boolean;
  /** Workspace-relative globs to skip, including enabled `files.exclude` entries. */
  exclude: string[];
  maxFileSize: number;
  maxFiles: number;
}

export interface NavigationConfig {
  wrap: boolean;
  acrossFiles: boolean;
}

export interface InkConfig {
  categories: CategoryDefinition[];
  caseSensitive: boolean;
  scan: ScanConfig;
  navigation: NavigationConfig;
}

export function readConfig(scope?: vscode.ConfigurationScope): InkConfig {
  const ink = vscode.workspace.getConfiguration('ink', scope ?? null);
  const filesExclude = vscode.workspace.getConfiguration('files', scope ?? null).get<Record<string, unknown>>('exclude') ?? {};

  const exclude = [
    ...stringArray(ink.get('scan.exclude')),
    ...Object.entries(filesExclude)
      .filter(([, enabled]) => enabled === true)
      .map(([glob]) => glob),
  ];

  return {
    categories: resolveCategories(
      arrayOf<CustomCategoryInput>(ink.get('categories.custom')),
      stringArray(ink.get('categories.disabled')),
    ),
    caseSensitive: ink.get<boolean>('categories.caseSensitive') === true,
    scan: {
      onStartup: ink.get<boolean>('scan.onStartup') !== false,
      exclude: [...new Set(exclude)],
      maxFileSize: positiveNumber(ink.get('scan.maxFileSize'), 1024 * 1024),
      maxFiles: positiveNumber(ink.get('scan.maxFiles'), 20000),
    },
    navigation: {
      wrap: ink.get<boolean>('navigation.wrap') !== false,
      acrossFiles: ink.get<boolean>('navigation.acrossFiles') === true,
    },
  };
}

function arrayOf<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value.filter((item) => item !== null && typeof item === 'object') as T[]) : [];
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function positiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}
