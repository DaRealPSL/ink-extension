import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { analyzeText } from '../core/analyzer';
import { Categorizer, DEFAULT_CATEGORIES, PRIORITIES, resolveCategories } from '../core/categories';
import { DecorationOptions, planDecorations } from '../core/decorationPlan';
import { getLanguageById } from '../core/languages';

const ALL: DecorationOptions = { highlight: 'comment', inline: 'all', gutter: 'all' };

function plan(source: string, options: Partial<DecorationOptions> = {}, categories = resolveCategories()) {
  const { annotations } = analyzeText(source, getLanguageById('typescript')!, new Categorizer(categories));
  return planDecorations(annotations, categories, { ...ALL, ...options });
}

const range = (line: number, from: number, to: number) => ({
  start: { line, character: from },
  end: { line, character: to },
});

describe('resolveCategories overrides', () => {
  const find = (id: string, ...args: Parameters<typeof resolveCategories>) =>
    resolveCategories(...args).find((c) => c.id === id);

  it('sets priority and color of built-in and custom categories', () => {
    const overrides = { priorities: { TODO: 'high', REVIEW: 'low' }, colors: { TODO: '#f80', REVIEW: '#123456' } };
    const todo = find('TODO', [{ id: 'REVIEW' }], [], overrides);
    assert.equal(todo?.priority, 'high');
    assert.deepEqual(todo?.color, { light: '#ff8800', dark: '#ff8800' });
    const review = find('REVIEW', [{ id: 'REVIEW', priority: 'high', color: '#fff' }], [], overrides);
    assert.equal(review?.priority, 'low');
    assert.equal(review?.color.dark, '#123456');
  });

  it('ignores malformed overrides', () => {
    const overrides = { priorities: { BUG: 'urgent' }, colors: { BUG: 'red', NOTE: '#12345', HACK: '#fff; x' } };
    const defaults = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
    for (const id of ['BUG', 'NOTE', 'HACK']) {
      assert.deepEqual(find(id, [], [], overrides), defaults[id]);
    }
  });

  it('keeps the fields a custom entry leaves out of a built-in category', () => {
    const hack = find('HACK', [{ id: 'HACK', priority: 'high' }]);
    assert.deepEqual(hack, { ...DEFAULT_CATEGORIES.find((c) => c.id === 'HACK'), priority: 'high' });
  });

  it('applies the configured priority to annotations', () => {
    const categories = resolveCategories([{ id: 'REVIEW' }], [], { priorities: { REVIEW: 'high' } });
    assert.deepEqual([...plan('// REVIEW: x', {}, categories).gutter], [['high', [0]]]);
  });
});

describe('planDecorations', () => {
  it('separates the tag, with owner and colon, from the text', () => {
    const { tags, texts } = plan('x(); // @TODO(alex): write tests');
    assert.deepEqual([...tags], [['TODO', [range(0, 8, 20)]]]);
    assert.deepEqual([...texts], [['TODO', [range(0, 20, 32)]]]);
  });

  it('highlights continuation lines without their comment markers', () => {
    const { texts } = plan('/*\n * BUG: one\n *   two\n */');
    assert.deepEqual(texts.get('BUG'), [range(1, 7, 11), range(2, 5, 8)]);
  });

  it('respects the highlight scope', () => {
    assert.equal(plan('// TODO: x', { highlight: 'tag' }).texts.size, 0);
    assert.equal(plan('// TODO: x', { highlight: 'tag' }).tags.size, 1);
    assert.equal(plan('// TODO: x', { highlight: 'off' }).tags.size, 0);
    assert.equal(plan('// TODO').texts.size, 0);
  });

  it('limits indicators by level', () => {
    const source = '// TODO: a\n// BUG: b\n// NOTE: c';
    assert.deepEqual(plan(source, { inline: 'high' }).inline, [{ line: 1, text: 'Bug - high priority' }]);
    assert.equal(plan(source, { inline: 'all' }).inline.length, 3);
    assert.deepEqual([...plan(source, { gutter: 'high' }).gutter], [['high', [1]]]);
    assert.equal(plan(source, { gutter: 'off', inline: 'off' }).gutter.size, 0);
    assert.equal(plan(source, { gutter: 'off', inline: 'off' }).inline.length, 0);
  });

  it('gives a line one icon, for its highest priority, and one label', () => {
    const { gutter, inline } = plan('/* NOTE: a */ /* BUG: b */ // TODO: c');
    assert.deepEqual([...gutter], [['high', [0]]]);
    assert.deepEqual(inline, [{ line: 0, text: 'Note - low priority, Bug - high priority, To Do - medium priority' }]);
  });
});

describe('manifest', () => {
  const root = `${__dirname}/../..`;
  const { contributes } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));

  it('offers every built-in category in the priority and color settings', () => {
    const ids = DEFAULT_CATEGORIES.map((c) => c.id);
    for (const setting of ['inkmark.categories.priorities', 'inkmark.categories.colors']) {
      assert.deepEqual(Object.keys(contributes.configuration.properties[setting].properties), ids);
    }
  });

  it('ships an icon for every priority', () => {
    for (const priority of PRIORITIES) {
      assert.match(readFileSync(`${root}/media/priority-${priority}.svg`, 'utf8'), /^<svg /);
    }
  });
});
