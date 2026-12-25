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
test('where a line end ends the statement, each declaration stands on its own', () => {
  has('.go', 'package plant\n\nimport (\n\t"fmt"\n)\n\nvar limit = 3\n\nfunc Open(n int) error {\n\treturn nil\n}\n\nfunc total(\n\ta int,\n) int {\n\treturn a\n}\n', 'function Open 9-11', 'function total 13-17');
  has('.kt', '@file:JvmName("Plant")\npackage plant\n\nimport plant.water.Pump\nimport plant.water.Valve\n\ntypealias Litres = Int\nconst val LIMIT = 3\n\n@Works\ninternal class Station(private val pumps: List<Pump>) : Place(1), Closeable {\n    val size: Int\n        get() = pumps.size\n    override fun close() = pumps.forEach { it.stop() }\n    fun `it doesn\'t leak`() {\n    }\n}\n\nfun <T> List<T>.third(): T = this[2]\n', 'type Litres 7-7', 'property LIMIT 8-8', 'class Station 10-17', 'property Station.size 12-12', 'function Station.close 14-14', "function Station.it doesn't leak 15-16", 'function third 19-19');
  has('.swift', 'import Foundation\n\npublic protocol Openable {\n  var isOpen: Bool { get }\n  func open()\n}\n\nfinal class Valve: Openable {\n  private(set) var isOpen = false\n  class func make() -> Valve { Valve() }\n  func open()\n  {\n    isOpen = true\n  }\n}\n', 'protocol Openable 3-6', 'function Openable.open 5-5', 'class Valve 8-15', 'property Valve.isOpen 9-9', 'function Valve.make 10-10', 'function Valve.open 11-14');
  has('.scala', 'package plant\n\nimport plant.water._\n\ncase class Pump(litres: Int) extends Machine\n\nobject Station {\n  val limit = 3\n  def open(n: Int): Unit = {\n    println(n)\n  }\n}\n', 'class Pump 5-5', 'object Station 7-12', 'property Station.limit 8-8', 'def Station.open 9-11');
  has('.js', 'export const first = 1\n\n// The second one.\nexport const second = () => 2', 'const first 1-1', 'function second 4-4');
});
test('a word that is special in one language is a plain name in the others', () => {
  has('.java', 'class Box {\n  Object get(int i) { return null; }\n  void add(Object o) { }\n  boolean remove(Object o) { return true; }\n}\n', 'method Box.get 2-2', 'method Box.add 3-3', 'method Box.remove 4-4');
  has('.go', 'package a\n\nfunc init() {\n}\n\nfunc (b *Box) lock() {\n}\n', 'function init 3-4'); has('.ts', 'class Task {\n  set(a: number) { }\n  catch(f: Handler) { }\n}\n', 'method Task.set 2-2', 'method Task.catch 3-3');
  assert.deepEqual(all('.cs', 'class Box { int Size { get { return 1; } set { } } }\n'), ['class Box 1-1', 'property Box.Size 1-1']);
});
test('quotes and braces inside a text of any kind move nothing', () => {
  has('.rs', 'fn a() {\n  let s = r#"{"key": "{"#;\n}\nfn b() {\n  let s = "one {\n  two";\n}\nfn c() { }\n', 'function a 1-3', 'function b 4-7', 'function c 8-8');
  has('.cpp', 'void a() {\n  auto s = R"x({"key": ")x";\n  int n = 1\'000;\n}\nvoid b() { }\n', 'function a 1-4', 'function b 5-5');
});
