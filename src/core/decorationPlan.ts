/** Decides what to decorate in a document, independent of how it is drawn. */

import { Annotation, CategoryDefinition, PRIORITIES, Priority, TextRange } from './categories';

/** Which annotations get an indicator. */
export type IndicatorLevel = 'off' | 'high' | 'all';

export interface DecorationOptions {
  /** Highlight nothing, the tag alone, or the annotation's text as well. */
  highlight: 'off' | 'tag' | 'comment';
  /** Label after the line that names the category and priority. */
  inline: IndicatorLevel;
  /** Priority icon next to the line number. */
  gutter: IndicatorLevel;
}

export interface DecorationPlan {
  /** Tags to highlight, per category id. */
  tags: Map<string, TextRange[]>;
  /** Text after the tag to highlight, per category id. */
  texts: Map<string, TextRange[]>;
  /** Lines that get a priority icon. A line has at most one: the highest. */
  gutter: Map<Priority, number[]>;
  /** At most one label per line. */
  inline: Array<{ line: number; text: string }>;
}

export function planDecorations(
  annotations: readonly Annotation[],
  categories: readonly CategoryDefinition[],
  options: DecorationOptions,
): DecorationPlan {
  const plan: DecorationPlan = { tags: new Map(), texts: new Map(), gutter: new Map(), inline: [] };
  const labels = new Map(categories.map((category) => [category.id, category.label]));
  const gutterLines = new Map<number, Priority>();
  const inlineLines = new Map<number, string[]>();

  for (const annotation of annotations) {
    const { category, priority, start, tagEnd } = annotation;
    if (options.highlight !== 'off') {
      append(plan.tags, category, { start, end: tagEnd });
    }
    if (options.highlight === 'comment') {
      annotation.lines.forEach((line, i) => {
        const range = i === 0 ? { start: tagEnd, end: line.end } : line;
        if (range.start.character < range.end.character) {
          append(plan.texts, category, range);
        }
      });
    }
    if (isShown(options.gutter, priority)) {
      const existing = gutterLines.get(start.line);
      if (!existing || PRIORITIES.indexOf(priority) < PRIORITIES.indexOf(existing)) {
        gutterLines.set(start.line, priority);
      }
    }
    if (isShown(options.inline, priority)) {
      append(inlineLines, start.line, `${labels.get(category) ?? category} · ${priority} priority`);
    }
  }

  for (const [line, priority] of gutterLines) {
    append(plan.gutter, priority, line);
  }
  plan.inline = [...inlineLines].map(([line, texts]) => ({ line, text: texts.join(', ') }));
  return plan;
}

function isShown(level: IndicatorLevel, priority: Priority): boolean {
  return level === 'all' || (level === 'high' && priority === 'high');
}

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) {
    list.push(value);
  } else {
    map.set(key, [value]);
  }
}
