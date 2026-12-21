import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getLanguageById, getLanguageForPath, LANGUAGES, LanguageSyntax } from '../core/languages';
import { detectComments } from '../core/lexer';

function syntax(id: string): LanguageSyntax {
  const language = getLanguageById(id);
  if (!language) {
    throw new Error(`unknown language ${id}`);
  }
  return language;
}

/** The text of every comment line found in `source`. */
function texts(source: string, languageId: string): string[] {
  return detectComments(source, syntax(languageId)).flatMap((c) => c.lines.map((l) => l.text));
}

describe('detectComments', () => {
  it('finds line and block comments with positions', () => {
    const source = 'int x = 1; // trailing\n/* block\n * second */\n';
    const comments = detectComments(source, syntax('c'));
    assert.equal(comments.length, 2);

    const [line, block] = comments;
    assert.equal(line.kind, 'line');
    assert.equal(line.marker, '//');
    assert.deepEqual(line.start, { line: 0, character: 11 });
    assert.deepEqual(line.end, { line: 0, character: 22 });
    assert.deepEqual(line.lines, [{ line: 0, character: 14, text: 'trailing' }]);

    assert.equal(block.kind, 'block');
    assert.deepEqual(block.start, { line: 1, character: 0 });
    assert.deepEqual(block.end, { line: 2, character: 12 });
    assert.deepEqual(block.lines, [
      { line: 1, character: 3, text: 'block' },
      { line: 2, character: 3, text: 'second' },
    ]);
  });

  it('handles CRLF line endings', () => {
    const comments = detectComments('a(); // one\r\nb(); // two\r\n', syntax('javascript'));
    assert.deepEqual(
      comments.map((c) => [c.start.line, c.lines[0].text]),
      [[0, 'one'], [1, 'two']],
    );
  });

  it('strips doc-comment markers and decoration', () => {
    assert.deepEqual(texts('/// doc\n//! inner\n/** TODO: x **/', 'rust'), ['doc', 'inner', 'TODO: x']);
    assert.deepEqual(texts('/**\n * a\n *\n * b\n */', 'java'), ['', 'a', '', 'b', '']);
  });

  it('treats an unterminated block comment as running to the end', () => {
    const comments = detectComments('x /* open\nstill open', syntax('go'));
    assert.equal(comments.length, 1);
    assert.equal(comments[0].endOffset, 'x /* open\nstill open'.length);
  });

  it('ignores markers inside strings and characters', () => {
    assert.deepEqual(texts('s = "// no"; c = \'/\'; // yes', 'c'), ['yes']);
    assert.deepEqual(texts('s = "a \\" // still string"; // yes', 'java'), ['yes']);
    assert.deepEqual(texts('const s = \'/* no */\'; /* yes */', 'typescript'), ['yes']);
  });

  it('ends an unterminated single-line string at the line break', () => {
    assert.deepEqual(texts('s = "open\n// yes', 'c'), ['yes']);
  });

  it('handles C++ raw strings and digit separators', () => {
    assert.deepEqual(texts('auto s = R"x(// no )" still)x"; // yes', 'cpp'), ['yes']);
    assert.deepEqual(texts("int n = 1'000'000; // yes", 'cpp'), ['yes']);
  });

  describe('Rust', () => {
    it('supports nested block comments', () => {
      const comments = detectComments('/* a /* b */ c */ x // d', syntax('rust'));
      assert.equal(comments.length, 2);
      assert.equal(comments[0].endOffset, 17);
    });

    it('tells lifetimes from character literals', () => {
      assert.deepEqual(texts("fn f<'a>(x: &'a str) -> char { '\"' } // yes", 'rust'), ['yes']);
      assert.deepEqual(texts("let c = '\\''; // yes", 'rust'), ['yes']);
    });

    it('handles raw and multi-line strings', () => {
      assert.deepEqual(texts('let s = r#"// "no" "#; // yes', 'rust'), ['yes']);
      assert.deepEqual(texts('let s = "line\n// no\n"; // yes', 'rust'), ['yes']);
    });
  });

  describe('JavaScript and TypeScript', () => {
    it('skips regex literals', () => {
      assert.deepEqual(texts('const re = /\\/\\/ no/g; // yes', 'javascript'), ['yes']);
      assert.deepEqual(texts('if (/[/*]/.test(s)) {} // yes', 'javascript'), ['yes']);
      assert.deepEqual(texts('return /a\\/b/; // yes', 'typescript'), ['yes']);
    });

    it('treats a slash after a value as division', () => {
      assert.deepEqual(texts('const x = a / b; // yes', 'javascript'), ['yes']);
      assert.deepEqual(texts('const x = (a) / 2 / 3; // yes', 'typescript'), ['yes']);
    });

    it('skips template literals but finds comments in interpolations', () => {
      assert.deepEqual(texts('const s = `// no ${ a /* yes */ } // no`; // yes', 'javascript'), ['yes', 'yes']);
      assert.deepEqual(texts('const s = `${ {a: 1}.a } // no`; // yes', 'typescript'), ['yes']);
      assert.deepEqual(texts('const s = `a\n// no\n`; // yes', 'typescript'), ['yes']);
    });
  });

  describe('Python', () => {
    it('finds hash comments and skips strings', () => {
      assert.deepEqual(texts('x = "# no"  # yes\ny = \'#\'', 'python'), ['yes']);
    });

    it('skips triple-quoted strings', () => {
      assert.deepEqual(texts('"""\n# no\n"""\n# yes\ns = \'\'\'# no\'\'\'', 'python'), ['yes']);
    });
  });

  describe('C#', () => {
    it('handles verbatim and raw strings', () => {
      assert.deepEqual(texts('var p = @"C:\\dir\\"" // no"; // yes', 'csharp'), ['yes']);
      assert.deepEqual(texts('var q = $@"{x} // no"; // yes', 'csharp'), ['yes']);
      assert.deepEqual(texts('var r = """\n// no\n"""; // yes', 'csharp'), ['yes']);
    });
  });

  describe('Go', () => {
    it('handles raw strings and runes', () => {
      assert.deepEqual(texts('s := `// no\n/* no */`; r := \'/\' // yes', 'go'), ['yes']);
    });
  });

  it('detects comments in every supported language', () => {
    for (const language of LANGUAGES) {
      const marker = language.lineComments[0];
      const comments = detectComments(`code ${marker} TODO: check ${language.id}\n`, language);
      assert.equal(comments.length, 1, language.id);
      assert.equal(comments[0].lines[0].text, `TODO: check ${language.id}`, language.id);
    }
  });
});

describe('language lookup', () => {
  it('resolves languages by VS Code id', () => {
    assert.equal(getLanguageById('typescriptreact')?.id, 'typescript');
    assert.equal(getLanguageById('cuda-cpp')?.id, 'cpp');
    assert.equal(getLanguageById('markdown'), undefined);
  });

  it('resolves languages by file extension', () => {
    assert.equal(getLanguageForPath('/src/main.RS')?.id, 'rust');
    assert.equal(getLanguageForPath('C:\\proj\\Program.cs')?.id, 'csharp');
    assert.equal(getLanguageForPath('/include/vec.hpp')?.id, 'cpp');
    assert.equal(getLanguageForPath('/a/README'), undefined);
    assert.equal(getLanguageForPath('/a/.py'), undefined);
  });
});
