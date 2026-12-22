import * as assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { analyzeText } from '../core/analyzer';
import { Categorizer, DEFAULT_CATEGORIES, resolveCategories } from '../core/categories';
import { formatComments } from '../core/formatter';
import { getLanguageById } from '../core/languages';
import { detectComments } from '../core/lexer';
import { DEFAULT_TEMPLATES, findInsertPoint, renderAnnotation, renderTemplate, resolveTemplates } from '../core/templates';

const categorizer = new Categorizer(DEFAULT_CATEGORIES);
const ts = getLanguageById('typescript')!;
const py = getLanguageById('python')!;

function format(source: string, languageId = 'typescript', annotations = true): string {
  let result = source;
  for (const edit of formatComments(source, getLanguageById(languageId)!, categorizer, { annotations }).reverse()) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

const unchanged = (source: string, languageId?: string) => assert.equal(format(source, languageId), source);

describe('formatComments', () => {
  it('puts one space after line comment markers', () => {
    assert.equal(format('x();//foo'), 'x();// foo');
    assert.equal(format('#foo\nx = "#bar"', 'python'), '# foo\nx = "#bar"');
    assert.equal(format('///doc\n//!inner', 'rust'), '/// doc\n//! inner');
  });

  it('keeps indentation after the marker', () => {
    unchanged('// list:\n//   - item\n//     code()');
  });

  it('leaves tool directives alone', () => {
    unchanged('//#region a\n//@ts-ignore\n//# sourceMappingURL=x\n///<reference path="x"/>\n//-----\n/*#__PURE__*/ f();');
    unchanged('#!/usr/bin/env python\n#%% cell\n#: doc', 'python');
    unchanged('#!python', 'python');
    unchanged('//go:build linux\n//nolint:errcheck\n//export Name\n//line x.go:1', 'go');
    unchanged('//go:embed a.txt\nvar s string', 'go');
  });

  it('does not touch URLs in JSX text', () => {
    unchanged('const a = <p>http://example.com</p>;\nconst b = <p>//example.com</p>;');
  });

  it('trims trailing whitespace except where it has meaning', () => {
    assert.equal(format('// foo  \nx();'), '// foo\nx();');
    unchanged('/// line break  \n/// next', 'rust');
    unchanged('// path C:\\ \nx();', 'cpp');
  });

  it('pads single-line block comments', () => {
    assert.equal(format('/*foo*/ /* bar*/ /**doc*/'), '/* foo */ /* bar */ /** doc */');
    unchanged('/**/ /***/ /* */ /* boxed      */ /*---- x ----*/ /* @type {X} */');
  });

  it('aligns the stars of block comments', () => {
    assert.equal(format('  /**\n  *foo\n     *   bar\n   *\n  */\n  f();'), '  /**\n   * foo\n   *   bar\n   *\n   */\n  f();');
    assert.equal(format('/*\n* a\n* b */'), '/*\n * a\n * b */');
    assert.equal(format('/*\r\n* a\r\n*/\r\n'), '/*\r\n * a\r\n */\r\n');
  });

  it('keeps the layout of blocks without stars', () => {
    unchanged('/*\n  code();\n    * list\n*/');
    unchanged('f(); /* a\n* b\n*/');
    assert.equal(format('/*\n    todo: x\n*/'), '/*\n    TODO: x\n*/');
  });

  it('leaves unterminated blocks alone', () => {
    unchanged('/*foo\n*bar');
    unchanged('/*/');
  });

  it('normalizes annotations', () => {
    assert.equal(format('//todo:fix'), '// TODO: fix');
    assert.equal(format('//   TODO - fix'), '// TODO: fix');
    assert.equal(format('// FIXME(sam) fix\n// Bug( kim ) : x'), '// FIXME(sam): fix\n// BUG(kim): x');
    assert.equal(format('// XXX revisit'), '// XXX: revisit');
    assert.equal(format('/*\n * NOTE see RFC\n */'), '/*\n * NOTE: see RFC\n */');
    assert.equal(format('/*TODO fix*/'), '/* TODO: fix */');
  });

  it('never drops or changes annotation text', () => {
    unchanged('// BUG: -1 is returned\n// TODO: - item\n// TODO\n// TODO:\n// @todo fix');
    unchanged('// TODO/FIXME: x\n// TODO, maybe\n// NOTE::reset\n// Note that this is prose');
    unchanged('/* TODO */');
  });

  it('can leave annotations alone', () => {
    assert.equal(format('//todo - fix', 'typescript', false), '// todo - fix');
    assert.equal(format('// TODO - fix', 'typescript', false), '// TODO - fix');
  });

  it('is stable and changes nothing but comments in real files', () => {
    const code = (text: string) => {
      let result = '';
      let last = 0;
      for (const comment of detectComments(text, ts)) {
        result += text.slice(last, comment.startOffset);
        last = comment.endOffset;
      }
      return result + text.slice(last);
    };
    const root = join(__dirname, '../..');
    const files = [
      ...readdirSync(join(root, 'src'), { recursive: true }).map((f) => join(root, 'src', String(f))),
      ...readdirSync(join(root, 'node_modules/typescript/lib')).map((f) => join(root, 'node_modules/typescript/lib', f)),
      join(root, 'node_modules/@types/vscode/index.d.ts'),
    ].filter((f) => f.endsWith('.ts'));
    assert.ok(files.length > 50);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const once = format(source);
      assert.equal(code(once), code(source), file);
      assert.equal(format(once), once, file);
    }
  });
});

