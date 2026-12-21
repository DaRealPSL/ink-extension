import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeText } from '../core/analyzer';
import { Categorizer, DEFAULT_CATEGORIES, resolveCategories } from '../core/categories';
import { getLanguageById } from '../core/languages';

const categorizer = new Categorizer(DEFAULT_CATEGORIES);

describe('Categorizer.match', () => {
  it('recognizes every built-in keyword', () => {
    const cases: Array<[string, string]> = [
      ['TODO write tests', 'TODO'],
      ['FIXME: off by one', 'FIXME'],
      ['BUG crashes on empty input', 'BUG'],
      ['HACK: temporary', 'HACK'],
      ['XXX revisit', 'HACK'],
      ['WARNING: slow', 'WARNING'],
      ['WARN slow', 'WARNING'],
      ['NOTE: see RFC', 'NOTE'],
      ['INFO cached', 'NOTE'],
    ];
    for (const [text, category] of cases) {
      assert.equal(categorizer.match(text)?.category.id, category, text);
    }
  });

  it('extracts owner and description', () => {
    const match = categorizer.match('TODO(alex): handle errors');
    assert.equal(match?.tag, 'TODO');
    assert.equal(match?.owner, 'alex');
    assert.equal(match?.description, 'handle errors');
    assert.equal(categorizer.match('@todo: x')?.category.id, 'TODO');
    assert.equal(categorizer.match('FIXME - dash separator')?.description, 'dash separator');
  });

  it('requires a word boundary after the keyword', () => {
    assert.equal(categorizer.match('TODOS are fine'), undefined);
    assert.equal(categorizer.match('NOTED'), undefined);
    assert.equal(categorizer.match('BUGFIX later'), undefined);
  });

  it('only matches at the start of the text', () => {
    assert.equal(categorizer.match('see TODO above'), undefined);
  });

  it('accepts other casings only with a separator', () => {
    assert.equal(categorizer.match('todo: lower case')?.category.id, 'TODO');
    assert.equal(categorizer.match('Fixme(sam) later')?.category.id, 'FIXME');
    assert.equal(categorizer.match('Note that this is prose'), undefined);
    assert.equal(categorizer.match('note this'), undefined);
  });

  it('ignores other casings when case-sensitive', () => {
    const strict = new Categorizer(DEFAULT_CATEGORIES, { caseSensitive: true });
    assert.equal(strict.match('todo: lower case'), undefined);
    assert.equal(strict.match('TODO: upper case')?.category.id, 'TODO');
  });

  it('prefers the longest keyword', () => {
    assert.equal(categorizer.match('WARNING: x')?.tag, 'WARNING');
  });

  it('supports keywords made of symbols', () => {
    const custom = new Categorizer(resolveCategories([{ id: 'IMPORTANT', keywords: ['!'] }]));
    assert.equal(custom.match('! read this')?.category.id, 'IMPORTANT');
    assert.equal(custom.match('! read this')?.description, 'read this');
  });
});

describe('resolveCategories', () => {
  it('returns the defaults without settings', () => {
    assert.deepEqual(resolveCategories().map((c) => c.id), DEFAULT_CATEGORIES.map((c) => c.id));
  });

  it('adds custom categories with defaults filled in', () => {
    const review = resolveCategories([{ id: 'REVIEW' }]).find((c) => c.id === 'REVIEW');
    assert.deepEqual(review, {
      id: 'REVIEW',
      label: 'REVIEW',
      keywords: ['REVIEW'],
      priority: 'medium',
      color: { light: '#0e7490', dark: '#39c5cf' },
    });
  });

  it('lets a custom category change a built-in one', () => {
    const todo = resolveCategories([{ id: 'TODO', keywords: ['TODO', 'TBD'], priority: 'high' }]).find(
      (c) => c.id === 'TODO',
    );
    assert.deepEqual(todo?.keywords, ['TODO', 'TBD']);
    assert.equal(todo?.priority, 'high');
  });

  it('drops disabled and malformed categories', () => {
    const ids = resolveCategories([{ id: 42 }, { id: '  ' }, { label: 'x' }], ['NOTE', 'HACK']).map((c) => c.id);
    assert.deepEqual(ids, ['TODO', 'FIXME', 'BUG', 'WARNING']);
  });

  it('ignores invalid priorities and keywords', () => {
    const [custom] = resolveCategories([{ id: 'X', keywords: [1, '', 'Y'], priority: 'urgent' }]).filter(
      (c) => c.id === 'X',
    );
    assert.deepEqual(custom.keywords, ['Y']);
    assert.equal(custom.priority, 'medium');
  });
});

describe('extractAnnotations', () => {
  const analyze = (source: string, languageId: string) =>
    analyzeText(source, getLanguageById(languageId)!, categorizer).annotations;

  it('creates one annotation per tagged line comment', () => {
    const annotations = analyze('x(); // TODO: first\n// plain\n  # not python\n// FIXME second', 'typescript');
    assert.deepEqual(
      annotations.map((a) => [a.category, a.text, a.start, a.end]),
      [
        ['TODO', 'first', { line: 0, character: 8 }, { line: 0, character: 19 }],
        ['FIXME', 'second', { line: 3, character: 3 }, { line: 3, character: 15 }],
      ],
    );
  });

  it('joins continuation lines in block comments', () => {
    const source = '/*\n * TODO: refactor this\n *   because it is slow\n *\n * unrelated\n * NOTE: second\n */';
    const annotations = analyze(source, 'java');
    assert.deepEqual(
      annotations.map((a) => [a.category, a.text, a.start.line, a.end]),
      [
        ['TODO', 'refactor this because it is slow', 1, { line: 2, character: 23 }],
        ['NOTE', 'second', 5, { line: 5, character: 15 }],
      ],
    );
  });

  it('records priority and owner', () => {
    const [annotation] = analyze('# BUG(kim): wrong total', 'python');
    assert.equal(annotation.priority, 'high');
    assert.equal(annotation.owner, 'kim');
    assert.equal(annotation.tag, 'BUG');
  });

  it('ignores tags inside strings', () => {
    assert.deepEqual(analyze('s := "// TODO: no"', 'go'), []);
  });
});
