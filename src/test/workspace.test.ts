import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeText } from '../core/analyzer';
import { Categorizer, DEFAULT_CATEGORIES } from '../core/categories';
import { CommentIndex, IndexChange } from '../core/commentIndex';
import { GlobSet, globToRegExp } from '../core/glob';
import { getLanguageById, supportedExtensions } from '../core/languages';

describe('globToRegExp', () => {
  const matches = (glob: string, path: string) => globToRegExp(glob).test(path);

  it('matches directory wildcards', () => {
    assert.ok(matches('**/node_modules/**', 'node_modules/a/b.js'));
    assert.ok(matches('**/node_modules/**', 'pkg/node_modules/a.js'));
    assert.ok(matches('**/node_modules/**', 'node_modules'));
    assert.ok(!matches('**/node_modules/**', 'src/node_modules_x/a.js'));
    assert.ok(matches('**/**', 'a/b'));
  });

  it('matches single-segment wildcards', () => {
    assert.ok(matches('**/*.min.js', 'dist/app.min.js'));
    assert.ok(matches('*.min.js', 'app.min.js'));
    assert.ok(!matches('*.min.js', 'dist/app.min.js'));
    assert.ok(matches('src/?.ts', 'src/a.ts'));
    assert.ok(!matches('src/?.ts', 'src/ab.ts'));
  });

  it('matches braces and character classes', () => {
    assert.ok(matches('**/*.{ts,js}', 'a/b.js'));
    assert.ok(!matches('**/*.{ts,js}', 'a/b.py'));
    assert.ok(matches('file[0-9].c', 'file7.c'));
    assert.ok(!matches('file[!0-9].c', 'file7.c'));
  });

  it('escapes regex characters', () => {
    assert.ok(matches('a+b(c).ts', 'a+b(c).ts'));
    assert.ok(!matches('a.ts', 'axts'));
  });

  it('GlobSet normalizes separators', () => {
    const set = new GlobSet(['**/out/**', '']);
    assert.ok(set.matches('pkg\\out\\x.js'));
    assert.ok(!set.matches('src/x.js'));
  });
});

describe('CommentIndex', () => {
  const categorizer = new Categorizer(DEFAULT_CATEGORIES);
  const ts = getLanguageById('typescript')!;
  const py = getLanguageById('python')!;

  it('tracks files and reports statistics', () => {
    const index = new CommentIndex();
    index.set('file:///a.ts', analyzeText('// TODO a\n// FIXME b\n// plain', ts, categorizer));
    index.set('file:///b.py', analyzeText('# TODO c\nx = 1', py, categorizer));
    index.set('file:///c.py', analyzeText('x = 1', py, categorizer));

    assert.deepEqual(index.statistics(), {
      files: 3,
      filesWithAnnotations: 2,
      comments: 4,
      annotations: 3,
      byCategory: { TODO: 2, FIXME: 1 },
    });
    assert.equal(index.get('file:///b.py')?.language, 'python');
  });

  it('notifies listeners of changes', () => {
    const index = new CommentIndex();
    const changes: IndexChange[] = [];
    const subscription = index.onDidChange((change) => changes.push(change));
    const analysis = analyzeText('// TODO', ts, categorizer);

    index.set('file:///x/a.ts', analysis);
    index.set('file:///x/b.ts', analysis);
    index.set('file:///y.ts', analysis);
    index.delete('file:///missing.ts');
    index.deleteWhere((uri) => uri.startsWith('file:///x/'));
    index.clear();
    subscription.dispose();
    index.set('file:///z.ts', analysis);

    assert.deepEqual(changes, [
      { uris: ['file:///x/a.ts'], cleared: false },
      { uris: ['file:///x/b.ts'], cleared: false },
      { uris: ['file:///y.ts'], cleared: false },
      { uris: ['file:///x/a.ts', 'file:///x/b.ts'], cleared: false },
      { uris: [], cleared: true },
    ]);
  });
});

describe('package.json', () => {
  it('default excludes skip dependency and build folders', async () => {
    const manifest = JSON.parse(
      await (await import('node:fs/promises')).readFile(`${__dirname}/../../package.json`, 'utf8'),
    );
    const exclude: string[] = manifest.contributes.configuration.properties['inkmark.scan.exclude'].default;
    const set = new GlobSet(exclude);
    assert.ok(set.matches('node_modules/lib/index.js'));
    assert.ok(set.matches('target/debug/build.rs'));
    assert.ok(!set.matches('src/main.rs'));
  });

  it('lists only extensions with a known language', () => {
    for (const extension of supportedExtensions()) {
      assert.match(extension, /^[a-z+]+$/);
    }
  });
});
