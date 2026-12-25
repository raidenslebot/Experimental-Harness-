// Declarations in languages where indentation or keywords, not braces, mark the end of a block,
// plus headings and top-level keys of documents and data files.

const indentOf = (l) => /^[ \t]*/.exec(l)[0].replaceAll('\t', '    ').length;

// Ends each symbol before the next line that is indented as little as its own first line.
function byIndent(lines, starts, closes) {
  for (const s of starts) {
    let end = s.line;
    for (let i = s.line; i < lines.length; i += 1) {
      const l = lines[i];
      if (!l.trim()) continue;
      const ind = indentOf(l);
      if (ind < s.indent || (ind === s.indent && !/^\s*[)\]}]/.test(l))) { if (closes && ind === s.indent && closes.test(l)) end = i + 1; break; }
      end = i + 1;
    }
    s.end = end;
  }
  return starts;
}

function nest(symbols) {
  const stack = [];
  for (const s of symbols) {
    while (stack.length && stack.at(-1).indent >= s.indent) stack.pop();
    s.parent = stack.map((x) => x.name).join('.');
    if (s.kind === 'def' && stack.at(-1)?.kind === 'class') s.kind = 'method';
    stack.push(s);
  }
  return symbols;
}

function scan(lines, rules) {
  const out = [];
  lines.forEach((l, i) => {
    if (l.length > 2000) return;
    for (const [kind, re] of rules) {
      const m = re.exec(l);
      if (!m) continue;
      out.push({ kind: kind === '$1' ? m.groups.kind : kind, name: m.groups.name, parent: '', line: i + 1, end: i + 1, sig: l.trim().slice(0, 200), indent: indentOf(l) });
      return;
    }
  });
  return out;
}

const PY = [['class', /^\s*class\s+(?<name>\w+)/], ['def', /^\s*(?:async\s+)?def\s+(?<name>\w+)/], ['const', /^(?<name>[A-Z][A-Z0-9_]{2,})\s*(?::[^=]+)?=/]];
const GD = [['class', /^\s*class(?:_name)?\s+(?<name>\w+)/], ['def', /^\s*(?:static\s+)?func\s+(?<name>\w+)/], ['signal', /^signal\s+(?<name>\w+)/]];
const RB = [['$1', /^\s*(?<kind>class|module)\s+(?<name>[\w:]+)/], ['def', /^\s*def\s+(?<name>(?:self\.)?[\w?!=]+)/]];
const LUA = [['function', /^\s*(?:local\s+)?function\s+(?<name>[\w.:]+)/], ['function', /^\s*(?:local\s+)?(?<name>[\w.]+)\s*=\s*function\b/]];
const SH = [['function', /^\s*(?:function\s+)?(?<name>[\w-]+)\s*\(\)\s*\{?/]];
const PS = [['function', /^\s*(?:function|filter)\s+(?<name>[\w:-]+)/i]];
const SQL = [['$1', /^\s*create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+)?(?<kind>table|view|function|procedure|index|trigger|type)\s+(?:if\s+not\s+exists\s+)?(?<name>[\w."`[\]]+)/i]];
const INI = [['section', /^\s*\[+(?<name>[^\]]+)\]+/]];
const YAML = [['key', /^(?<name>[\w.-]+):(?:\s|$)/]];
const JSON_KEYS = [['key', /^(?: {2}| {4}|\t)"(?<name>[^"]+)"\s*:/]];

function markdown(lines) {
  const out = [];
  let fence = '';
  lines.forEach((l, i) => {
    const f = /^\s*(```+|~~~+)/.exec(l);
    if (f) { if (!fence) fence = f[1]; else if (l.trim().startsWith(fence)) fence = ''; return; }
    if (fence) return;
    const m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(l);
    if (m) out.push({ kind: `h${m[1].length}`, name: m[2].replace(/[*`]/g, ''), parent: '', line: i + 1, end: lines.length, sig: '', level: m[1].length });
  });
  out.forEach((s, i) => { const next = out.slice(i + 1).find((x) => x.level <= s.level); if (next) s.end = next.line - 1; });
  return out;
}

export const LINE_LANGS = {
  '.py': (l) => nest(byIndent(l, scan(l, PY))), '.pyi': (l) => nest(byIndent(l, scan(l, PY))), '.gd': (l) => nest(byIndent(l, scan(l, GD))),
  '.rb': (l) => nest(byIndent(l, scan(l, RB), /^\s*end\b/)), '.lua': (l) => byIndent(l, scan(l, LUA), /^\s*end\b/),
  '.sh': (l) => byIndent(l, scan(l, SH), /^\s*\}/), '.bash': (l) => byIndent(l, scan(l, SH), /^\s*\}/),
  '.ps1': (l) => byIndent(l, scan(l, PS), /^\s*\}/), '.psm1': (l) => byIndent(l, scan(l, PS), /^\s*\}/),
  '.sql': (l) => scan(l, SQL), '.ini': (l) => scan(l, INI), '.toml': (l) => scan(l, INI), '.cfg': (l) => scan(l, INI),
  '.yml': (l) => byIndent(l, scan(l, YAML)), '.yaml': (l) => byIndent(l, scan(l, YAML)), '.json': (l) => (l.length > 20000 ? [] : scan(l, JSON_KEYS)),
  '.md': markdown, '.mdx': markdown,
};

export function extractLines(text, ext) {
  return LINE_LANGS[ext](text.split(/\r?\n/)).map(({ indent, level, ...s }) => s);
}