describe('descriptions', () => {
  it('keeps a leading minus sign', () => {
    assert.equal(categorizer.match('BUG: -1 is returned')?.description, '-1 is returned');
    assert.equal(categorizer.match('TODO - fix')?.description, 'fix');
  });
});

describe('resolveTemplates', () => {
  it('adds custom templates and replaces built-in ones by name', () => {
    const templates = resolveTemplates([
      { name: 'Perf', body: 'NOTE: ${1:slow}\nMeasured: $CURRENT_YEAR' },
      { name: 'Section', body: ['== $1 =='], style: 'line' },
    ]);
    assert.equal(templates.length, DEFAULT_TEMPLATES.length + 1);
    assert.deepEqual(templates.at(-1), {
      name: 'Perf',
      description: 'NOTE: slow Measured:',
      body: ['NOTE: ${1:slow}', 'Measured: $CURRENT_YEAR'],
      style: undefined,
    });
    assert.deepEqual(templates.find((t) => t.name === 'Section')?.body, ['== $1 ==']);
  });

  it('drops malformed templates', () => {
    const bad = [{}, { name: 'a' }, { name: 'a', body: [] }, { name: ' ', body: 'x' }, { name: 'a', body: ['x', 1] }, { name: 'a', body: ' ' }];
    assert.equal(resolveTemplates(bad).length, DEFAULT_TEMPLATES.length);
  });
});

describe('renderTemplate', () => {
  it('uses block comments for several lines where the language has them', () => {
    const body = ['TODO: $1', '', 'Why: $2'];
    assert.equal(renderTemplate({ body }, ts), '/*\n * TODO: $1\n *\n * Why: $2\n */');
    assert.equal(renderTemplate({ body }, py), '# TODO: $1\n#\n# Why: $2');
    assert.equal(renderTemplate({ body, style: 'line' }, ts), '// TODO: $1\n//\n// Why: $2');
  });

  it('uses line comments for one line, unless told otherwise', () => {
    assert.equal(renderTemplate({ body: ['a'] }, ts), '// a');
    assert.equal(renderTemplate({ body: ['a'], style: 'block' }, ts), '/* a */');
  });

  it('never closes a block comment early', () => {
    assert.equal(renderTemplate({ body: ['src/**/*.ts', 'b */ c'] }, ts), '// src/**/*.ts\n// b */ c');
  });

  it('renders built-in templates that Inkmark recognizes and does not reformat', () => {
    const expected: Record<string, string> = { Task: 'TODO', 'Bug Report': 'BUG', Workaround: 'HACK' };
    for (const template of DEFAULT_TEMPLATES) {
      const text = renderTemplate(template, ts).replace(/\$\{\d+:([^{}]*)\}/g, '$1');
      assert.equal(analyzeText(text, ts, categorizer).annotations[0]?.category, expected[template.name], template.name);
      unchanged(text);
    }
  });
});

describe('renderAnnotation', () => {
  it('writes the first keyword with the cursor after it', () => {
    const [todo] = DEFAULT_CATEGORIES;
    assert.equal(renderAnnotation(todo, ts), '// TODO: $0');
    assert.equal(renderAnnotation(todo, py), '# TODO: $0');
  });

  it('escapes keywords and leaves the colon off symbols', () => {
    const custom = resolveCategories([{ id: 'MONEY', keywords: ['$'] }]).at(-1)!;
    assert.equal(renderAnnotation(custom, ts), '// \\$ $0');
  });
});

describe('findInsertPoint', () => {
  const at = (source: string, line: number, syntax = ts) =>
    findInsertPoint(source.split('\n'), line, detectComments(source, syntax));

  it('uses a blank line itself and goes above other lines', () => {
    assert.deepEqual(at('a();\n  \n  b();', 1), { line: 1, character: 2, placement: 'inline' });
    assert.deepEqual(at('a();\n  \n  b();', 2), { line: 2, character: 2, placement: 'above' });
  });

  it('stays out of block comments', () => {
    assert.deepEqual(at('  /*\n\n   * x\n   */', 1), { line: 0, character: 2, placement: 'above' });
  });

  it('keeps a #! line first', () => {
    assert.deepEqual(at('#!/bin/x\nb()', 0, py), { line: 0, character: 8, placement: 'below' });
  });
});

describe('utility commands in the manifest', () => {
  const { contributes } = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8'));
  const commands = new Set(contributes.commands.map((c: { command: string }) => c.command));

  it('has an insert command for every built-in category', () => {
    for (const { id } of DEFAULT_CATEGORIES) {
      assert.ok(commands.has(`inkmark.insert.${id.toLowerCase()}`), id);
    }
  });

  it('binds existing commands to unique keys', () => {
    const { keybindings } = contributes;
    assert.ok(keybindings.every((k: { command: string }) => commands.has(k.command)));
    assert.equal(new Set(keybindings.map((k: { key: string }) => k.key)).size, keybindings.length);
  });
});
