import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeText } from '../core/analyzer';
import { Categorizer, DEFAULT_CATEGORIES, Priority } from '../core/categories';
import { CommentIndex, IndexedFile } from '../core/commentIndex';
import { FileAnnotations, groupByCategory, isFilterActive, NO_FILTER, visibleFiles } from '../core/explorerModel';
import { findAdjacentAnnotation, NavigationOptions } from '../core/navigation';
import { getLanguageById } from '../core/languages';
import { computeStatistics } from '../core/statistics';

const categorizer = new Categorizer(DEFAULT_CATEGORIES);
const order = DEFAULT_CATEGORIES.map((c) => c.id);

/** Builds index entries from `uri -> TypeScript source`. */
function indexOf(sources: Record<string, string>): IndexedFile[] {
  const index = new CommentIndex();
  for (const [uri, source] of Object.entries(sources)) {
    index.set(uri, analyzeText(source, getLanguageById('typescript')!, categorizer));
  }
  return index.all();
}

const files = indexOf({
  'file:///b.ts': '// NOTE: b1\nx();\n// TODO: b2\n',
  'file:///a.ts': '// FIXME: a2\n\n// TODO(ann): a1\n',
  'file:///empty.ts': '// just a comment\n',
  'file:///c.ts': '/* BUG: c1 */ // TODO(bob): c2\n',
});

const summary = (list: FileAnnotations[]) => list.map((f) => [f.uri, f.annotations.map((a) => a.text)]);

describe('visibleFiles', () => {
  it('sorts files and annotations and drops files without annotations', () => {
    assert.deepEqual(summary(visibleFiles(files)), [
      ['file:///a.ts', ['a2', 'a1']],
      ['file:///b.ts', ['b1', 'b2']],
      ['file:///c.ts', ['c1', 'c2']],
    ]);
  });

  it('applies the category filter', () => {
    const filter = { ...NO_FILTER, hiddenCategories: new Set(['TODO', 'BUG']) };
    assert.ok(isFilterActive(filter));
    assert.deepEqual(summary(visibleFiles(files, filter)), [
      ['file:///a.ts', ['a2']],
      ['file:///b.ts', ['b1']],
    ]);
  });
});

describe('priority filter', () => {
  it('hides annotations by priority, alone or combined with categories', () => {
    const onlyHigh = { ...NO_FILTER, hiddenPriorities: new Set<Priority>(['medium', 'low']) };
    assert.ok(isFilterActive(onlyHigh));
    assert.deepEqual(summary(visibleFiles(files, onlyHigh)), [
      ['file:///a.ts', ['a2']],
      ['file:///c.ts', ['c1']],
    ]);
    const highWithoutBugs = { ...onlyHigh, hiddenCategories: new Set(['BUG']) };
    assert.deepEqual(summary(visibleFiles(files, highWithoutBugs)), [['file:///a.ts', ['a2']]]);
  });

  it('is inactive when nothing is hidden', () => {
    assert.ok(!isFilterActive(NO_FILTER));
  });
});

describe('groupByCategory', () => {
  it('groups by category in configured order', () => {
    const groups = groupByCategory(visibleFiles(files), order);
    assert.deepEqual(
      groups.map((g) => [g.category, g.count, summary(g.files)]),
      [
        ['TODO', 3, [['file:///a.ts', ['a1']], ['file:///b.ts', ['b2']], ['file:///c.ts', ['c2']]]],
        ['FIXME', 1, [['file:///a.ts', ['a2']]]],
        ['BUG', 1, [['file:///c.ts', ['c1']]]],
        ['NOTE', 1, [['file:///b.ts', ['b1']]]],
      ],
    );
  });

  it('puts unknown categories last, alphabetically', () => {
    const groups = groupByCategory(visibleFiles(files), ['NOTE']);
    assert.deepEqual(
      groups.map((g) => g.category),
      ['NOTE', 'BUG', 'FIXME', 'TODO'],
    );
  });
});

