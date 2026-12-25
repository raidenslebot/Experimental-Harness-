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
test('a block that only wraps declarations hides none of them', () => {
  has('.h', '#ifdef __cplusplus\nextern "C" {\n#endif\nstruct tank {\n  int litres;\n};\nstatic inline int fill(int n) {\n  return n;\n}\n#ifdef __cplusplus\n}\n#endif\n', 'struct tank 4-6', 'function fill 7-9');
  has('.cpp', 'namespace plant {\nnamespace {\nvoid hidden() { }\n}\nvoid open() { }\n}\n', 'function plant.hidden 3-3', 'function plant.open 5-5');
  has('.rs', 'cfg_net! {\n    /// A pump.\n    #[derive(Debug)]\n    pub struct Pump;\n    impl Pump {\n        pub fn start(&self) { }\n    }\n}\n#[cfg(test)]\nimpl Drop for Pump {\n    fn drop(&mut self) { }\n}\nextern "C" {\n    fn close(n: i32);\n}\nmacro_rules! seal { () => { fn no() { } } }\n', 'struct Pump 3-4', 'function Pump.start 6-6', 'function Drop for Pump.drop 11-11', 'function close 14-14', 'macro seal 16-16').forEach((x) => assert.doesNotMatch(x, / no /));
  has('.ts', 'declare global {\n  interface Window { plant: string }\n}\n', 'interface Window 2-2'); has('.kt', 'class Pump {\n    companion object {\n        fun make() = Pump()\n    }\n}\n', 'function Pump.make 3-3');
});
test('constants, statics and type names of Rust are declarations too', () => {
  has('.rs', 'pub(crate) const LIMIT: usize = 3;\nstatic mut COUNT: AtomicU32 = AtomicU32::new(0);\npub type Result<T> = std::result::Result<T, Error>;\nimpl Iterator for Drops {\n    type Item = u8;\n    const MOST: u8 = 1;\n}\n', 'const LIMIT 1-1', 'const COUNT 2-2', 'type Result 3-3', 'type Iterator for Drops.Item 5-5', 'const Iterator for Drops.MOST 6-6');
});
test('both branches of an #if may open the same brace, and #define declares', () => {
  const got = has('.c', '#ifndef TANK_H\n#define TANK_H\n#define TANK_MAX 12 /* litres,\n   not gallons */\n#define EACH(t, i) \\\n  for (int i = 0; \\\n       i < (t)->n; i++) {\n#ifdef FAST\nint fill(int a) {\n  if (a) {\n#else\nint fill(long a) {\n  while (a) {\n#endif\n    a--;\n  }\n}\n#if 0\nint old(void) {\n#endif\nint drain(void) {\n  return 0;\n}\n#endif\n', 'macro TANK_MAX 3-4', 'macro EACH 5-7', 'function fill 9-17', 'function fill 12-17', 'function drain 21-23');
  assert.ok(!got.some((x) => x.startsWith('macro TANK_H ')));
  has('.cs', 'class A {\n#if NET\n  void Go(int a) {\n#else\n  void Go() {\n#endif\n    a();\n  }\n  void End() { }\n}\n', 'method A.Go 3-8', 'method A.Go 5-8', 'method A.End 9-9');
});
test('a function of Rust may be called new', () => { has('.rs', 'impl Pump {\n    pub const fn new() -> Self { Pump }\n}\n', 'function Pump.new 2-2'); });
test('C: types get the name behind their body, and fields and variables count', () => {
  const got = has('.c', 'typedef struct tank_s {\n  int litres;\n  union {\n    char *name;\n    int id;\n  };\n  void (*spill)(int);\n  struct { int a; } inner;\n  unsigned full : 1;\n} tank_t, *tank_ptr;\ntypedef enum { LOW, HIGH } level_t;\ntypedef unsigned long size;\ntypedef int (*pump_fn)(int);\nstatic const char *names[] = {\n  "a",\n};\nstruct tank_s;\nextern int elsewhere;\nint total(void);\n__attribute__((noinline))\nstatic int *total(\n    int a) {\n  return 0;\n}\nMACRO(x)\n\nTEST(tank, fills) {\n}\n',
    'struct tank_s 1-10', 'type tank_t 1-10', 'type tank_ptr 1-10', 'field tank_s.litres 2-2', 'field tank_s.name 4-4', 'field tank_s.spill 7-7', 'struct tank_s.inner 8-8', 'field tank_s.inner.a 8-8', 'field tank_s.full 9-9', 'enum level_t 11-11', 'type size 12-12', 'type pump_fn 13-13', 'variable names 14-16', 'function total 20-24', 'function tank.fills 27-28');
  assert.equal(got.length, 18, got.join('\n'));
});
test('C++: templates, specialisations, operators, default values and members outside their class', () => {
  const got = has('.cpp', '#include <map>\nPLANT_BEGIN\nnamespace plant {\ntemplate <typename T, ENABLE_IF(is_ok<T>::value)>\nclass PLANT_API tank final : public base<T>, private other {\n public:\n  using value_type = T;\n  explicit tank(int n = 3) : n_{n}, m_(n) {\n  }\n  virtual void fill(int n) = 0;\n  bool operator==(const tank& o) const { return true; }\n  explicit operator bool() const noexcept { return true; }\n private:\n  std::map<int, std::pair<int, T>> parts_;\n  int n_ = 0;\n};\ntemplate <>\nstruct formatter<tank<int>, char, enable_if_t<(1 > 0)>> : base<int> {\n  auto parse(ctx& c) -> decltype(c.begin()) { return c.begin(); }\n};\ntemplate <typename T> std::map<int, T> tank<T>::drain(int a = f(1)) const {\n}\nclass later;\nenum class level : unsigned char { low };\n}  // namespace plant\n',
    'namespace plant 3-25', 'class plant.tank 4-16', 'type plant.tank.value_type 7-7', 'function plant.tank.tank 8-9', 'function plant.tank.fill 10-10', 'function plant.tank.operator== 11-11', 'function plant.tank.operator bool 12-12', 'field plant.tank.parts_ 14-14', 'field plant.tank.n_ 15-15', 'struct plant.formatter 17-20', 'function plant.formatter.parse 19-19', 'function plant.tank.drain 21-22', 'enum plant.level 24-24');
  assert.equal(got.length, 14, got.join('\n'));
});
test('Go: a method belongs to its receiver, and constants, variables, fields and groups count', () => {
  has('.go', 'package plant\n\nconst Limit = 3\n\nconst (\n\tLow = iota // one\n\tHigh\n)\n\nvar (\n\t_ Pump = (*Tank)(nil)\n\tErrDry = errors.New("dry")\n\ttable = map[string]int{\n\t\t"a": 1,\n\t}\n)\n\ntype (\n\tID struct{}\n\tPump interface {\n\t\tStart(ctx Context) error\n\t}\n)\n\ntype Tank[T any] struct {\n\tsync.Mutex\n\tName, Label string `json:"name"`\n\tparts map[string]struct{}\n}\n\nfunc (t *Tank[T]) Start(ctx Context) error {\n\treturn nil\n}\n\nfunc (Tank) stop() {}\n',
    'const Limit 3-3', 'const Low 6-6', 'const High 7-7', 'variable ErrDry 12-12', 'variable table 13-15', 'type ID 19-19', 'type Pump 20-22', 'method Pump.Start 21-21', 'type Tank 25-29', 'field Tank.Name 27-27', 'field Tank.parts 28-28', 'method Tank.Start 31-33', 'method Tank.stop 35-35').forEach((x) => assert.doesNotMatch(x, / _ /));
});
test('JavaScript: declarations inside a function, in objects, on prototypes and in fields', () => {
  has('.js', '(function ($) {\n  function open(a) {\n    if (a) { return; }\n  }\n  const shut = async (a) => {\n    open(a);\n  };\n  Tank.prototype.fill = function (n) {\n  };\n  exports.api = {\n    start() {\n    },\n    stop: function () {\n    },\n  };\n  class Pump {\n    run() { }\n  }\n})(jQuery);\n\nconst LIMIT = 3;\nconst fs = require("fs");\nexports.drain = (n) => n;\nTank.prototype.empty = function () {\n};\n',
    'function open 2-4', 'function shut 5-7', 'function Tank.fill 8-9', 'method start 11-12', 'method stop 13-14', 'class Pump 16-18', 'method Pump.run 17-17', 'const LIMIT 21-21', 'function drain 23-23', 'function Tank.empty 24-25').forEach((x) => assert.doesNotMatch(x, / (?:if|fs) /));
  has('.ts', 'export class Store {\n  private size?: number\n  static count = 0;\n  onClick = async (e: Event) => {\n    this.size = 1;\n  }\n  static {\n    go();\n  }\n}\nexport interface Options {\n  root: string\n  nested: { a: number }\n  load?(id: string): void\n}\nexport function read(): { a: string } {\n  return x;\n}\nconst total = (a + b) * 2;\n',
    'property Store.size 2-2', 'property Store.count 3-3', 'method Store.onClick 4-6', 'property Options.root 12-12', 'property Options.nested 13-13', 'function read 16-18', 'const total 19-19').forEach((x) => assert.doesNotMatch(x, / Store\.(?:static|go) /));
});
test('Java and Rust: types and methods inside a method', () => {
  has('.java', 'class Plant {\n  void go() {\n    run(new Task() {\n      @Override\n      public void done(int n) {\n      }\n    });\n    class Local {\n      void here() { }\n    }\n    if (a) { }\n  }\n  void end() { }\n}\n', 'method Plant.go.done 5-6', 'class Plant.go.Local 8-10', 'method Plant.go.Local.here 9-9', 'method Plant.end 13-13');
  has('.rs', '#[test]\nfn flows() {\n    struct Probe;\n    const TIMES: u8 = 3;\n    impl Drop for Probe {\n        fn drop(&mut self) { }\n    }\n    fn help(a: u8) -> u8 {\n        a\n    }\n    let x = Probe { };\n}\n', 'struct flows.Probe 3-3', 'const flows.TIMES 4-4', 'function Drop for Probe.drop 6-6', 'function flows.help 8-10');
});
test('a word in a text or in an annotation declares nothing', () => {
  assert.deepEqual(all('.java', 'class Plant {\n  static final String BAD = "Malformed class name";\n  @Hint(value = @Text(lines = { @Line("a class b"), @Line(f(1)) }))\n  int size = 1;\n}\n'), ['class Plant 1-5', 'field Plant.BAD 2-2', 'field Plant.size 3-4']);
});
test('the values of an enum are found in every language', () => {
  has('.cs', 'enum Level : byte {\n  /// Not much.\n  [Text("low, very")] Low = 1 << 0,\n  High\n}\n', 'member Level.Low 3-3', 'member Level.High 4-4');
  has('.java', 'enum Level {\n  LOW("a, b"), HIGH("b") {\n    int n() { return 1; }\n  };\n  private final String text;\n  Level(String t) { text = t; }\n}\n', 'member Level.LOW 2-2', 'member Level.HIGH 2-4', 'field Level.text 5-5', 'method Level.Level 6-6');
  has('.ts', 'export enum Level {\n  Low = "low",\n  High\n}\n', 'member Level.Low 2-2', 'member Level.High 3-3');
  has('.rs', 'pub enum Level {\n    #[default]\n    Low,\n    High(u8, u8),\n    Custom { litres: u8, at: u8 },\n}\n', 'member Level.Low 2-3', 'member Level.High 4-4', 'member Level.Custom 5-5');
  has('.c', 'enum level {\n  LOW = 1, /* a, b */\n  HIGH\n};\ntypedef enum { ON, OFF } state;\nenum { LONE };\nint after(void) { return 0; }\n', 'member level.LOW 2-2', 'member level.HIGH 3-3', 'member state.OFF 5-5', 'member LONE 6-6', 'function after 7-7');
  has('.kt', 'enum class Level(val n: Int) {\n    LOW(1),\n    HIGH(2);\n    fun next() = 1\n}\n', 'member Level.LOW 2-2', 'member Level.HIGH 3-3', 'function Level.next 4-4'); has('.swift', 'enum Level {\n  case low\n  case high(Int)\n}\n', 'member Level.low 2-2', 'member Level.high 3-3');
});
