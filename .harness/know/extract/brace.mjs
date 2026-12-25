// Finds declarations and the lines they span in languages that group code with braces.
// It reads structure only (strings and comments are skipped properly), which is enough to locate and cut out
// the right lines. It is not a compiler and does not resolve types.

const ID = '[A-Za-z_$][\\w$]*';
const GEN = '(?:\\s*<[^;{}()]*>)?';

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
  ],
  kt: [
    ['$1', new RegExp(`(?:^|\\s)(?<kind>class|object|interface)\\s+(?<name>${ID})`), true],
    ['function', new RegExp(`(?:^|\\s)fun\\s+(?:<[^>]*>\\s*)?(?:[\\w.<>?]+\\.)?(?<name>${ID})\\s*\\(`)],
  ],
  swift: [
    ['$1', new RegExp(`(?:^|\\s)(?<kind>class|struct|enum|protocol|extension|actor)\\s+(?<name>[\\w.]+)`), true],
    ['function', new RegExp(`(?:^|\\s)func\\s+(?<name>${ID}|[^\\s\\w(]+)\\s*(?:<|\\()`)],
    ['function', /(?:^|\s)(?<name>init|deinit)\b/],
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
  '.go': 'go', '.rs': 'rust', '.kt': 'kt', '.kts': 'kt', '.scala': 'kt', '.swift': 'swift', '.dart': 'java', '.php': 'php',
  '.c': 'c', '.h': 'c', '.cc': 'c', '.cpp': 'c', '.cxx': 'c', '.hpp': 'c', '.hh': 'c', '.m': 'c', '.mm': 'c', '.hlsl': 'c', '.glsl': 'c', '.shader': 'c', '.cginc': 'c', '.compute': 'c',
};

const NOT_A_NAME = new Set(['if', 'for', 'foreach', 'while', 'switch', 'catch', 'using', 'lock', 'fixed', 'return', 'else', 'do', 'try', 'new', 'throw', 'case', 'default', 'checked', 'unchecked', 'await', 'yield', 'typeof', 'nameof', 'sizeof', 'get', 'set', 'init', 'add', 'remove', 'when', 'where', 'in', 'is', 'as', 'constructor_']);

// Removes leading [Attribute(...)] or @Annotation(...) groups and returns them separately.
function splitAttributes(head) {
  const attrs = [];
  let h = head.trim();
  for (;;) {
    if (h[0] === '[') {
      let depth = 0, i = 0, q = '';
      for (; i < h.length; i += 1) {
        const c = h[i];
        if (q) { if (c === '\\') i += 1; else if (c === q) q = ''; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '[' || c === '(') depth += 1;
        else if (c === ']' || c === ')') { depth -= 1; if (!depth) break; }
      }
      if (i >= h.length) return { attrs, sig: h };
      attrs.push(h.slice(1, i));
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
const noGenerics = (s) => { let t = s, u; do { u = t; t = t.replace(/<[^<>]*>/g, ''); } while (t !== u); return t; };

export function extractBraces(text, ext) {
  const lang = BRACE_LANGS[ext];
  const rules = RULES[lang];
  const hashLine = lang === 'cs' || lang === 'c';
  const out = [];
  const stack = []; // { sym, open } where open means that members are listed
  let line = 1;
  let headStart = 0;
  let headLine = 1;
  let cuts = []; // comment ranges inside the current header
  let paren = 0;
  const n = text.length;

  const scope = () => (stack.length ? stack[stack.length - 1] : { open: true, sym: null });
  const reset = (i) => { headStart = i; headLine = 0; cuts = []; };
  const header = (end) => {
    let s = '', p = headStart;
    for (const [a, b] of cuts) { s += text.slice(p, a) + ' '; p = b; }
    return (s + text.slice(p, end)).replace(/\s+/g, ' ').trim();
  };

  function classify(end, terminator) {
    const { open, sym } = scope();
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
      if (terminator === ';' && kindRule === 'property' && !arrow) continue;
      if (terminator === ';' && kindRule === 'function' && lang === 'c') continue;
      const probe = kindRule === 'field' ? noGenerics(left) : ['method', 'property', 'event'].includes(kindRule) ? left : sig;
      if (kindRule === 'field' && arrow) continue;
      const m = re.exec(probe);
      if (!m) continue;
      const name = m.groups.name.replace(/\s+/g, ' ').trim();
      if (NOT_A_NAME.has(name)) return null;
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
      // JavaScript may leave out semicolons, so a new line can end a statement.
      if (lang === 'js' && headLine && paren === 0 && scope().open && !stack.at(-1)?.inline) {
        const next = /^\s*([\w$#@}*]+)/.exec(text.slice(i + 1, i + 160))?.[1];
        const inType = scope().sym && scope().sym.kind !== 'namespace';
        if (next && (inType ? !/[=,+\-*/&|?:(<.]$/.test(header(i)) : /^(?:export|import|const|let|var|function|class|interface|type|enum|async|abstract|declare|namespace|@\w+)$/.test(next) && !/(?:export|default|async|abstract|declare)$/.test(header(i)))) {
          const hit = classify(i, ';');
          if (hit) { hit.s.end = line; out.push(hit.s); }
          reset(i + 1);
        }
      }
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
    if (c === 35 && hashLine && /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', i) + 1, i))) { let e = text.indexOf('\n', i); if (e < 0) e = n; cuts.push([i, e]); i = e - 1; continue; }
    if (!headLine) headLine = line;
    // Strings and characters
    if (c === 34 || c === 39 || c === 96) {
      if (c === 39 && lang === 'rust' && !/^'(?:\\.[^']*|[^\\'])'/.test(text.slice(i, i + 12))) continue; // a lifetime
      if (c === 96 && lang !== 'js' && lang !== 'go') continue;
      let k = i + 1;
      if (c === 34 && text.startsWith('"""', i)) { // raw or multi-line string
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
          if (ch === 10 && c !== 96 && !verbatim) { k -= 1; break; } // unterminated
        }
      }
      for (let z = text.indexOf('\n', i); z >= 0 && z <= k && z < n; z = text.indexOf('\n', z + 1)) line += 1;
      i = k; continue;
    }
    if (c === 40) { paren += 1; continue; }
    if (c === 41) { paren = Math.max(0, paren - 1); continue; }
    if (c === 123) {
      // Inside parentheses or after "=", the braces are part of the statement (a default value, an initializer),
      // so the header carries on after them.
      const hit = paren === 0 ? classify(i, '{') : null;
      const inline = !hit && (paren > 0 || stack.at(-1)?.inline || (scope().open && assignAt(header(i)) >= 0));
      if (hit) out.push(hit.s);
      stack.push({ sym: hit?.s ?? null, open: !!hit?.opens, inline, paren });
      paren = 0;
      if (!inline) reset(i + 1);
      continue;
    }
    if (c === 125) {
      const top = stack.pop();
      if (top) { if (top.sym) top.sym.end = line; paren = top.paren; }
      if (!top?.inline) reset(i + 1);
      continue;
    }
    if (c === 59 && paren === 0 && !stack.at(-1)?.inline) {
      const hit = classify(i, ';');
      if (hit) {
        hit.s.end = line; out.push(hit.s);
        if (hit.s.kind === 'namespace' && lang === 'cs') stack.push({ sym: hit.s, open: true, paren: 0 }); // file-scoped namespace
      }
      reset(i + 1);
    }
  }
  for (const s of stack) if (s.sym) s.sym.end = Math.max(s.sym.end, line);
  return out;
}