describe('findAdjacentAnnotation', () => {
  const list = visibleFiles(files);
  const inFile: NavigationOptions = { acrossFiles: false, wrap: true };
  const across: NavigationOptions = { acrossFiles: true, wrap: true };
  const at = (uri: string, line: number, character = 0) => ({ uri, position: { line, character } });
  const text = (target: ReturnType<typeof findAdjacentAnnotation>) =>
    target && `${target.uri.slice(8)}:${target.annotation.text}`;

  it('moves within the current file, relative to the cursor', () => {
    // b1 starts at its tag, column 3: a cursor at column 0 is before it.
    assert.equal(text(findAdjacentAnnotation(list, at('file:///b.ts', 0, 0), 'next', inFile)), 'b.ts:b1');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///b.ts', 0, 3), 'next', inFile)), 'b.ts:b2');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///b.ts', 1), 'next', inFile)), 'b.ts:b2');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///b.ts', 2, 3), 'previous', inFile)), 'b.ts:b1');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///b.ts', 2, 5), 'previous', inFile)), 'b.ts:b2');
  });

  it('distinguishes annotations on the same line by column', () => {
    assert.equal(text(findAdjacentAnnotation(list, at('file:///c.ts', 0, 3), 'next', inFile)), 'c.ts:c2');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///c.ts', 0, 14), 'next', inFile)), 'c.ts:c2');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///c.ts', 0, 14), 'previous', inFile)), 'c.ts:c1');
  });

  it('wraps within the file, or stops', () => {
    assert.equal(text(findAdjacentAnnotation(list, at('file:///b.ts', 5), 'next', inFile)), 'b.ts:b1');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///b.ts', 0), 'previous', inFile)), 'b.ts:b2');
    assert.equal(findAdjacentAnnotation(list, at('file:///b.ts', 5), 'next', { ...inFile, wrap: false }), undefined);
  });

  it('stays put in a file without annotations', () => {
    assert.equal(findAdjacentAnnotation(list, at('file:///empty.ts', 0), 'next', inFile), undefined);
  });

  it('continues into other files', () => {
    assert.equal(text(findAdjacentAnnotation(list, at('file:///a.ts', 9), 'next', across)), 'b.ts:b1');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///b.ts', 0), 'previous', across)), 'a.ts:a1');
    // A file without annotations is placed by URI order: bb.ts sits between b.ts and c.ts.
    assert.equal(text(findAdjacentAnnotation(list, at('file:///bb.ts', 0), 'next', across)), 'c.ts:c1');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///bb.ts', 0), 'previous', across)), 'b.ts:b2');
  });

  it('wraps around the workspace, or stops', () => {
    assert.equal(text(findAdjacentAnnotation(list, at('file:///c.ts', 9), 'next', across)), 'a.ts:a2');
    assert.equal(text(findAdjacentAnnotation(list, at('file:///a.ts', 0), 'previous', across)), 'c.ts:c2');
    assert.equal(findAdjacentAnnotation(list, at('file:///c.ts', 9), 'next', { ...across, wrap: false }), undefined);
  });

  it('returns nothing without annotations', () => {
    assert.equal(findAdjacentAnnotation([], at('file:///a.ts', 0), 'next', across), undefined);
  });
});

describe('computeStatistics', () => {
  it('counts by category, priority, owner and file', () => {
    const stats = computeStatistics(files, DEFAULT_CATEGORIES, 2);
    assert.equal(stats.files, 4);
    assert.equal(stats.filesWithAnnotations, 3);
    assert.equal(stats.comments, 7);
    assert.equal(stats.annotations, 6);
    assert.deepEqual(
      stats.byCategory.map((c) => [c.category, c.count]),
      [['TODO', 3], ['FIXME', 1], ['BUG', 1], ['HACK', 0], ['WARNING', 0], ['NOTE', 1]],
    );
    assert.equal(stats.byCategory[0].label, 'To Do');
    assert.deepEqual(stats.byPriority, { high: 2, medium: 3, low: 1 });
    assert.deepEqual(stats.byOwner, [
      { owner: 'ann', count: 1 },
      { owner: 'bob', count: 1 },
    ]);
    assert.deepEqual(stats.topFiles, [
      { uri: 'file:///a.ts', count: 2 },
      { uri: 'file:///b.ts', count: 2 },
    ]);
  });

  it('keeps categories missing from the configuration', () => {
    const stats = computeStatistics(files, DEFAULT_CATEGORIES.filter((c) => c.id !== 'BUG'));
    assert.deepEqual(stats.byCategory.at(-1), { category: 'BUG', label: 'BUG', count: 1 });
  });

  it('handles an empty workspace', () => {
    const stats = computeStatistics([], DEFAULT_CATEGORIES);
    assert.equal(stats.annotations, 0);
    assert.deepEqual(stats.topFiles, []);
  });
});
