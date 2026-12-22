/** Reads Inkmark's settings from the VS Code configuration. */

import * as vscode from 'vscode';
import { CategoryDefinition, CustomCategoryInput, resolveCategories } from '../core/categories';
import { DecorationOptions, IndicatorLevel } from '../core/decorationPlan';
import { FormatOptions } from '../core/formatter';
import { CommentTemplate, CustomTemplateInput, resolveTemplates } from '../core/templates';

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

export interface TagStyle {
  bold: boolean;
  background: boolean;
  overviewRuler: boolean;
}

export interface FormatConfig extends FormatOptions {
  onSave: boolean;
}

export interface InkmarkConfig {
  categories: CategoryDefinition[];
  caseSensitive: boolean;
  scan: ScanConfig;
  navigation: NavigationConfig;
  decorations: DecorationOptions;
  tagStyle: TagStyle;
  templates: CommentTemplate[];
  format: FormatConfig;
}

export function readConfig(scope?: vscode.ConfigurationScope): InkmarkConfig {
  const inkmark = vscode.workspace.getConfiguration('inkmark', scope ?? null);
  const filesExclude = vscode.workspace.getConfiguration('files', scope ?? null).get<Record<string, unknown>>('exclude') ?? {};

  const exclude = [
    ...stringArray(inkmark.get('scan.exclude')),
    ...Object.entries(filesExclude)
      .filter(([, enabled]) => enabled === true)
      .map(([glob]) => glob),
  ];

  return {
    categories: resolveCategories(
      arrayOf<CustomCategoryInput>(inkmark.get('categories.custom')),
      stringArray(inkmark.get('categories.disabled')),
      { priorities: record(inkmark.get('categories.priorities')), colors: record(inkmark.get('categories.colors')) },
    ),
    caseSensitive: inkmark.get<boolean>('categories.caseSensitive') === true,
    scan: {
      onStartup: inkmark.get<boolean>('scan.onStartup') !== false,
      exclude: [...new Set(exclude)],
      maxFileSize: positiveNumber(inkmark.get('scan.maxFileSize'), 1024 * 1024),
      maxFiles: positiveNumber(inkmark.get('scan.maxFiles'), 20000),
    },
    navigation: {
      wrap: inkmark.get<boolean>('navigation.wrap') !== false,
      acrossFiles: inkmark.get<boolean>('navigation.acrossFiles') === true,
    },
    decorations: {
      highlight:
        inkmark.get<boolean>('highlight.enabled') === false ? 'off' : inkmark.get('highlight.scope') === 'comment' ? 'comment' : 'tag',
      inline: indicatorLevel(inkmark.get('indicators.inline'), 'high'),
      gutter: indicatorLevel(inkmark.get('indicators.gutter'), 'all'),
    },
    tagStyle: {
      bold: inkmark.get<boolean>('highlight.bold') !== false,
      background: inkmark.get<boolean>('highlight.background') !== false,
      overviewRuler: inkmark.get<boolean>('highlight.overviewRuler') !== false,
    },
    templates: resolveTemplates(arrayOf<CustomTemplateInput>(inkmark.get('templates.custom'))),
    format: {
      annotations: inkmark.get<boolean>('format.annotations') !== false,
      onSave: inkmark.get<boolean>('format.onSave') === true,
    },
  };
}

function indicatorLevel(value: unknown, fallback: IndicatorLevel): IndicatorLevel {
  return value === 'off' || value === 'high' || value === 'all' ? value : fallback;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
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
