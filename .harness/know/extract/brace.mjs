// Finds declarations and the lines they span in languages that group code with braces.
// It reads structure only (strings and comments are skipped properly), which is enough to locate and cut out
// the right lines. It is not a compiler and does not resolve types.

const ID = '[A-Za-z_$][\\w$]*';
const GEN = '(?:\\s*<[^;{}()]*>)?';
// Words such as private(set) or sealed in front of a declaration, and a name that may stand in backticks.
const LOW = '^(?:[a-z]+(?:[(\\[][\\w.]+[)\\]])?\\s+)*', QUOTED = `(?:${ID}|\`[^\`]+\`)`;

// Each rule: [kind, RegExp with a "name" group, opens a scope whose members are worth listing].
const RULES = {
  cs: [
    ['namespace', /^(?:file\s+)?namespace\s+(?<name>[\w.]+)$/, true],
    ['delegate', new RegExp(`\\bdelegate\\s+.+?\\s(?<name>${ID})${GEN}\\s*\\(`)],
    ['$1', new RegExp(`(?:^|\\s)(?<kind>class|struct|interface|enum|record(?:\\s+(?:class|struct))?)\\s+(?<name>${ID})`), true],
    ['event', new RegExp(`\\bevent\\s+.+?\\s(?<name>${ID})\\s*(?:=|$)`)],
    ['method', new RegExp(`(?:^|[\\s.>\\]?*])(?<name>operator\\s*[^\\s(]+|~?${ID})${GEN}\\s*\\(`)],
    ['property', new RegExp(`[\\s.>\\]?](?<name>${ID}|this\\s*\\[.*\\])$`)],
    ['field', new RegExp(`[\\s>\\]?*](?<name>${ID})\\s*(?:,|$)`)],
  ],
  java: [
    ['$1', new RegExp(`(?:^|\\s)(?<kind>class|interface|enum|record|@interface)\\s+(?<name>${ID})`), true],
    ['method', new RegExp(`(?:^|[\\s>\\]])(?<name>${ID})\\s*\\(`)],
    ['field', new RegExp(`[\\s>\\]](?<name>${ID})\\s*(?:,|\\[\\]|$)`)],
  ],
  js: [
    ['namespace', new RegExp(`^(?:export\\s+)?(?:declare\\s+)?(?:namespace|module)\\s+(?<name>[\\w.$"']+)`), true],
    ['$1', new RegExp(`(?:^|\\s)(?<kind>class|interface|enum)\\s+(?<name>${ID})`), true],
    ['type', new RegExp(`^(?:export\\s+)?(?:declare\\s+)?type\\s+(?<name>${ID})`)],
    ['function', new RegExp(`(?:^|\\s)function\\s*\\*?\\s*(?<name>${ID})\\s*(?:<|\\()`)],
    ['function', new RegExp(`^(?:export\\s+)?(?:const|let|var)\\s+(?<name>${ID})\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(?:function\\b|\\(|${ID}\\s*=>|<)`)],
    ['const', new RegExp(`^export\\s+(?:const|let|var)\\s+(?<name>${ID})`)],
    ['method', new RegExp(`^(?:(?:public|private|protected|static|async|get|set|override|abstract|readonly|\\*)\\s+)*(?<name>#?${ID})${GEN}\\s*\\(`), false, 'type'],
  ],
  go: [
    ['method', new RegExp(`^func\\s*\\([^)]*\\)\\s*(?<name>${ID})`)],
    ['function', new RegExp(`^func\\s+(?<name>${ID})`)],
    ['type', new RegExp(`^type\\s+(?<name>${ID})`)],
  ],
  rust: [
    ['function', new RegExp(`(?:^|\\s)fn\\s+(?<name>${ID})`)],
    ['$1', new RegExp(`(?:^|\\s)(?<kind>struct|enum|trait|union|mod)\\s+(?<name>${ID})`), true],
    ['impl', /^(?:unsafe\s+)?impl(?:\s*<[^{]*?>)?\s+(?<name>[^{]+?)(?:\s+where\b.*)?$/, true],
    ['macro', new RegExp(`^macro_rules!\\s*(?<name>${ID})`)],
    ['const', new RegExp(`^(?:pub(?:\\([^)]*\\))?\\s+)?(?:const|static)\\s+(?:mut\\s+)?(?<name>${ID})\\s*:`)],
    ['type', new RegExp(`^(?:pub(?:\\([^)]*\\))?\\s+)?type\\s+(?<name>${ID})`)],
  ],
  kt: [
    ['$1', new RegExp(`${LOW}(?<kind>class|object|interface)\\s+(?<name>${QUOTED})`), true],
    ['function', new RegExp(`${LOW}fun\\s+(?:<[^(]*>\\s*)?(?:[^(]*?\\.)?(?<name>${QUOTED})\\s*\\(`)],
    ['property', new RegExp(`${LOW}va[lr]\\s+(?:<[^>]*>\\s*)?(?:[\\w.<>?, ]+\\.)?(?<name>${QUOTED})`)],
    ['type', new RegExp(`${LOW}typealias\\s+(?<name>${ID})`)],
  ],
  scala: [
    ['$1', new RegExp(`${LOW}(?<kind>class|object|trait|enum)\\s+(?<name>${QUOTED})`), true],
    ['def', new RegExp(`${LOW}def\\s+(?<name>${QUOTED}|[^\\s\\w([:=]+)`)],
    ['property', new RegExp(`${LOW}va[lr]\\s+(?<name>${QUOTED})`)],
    ['type', new RegExp(`${LOW}type\\s+(?<name>${ID})`)],
  ],
  swift: [
    ['$1', new RegExp(`${LOW}(?<kind>class|struct|enum|protocol|extension|actor)\\s+(?!(?:func|var|let|subscript)\\b)(?<name>[\\w.]+)`), true],
    ['function', new RegExp(`${LOW}func\\s+(?<name>${QUOTED}|[^\\s\\w(]+)\\s*(?:<|\\()`)],
    ['function', new RegExp(`${LOW}(?<name>init|deinit)\\b`)],
    ['property', new RegExp(`${LOW}(?:var|let)\\s+(?<name>${QUOTED})`)],
    ['type', new RegExp(`${LOW}(?:typealias|associatedtype)\\s+(?<name>${ID})`)],
  ],
  c: [
    ['namespace', /^(?:inline\s+)?namespace\s+(?<name>[\w:]+)$/, true],
    ['$1', new RegExp(`(?:^|\\s)(?<kind>class|struct|union|enum(?:\\s+class)?)\\s+(?:\\w+\\s+)?(?<name>${ID})\\s*(?:final\\s*)?(?::[^:].*)?$`), true],
    ['function', new RegExp(`(?:^|[\\s*&])(?<name>(?:${ID}::)*~?${ID})\\s*\\([^=]*$`)],
  ],
  php: [
    ['namespace', /^(?:<\?php\s+)?namespace\s+(?<name>[\w\\]+)$/, true],
    ['$1', new RegExp(`(?:^|\\s)(?<kind>class|interface|trait|enum)\\s+(?<name>${ID})`), true],
    ['function', new RegExp(`(?:^|\\s)function\\s*&?\\s*(?<name>${ID})\\s*\\(`)],
  ],
};

export const BRACE_LANGS = {
  '.cs': 'cs', '.java': 'java', '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'js', '.ts': 'js', '.mts': 'js', '.cts': 'js', '.tsx': 'js',
  '.go': 'go', '.rs': 'rust', '.kt': 'kt', '.kts': 'kt', '.scala': 'scala', '.sc': 'scala', '.swift': 'swift', '.dart': 'java', '.php': 'php',
  '.c': 'c', '.h': 'c', '.cc': 'c', '.cpp': 'c', '.cxx': 'c', '.hpp': 'c', '.hh': 'c', '.m': 'c', '.mm': 'c', '.hlsl': 'c', '.glsl': 'c', '.shader': 'c', '.cginc': 'c', '.compute': 'c',
};

// Languages in which a line end also ends the statement, and when: head is the statement so far, next the text after the line.
const soft = (head, next) => {
  const { sig } = splitAttributes(head);
  return !!sig && !/^(?:[a-z]+(?:[(\[][\w.]+[)\]])?\s*)$/.test(sig) && !/(?:[=,+\-*/%&|?:(<.]|->|\b(?:by|in|is|as|else|extends|with))$/.test(head) && !/^\s*(?:[{.=&|:]|\?[.:]|->|(?:where|by|extends|with|else|throws|rethrows)\b)/.test(next);
};
const LINE_ENDS = {
  js: (head, next, inType) => {
    const word = /^\s*([\w$#@}*]+)/.exec(next)?.[1];
    return !!word && (inType ? !/[=,+\-*/&|?:(<.]$/.test(head) : /^(?:export|import|const|let|var|function|class|interface|type|enum|async|abstract|declare|namespace|@\w+)$/.test(word) && !/(?:export|default|async|abstract|declare)$/.test(head));
  },
  go: (head) => /(?:[\p{L}\p{N}_)\]}"'`]|\+\+|--)$/u.test(head),
  kt: soft, scala: soft, swift: soft,
};

// Blocks that only wrap declarations: what stands in them belongs to whatever is around them.
const THROUGH = {
  c: /(?:^|\s)(?:namespace|extern\s*"C(?:\+\+)?")$/, js: /^(?:declare\s+)?global$/, kt: /(?:^|\s)companion\s+object$/,
  rust: /^(?:[\w:]+!|(?:unsafe\s+)?extern(?:\s*"[^"]*")?|(?:else\s*)?if\s+#\[.*\]|else)$/,
};

// Where no word like fn or def announces a function, one of these in front of the parentheses means something else.
const NOT_A_NAME = new Set(['if', 'for', 'foreach', 'while', 'switch', 'catch', 'using', 'return', 'else', 'do', 'try', 'new', 'throw', 'case', 'default', 'await', 'yield', 'typeof', 'sizeof']);
// Words of C# that any other language gives to its functions: Go has its init, Java its get and remove.
const BY_SHAPE = new Set(['cs', 'java', 'js', 'c']), CS_WORDS = new Set(['lock', 'fixed', 'checked', 'unchecked', 'nameof', 'get', 'set', 'init', 'add', 'remove', 'when', 'where', 'in', 'is', 'as']);

// Removes leading [Attribute(...)] or @Annotation(...) groups and returns them separately.
function splitAttributes(head) {
  const attrs = [];
  let h = head.trim();
  for (;;) {
    const at = /^#!?(?=\[)/.exec(h)?.[0].length || 0; // #[...] in Rust
    if (h[at] === '[') {
      let depth = 0, i = at, q = '';
      for (; i < h.length; i += 1) {
        const c = h[i];
        if (q) { if (c === '\\') i += 1; else if (c === q) q = ''; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '[' || c === '(') depth += 1;
        else if (c === ']' || c === ')') { depth -= 1; if (!depth) break; }
      }
      if (i >= h.length) return { attrs, sig: h };
      attrs.push(h.slice(at + 1, i));
      h = h.slice(i + 1).trim();
    } else {
      const m = /^@(?!interface)[\w.]+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*/.exec(h);
      if (!m) return { attrs, sig: h };
      attrs.push(m[0].trim());
      h = h.slice(m[0].length).trim();
    }
  }
}

// Position of the first "=" or "=>" outside brackets and strings, or -1. Comparison operators don't count.
function assignAt(s) {
  let depth = 0, q = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q) { if (c === '\\') i += 1; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (c === '=' && depth <= 0) {
      if (s[i + 1] === '=') { i += 1; continue; }
      if ('=!<>'.includes(s[i - 1]) || /operator\s*\S*$/.test(s.slice(0, i))) continue;
      return i;
    }
  }
  return -1;
}
// What ends a raw string that starts with the quote at i, or nothing: r#"..."# in Rust, R"x(...)x" in C++. Quotes and braces inside are text.
const rawEnd = (lang, text, i) => {
  const before = text.slice(Math.max(0, i - 20), i);
  if (lang === 'rust') { const m = /(?:^|\W)[bc]?r(#*)$/.exec(before); return m ? `"${m[1]}` : ''; }
  const m = lang === 'c' && /(?:^|\W)(?:u8|[uUL])?R$/.test(before) && /^"([^\s()\\]{0,16})\(/.exec(text.slice(i, i + 20));
  return m ? `)${m[1]}"` : '';
};
const TRIPLE = new Set(['cs', 'java', 'kt', 'scala', 'swift']), MANY_LINES = new Set(['rust', 'php']);
const noGenerics = (s) => { let t = s, u; do { u = t; t = t.replace(/<[^<>]*>/g, ''); } while (t !== u); return t; };

export function extractBraces(text, ext) {
  const lang = BRACE_LANGS[ext];
  const rules = RULES[lang];
  const hashLine = lang === 'cs' || lang === 'c';
  const out = [];
  const stack = []; // { sym, owner, open }: what ends here, whose the declarations inside are, and whether they are listed
  let line = 1, last = 1; // last: the line of the last sign that was no comment
  let headStart = 0;
  let headLine = 0;
  let cuts = []; // comment ranges inside the current header
  let paren = 0, guard = '';
  const branches = []; // the open #if: the state at its start and at the end of its first branch
  const n = text.length;

  const scope = () => (stack.length ? stack[stack.length - 1] : { open: true, owner: null });
  const reset = (i) => { headStart = i; headLine = 0; cuts = []; };
  const header = (end) => {
    let s = '', p = headStart;
    for (const [a, b] of cuts) { s += text.slice(p, a) + ' '; p = b; }
    return (s + text.slice(p, end)).replace(/\s+/g, ' ').trim();
  };

  const now = () => ({ stack: stack.slice(), paren, headStart, headLine, cuts: cuts.slice() });
  // Goes back to a state. What was read meanwhile, from a to b, belongs to no header.
  const goTo = (s, a, b) => { stack.splice(0, stack.length, ...s.stack); ({ paren, headLine } = s); if (headLine) { headStart = s.headStart; cuts = [...s.cuts, [a, b]]; } else reset(b); };
  // What another branch opened ends where its twin in the first branch does.
  const twins = (b) => stack.forEach((x, k) => { const y = b.first.stack[k]; if (y?.sym && x.sym && x.sym !== y.sym) (y.twins ||= []).push(x.sym); });
  // A line for the preprocessor, with all lines it goes on over. #if and #else open and close the same braces twice, so each
  // branch starts from the same state, and after #endif the first one counts. What stands in #if 0 never does.
  function directive(i) {
    let e = text.indexOf('\n', i); while (e > 0 && /\\\r?$/.test(text.slice(e - 2, e))) e = text.indexOf('\n', e + 1);
    if (e < 0) e = n;
    const o = text.slice(i, e).lastIndexOf('/*'), c = o > 0 ? text.indexOf('*/', i + o) : -1; if (c > e) e = c + 2;
    const from = line, [, word, rest] = /^#[ \t]*(\w*)[ \t]*([^\n]*)/.exec(text.slice(i, Math.min(e, i + 300)));
    for (let k = text.indexOf('\n', i); k >= 0 && k < e; k = text.indexOf('\n', k + 1)) line += 1;
    const b = branches.at(-1); cuts.push([i, e]);
    if (/^if/.test(word)) branches.push({ at: now(), start: i, dead: /^0\b/.test(rest) });
    else if (/^el/.test(word) && b) {
      if (b.dead) b.dead = false; else if (!b.first) { b.first = now(); b.other = i; } else twins(b);
      goTo(b.at, b.start, e);
    } else if (word === 'endif' && b) { branches.pop(); if (b.first) { twins(b); goTo(b.first, b.other, e); } else if (b.dead) goTo(b.at, b.start, e); } else if (word === 'define' && lang === 'c') {
      const [, name, value] = /^(\w+)(.*)/.exec(rest) || [];
      // The name that keeps a header from being read twice says nothing.
      if (name && (value.trim() || guard !== name)) out.push({ kind: 'macro', name, parent: '', line: from, end: line, sig: `#define ${rest}`.slice(0, 220).trim() });
    }
    guard = word === 'ifndef' ? rest.trim() : '';
    return e;
  }
  // A statement that ends without a sign of its own.
  function finish(i) {
    const hit = classify(i, ';');
    if (hit) { hit.s.end = last; out.push(hit.s); }
    reset(i + 1);
  }
  function classify(end, terminator) {
    const { open, owner: sym } = scope();
    if (!open) return null;
    const { attrs, sig } = splitAttributes(header(end));
    if (!sig || sig[0] === '=' || sig[0] === ')' || sig.length > 4000) return null;
    const inType = sym && !['namespace', 'mod', 'module'].includes(sym.kind);
    const eq = assignAt(sig);
    const arrow = eq >= 0 && sig[eq + 1] === '>';
    const left = eq >= 0 ? sig.slice(0, eq).trim() : sig;
    if (sym?.kind === 'enum' && lang !== 'java' && lang !== 'rust' && lang !== 'swift') return null;
    for (const [kindRule, re, opens, where] of rules) {
      if (where === 'type' && !inType) continue;
      if (lang === 'cs' && !inType && ['method', 'property', 'field', 'event'].includes(kindRule)) continue;
      if (lang === 'java' && !inType && ['method', 'field'].includes(kindRule)) continue;
      if (terminator === '{' && kindRule === 'field') continue;
      if (terminator === '{' && ['property', 'const'].includes(kindRule) && eq >= 0 && !arrow) continue;
      if (terminator === ';' && kindRule === 'property' && lang === 'cs' && !arrow) continue;
      if (terminator === ';' && kindRule === 'function' && lang === 'c') continue;
      const probe = kindRule === 'field' ? noGenerics(left) : ['method', 'property', 'event'].includes(kindRule) ? left : sig;
      if (kindRule === 'field' && arrow) continue;
      const m = re.exec(probe);
      if (!m) continue;
      const name = m.groups.name.replace(/\s+/g, ' ').replace(/^`|`$/g, '').trim();
      if (BY_SHAPE.has(lang) && ((NOT_A_NAME.has(name) && !(lang === 'js' && inType)) || (lang === 'cs' && CS_WORDS.has(name)))) return null;
      const kind = kindRule === '$1' ? m.groups.kind.split(' ')[0].replace('@', '') : kindRule;
      const cleaned = kind === 'field' || kind === 'const' ? sig : left;
      const s = { kind, name, parent: sym ? (sym.parent && sym.kind !== 'impl' ? `${sym.parent}.${sym.name}` : sym.name) : '', line: headLine, end: line, sig: cleaned.length > 220 ? `${cleaned.slice(0, 217)}...` : cleaned };
      if (attrs.length) s.attrs = attrs;
      return { s, opens: !!opens };
    }
    return null;
  }

  for (let i = 0; i < n; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 10) {
      if (LINE_ENDS[lang] && headLine && paren === 0 && scope().open && !stack.at(-1)?.inline && LINE_ENDS[lang](header(i), text.slice(i + 1, i + 160), scope().owner && scope().owner.kind !== 'namespace')) finish(i);
      line += 1; continue;
    }
    if (c <= 32) continue;
    // Comments
    if (c === 47) {
      const d = text.charCodeAt(i + 1);
      if (d === 47) { let e = text.indexOf('\n', i); if (e < 0) e = n; cuts.push([i, e]); i = e - 1; continue; }
      if (d === 42) {
        let e = text.indexOf('*/', i + 2); e = e < 0 ? n : e + 2;
        for (let k = text.indexOf('\n', i); k >= 0 && k < e; k = text.indexOf('\n', k + 1)) line += 1;
        cuts.push([i, e]); i = e - 1; continue;
      }
      if (lang === 'js') { // a regular expression literal, if a value can start here
        let p = i - 1; while (p >= 0 && text.charCodeAt(p) <= 32) p -= 1;
        const before = p >= 0 ? text[p] : '';
        if (!before || '(,=:[!&|?{};+-*%<>~^'.includes(before) || /(?:^|[^\w$.])(?:return|typeof|case|in|of|delete|void|throw|new|do|else)$/.test(text.slice(Math.max(0, p - 10), p + 1))) {
          let k = i + 1, cls = false;
          for (; k < n; k += 1) { const ch = text[k]; if (ch === '\\') k += 1; else if (ch === '\n') break; else if (ch === '[') cls = true; else if (ch === ']') cls = false; else if (ch === '/' && !cls) break; }
          if (text[k] === '/') { if (!headLine) headLine = line; i = k; continue; }
        }
      }
    }
    if (c === 35 && hashLine && /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', i) + 1, i))) { i = directive(i) - 1; continue; }
    if (!headLine) headLine = line;
    last = line;
    // Strings and characters
    if (c === 34 || c === 39 || c === 96) {
      if (c === 39 && (lang === 'rust' || lang === 'scala') && !/^'(?:\\.[^']*|[^\\'])'/.test(text.slice(i, i + 12))) continue; // a lifetime
      if (c === 96 && (lang === 'c' || lang === 'cs' || lang === 'java' || lang === 'php' || lang === 'rust')) continue;
      if (c === 39 && lang === 'c' && /(?:^|[^\w'])\d[\w.']*$/.test(text.slice(Math.max(0, i - 24), i))) continue; // 1'000'000
      let k = i + 1; const close = c === 34 ? rawEnd(lang, text, i) : '';
      if (close) { k = text.indexOf(close, i + 1); k = k < 0 ? n : k + close.length - 1; } else if (c === 34 && TRIPLE.has(lang) && text.startsWith('"""', i)) { // raw or multi-line string
        let q = 3; while (text.charCodeAt(i + q) === 34) q += 1;
        k = text.indexOf('"'.repeat(q), i + q); k = k < 0 ? n : k + q - 1;
      } else {
        const p1 = text[i - 1], p2 = text[i - 2];
        const verbatim = lang === 'cs' && c === 34 && (p1 === '@' || (p1 === '$' && p2 === '@'));
        const interp = (lang === 'cs' && c === 34 && (p1 === '$' || (p1 === '@' && p2 === '$'))) || (c === 96 && lang === 'js');
        let depth = 0;
        for (; k < n; k += 1) {
          const ch = text.charCodeAt(k);
          if (ch === 92 && !verbatim && !(c === 96 && lang === 'go')) { k += 1; continue; }
          if (interp && depth === 0 && ch === 123 && (c !== 96 || text.charCodeAt(k - 1) === 36)) { if (c === 34 && text.charCodeAt(k + 1) === 123) { k += 1; continue; } depth = 1; continue; }
          if (interp && depth > 0) { if (ch === 123) depth += 1; else if (ch === 125) depth -= 1; else if (ch === 34 || (ch === 39 && c === 96)) { let z = k + 1; while (z < n && text.charCodeAt(z) !== ch && text.charCodeAt(z) !== 10) { if (text.charCodeAt(z) === 92) z += 1; z += 1; } if (text.charCodeAt(z) === ch) k = z; } continue; }
          if (ch === c) { if (verbatim && text.charCodeAt(k + 1) === 34) { k += 1; continue; } break; }
          if (ch === 10 && c !== 96 && !verbatim && !MANY_LINES.has(lang)) { k -= 1; break; } // unterminated
        }
      }
      for (let z = text.indexOf('\n', i); z >= 0 && z <= k && z < n; z = text.indexOf('\n', z + 1)) line += 1;
      last = line; i = k; continue;
    }
    if (c === 40) { paren += 1; continue; }
    if (c === 41) { paren = Math.max(0, paren - 1); continue; }
    if (c === 123) {
      // Inside parentheses or after "=", the braces are part of the statement (a default value, an initializer),
      // so the header carries on after them.
      const hit = paren === 0 ? classify(i, '{') : null;
      const inline = !hit && (paren > 0 || stack.at(-1)?.inline || (scope().open && assignAt(header(i)) >= 0));
      if (hit) out.push(hit.s);
      const clear = !hit && !inline && scope().open && THROUGH[lang]?.test(splitAttributes(header(i)).sig);
      stack.push({ sym: hit?.s ?? null, owner: clear ? scope().owner : hit?.s, open: clear || !!hit?.opens, inline, paren });
      paren = 0;
      if (!inline) reset(i + 1);
      continue;
    }
    if (c === 125) {
      const top = stack.pop();
      if (top) { for (const x of [top.sym, ...(top.twins || [])]) if (x) x.end = line; paren = top.paren; }
      if (!top?.inline) reset(i + 1);
      continue;
    }
    if (c === 59 && paren === 0 && !stack.at(-1)?.inline) {
      const hit = classify(i, ';');
      if (hit) {
        hit.s.end = line; out.push(hit.s);
        if (hit.s.kind === 'namespace' && lang === 'cs') stack.push({ sym: hit.s, owner: hit.s, open: true, paren: 0 }); // file-scoped namespace
      }
      reset(i + 1);
    }
  }
  // The last statement of a file needs nothing behind it.
  if (headLine && paren === 0 && scope().open && !stack.at(-1)?.inline) finish(n);
  for (const s of stack) if (s.sym) s.sym.end = Math.max(s.sym.end, line);
  return out;
}
