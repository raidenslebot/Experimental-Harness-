// What the index takes out of the languages: which declarations, whose they are, and from which line to which.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractBraces } from '../know/extract/brace.mjs';

// Every declaration as one line: kind Owner.name from-to
const all = (ext, text) => extractBraces(text, ext).map((s) => `${s.kind} ${s.parent ? `${s.parent}.` : ''}${s.name} ${s.line}-${s.end}`);
const has = (ext, text, ...wanted) => { const got = all(ext, text); for (const w of wanted) assert.ok(got.includes(w), `${w} is missing in:\n${got.join('\n')}`); return got; };

test('the first declaration of a file starts at its own line, not at the top of the file', () => {
  has('.c', '/* Moves water. */\n\n#include <stdio.h>\n\nint pump(int litres) {\n  return litres;\n}\n', 'function pump 5-7');
});
