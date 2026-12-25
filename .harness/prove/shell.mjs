// Takes a command line apart the way a shell reads it, so that a word inside a message, a text or a comment is never taken
// for a command. It understands what bash and PowerShell have in common, and goes into commands within commands.

const SPACE = /\s/, DEEP = 20;
// The simple commands of a line, in order: [{ words, texts }]. words has the quotes taken off. texts are handed over to the
// command (heredocs and here-strings) and are no commands themselves.
export function pieces(line) {
  const s = String(line).replaceAll('\r\n', '\n'), out = [];
  let i = 0, deep = 0;
  // Reads up to the closing character of a command within a command, or to the end.
  function commands(close) {
    let now = { words: [], texts: [] }, word = null; const waiting = [];
    const add = (t) => { word = (word ?? '') + t; };
    const end = () => { if (word !== null) now.words.push(word); word = null; };
    const next = () => { end(); if (now.words.length || now.texts.length) out.push(now); now = { words: [], texts: [] }; };
    for (; i < s.length; i += 1) {
      const c = s[i], d = s[i + 1];
      if (c === close) { next(); return; }
      if (c === '\n') {
        // The texts announced on this line follow it.
        if (waiting.length) { for (const { to, name } of waiting.splice(0)) { const m = new RegExp(`\\n[ \\t]*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ \\t]*(?=\\n|\\)|$)`, 'g'); m.lastIndex = i; const hit = m.exec(s); to.texts.push(s.slice(i + 1, hit ? hit.index : s.length)); i = hit ? hit.index + hit[0].length : s.length; } i -= 1; }
        next(); continue;
      }
      if (SPACE.test(c)) { end(); continue; }
      if (c === '@' && (d === '"' || d === "'") && s[i + 2] === '\n' && word === null) { const stop = s.indexOf(`\n${d}@`, i + 2), to = stop < 0 ? s.length : stop; now.texts.push(s.slice(i + 3, to)); add(''); i = to + 2; continue; }
      if (c === '"' || c === "'") { add(''); quoted(c, add); continue; }
      if (c === '$' && d === '(' && deep < DEEP) { inner(add); continue; }
      if (c === '`') { const stop = s.indexOf('`', i + 1), line_ = s.indexOf('\n', i); if (stop > 0 && (line_ < 0 || stop < line_)) { add('$()'); out.push(...pieces(s.slice(i + 1, stop))); i = stop; } else if (d === '\n') i += 1; continue; }
      if (c === '\\') { if (d === '\n') { end(); i += 1; } else if (d && ';&|()<>"\'$`'.includes(d)) { add(d); i += 1; } else add(c); continue; }
      if (c === '#' && word === null) { const stop = s.indexOf('\n', i); i = (stop < 0 ? s.length : stop) - 1; continue; }
      if (c === '<' && d === '<') {
        const m = /^<<(<?)-?[ \t]*(["']?)([\w.-]+)\2/.exec(s.slice(i, i + 200));
        if (m) { end(); if (m[1]) now.texts.push(m[3]); else waiting.push({ to: now, name: m[3] }); i += m[0].length - 1; continue; }
      }
      if (c === '>' || c === '<') { end(); let k = i + 1; while ('>&'.includes(s[k] || ' ')) k += 1; now.words.push(s.slice(i, k)); i = k - 1; continue; }
      if (c === '&' && d === '>') { end(); continue; }
      if (c === '{' && d === '}') { add('{}'); i += 1; continue; }
      if (';&|()'.includes(c) || (word === null && (c === '}' || (c === '{' && SPACE.test(d || ' '))))) { next(); continue; }
      add(c);
    }
    next();
  }
  function inner(add) { add('$()'); i += 2; deep += 1; commands(')'); deep -= 1; }
  function quoted(q, add) {
    for (i += 1; i < s.length; i += 1) {
      const c = s[i];
      // "C:\" is a whole string in PowerShell. In bash the quote would go on, but then there is another one to end it.
      if (c === '\\' && q === '"' && i + 1 < s.length && !(s[i + 1] === q && !s.includes(q, i + 2))) { if ('"\\$`'.includes(s[i + 1])) add(s[i + 1]); else add(c + s[i + 1]); i += 1; continue; }
      if (c === q) return;
      if (q === '"' && c === '$' && s[i + 1] === '(' && deep < DEEP) { inner(add); continue; }
      add(c);
    }
  }
  commands();
  return out;
}

const BEFORE = /^(?:sudo|time|nohup|exec|command|builtin|env|if|elif|while|until|do|then|else|!|[A-Za-z_]\w*=.*)$/s, SHELLS = /^(?:ba|z|da|k)?sh$|^(?:pwsh|powershell|cmd)$/, RUN = /^(?:-\w*c|-Command|-EncodedCommand|\/{1,2}c|\/{1,2}k)$/i;
// What stands behind a command that starts another one: iex "...", wsl rm ..., Start-Process cmd -ArgumentList '...',
// forfiles /c "...", and PowerShell's encoded form.
function started(name, args) {
  if (/^(?:iex|invoke-expression)$/.test(name)) return args.filter((a) => !/^-command$/i.test(a)).join(' ');
  if (name === 'wsl') { let k = 0; while (args[k]?.startsWith('-')) { if (/^(?:--|-e|--exec)$/.test(args[k])) { k += 1; break; } k += /^(?:-d|--distribution|-u|--user|--cd)$/.test(args[k]) ? 2 : 1; } return args.slice(k).join(' '); }
  if (/^(?:start-process|saps|start)$/.test(name)) return args.filter((a) => a && !/^-(?:filepath|argumentlist|args|wait|nonewwindow|passthru|windowstyle|verb|workingdirectory)$/i.test(a)).join(' ').replaceAll(',', ' ');
  if (name === 'forfiles') return args[args.findIndex((a) => /^\/{1,2}c$/i.test(a)) + 1] || '';
  if (/^(?:pwsh|powershell)$/.test(name)) { const at = args.findIndex((a) => /^-e(?:c|nc\w*)?$/i.test(a)); if (at >= 0) return Buffer.from(args[at + 1] || '', 'base64').toString('utf16le'); }
  return '';
}
// Every command that would run, as { name, args, texts }: also those handed to another shell as a text.
export function calls(line, deep = 0) {
  const out = [];
  for (const { words, texts } of pieces(line)) {
    const w = words.slice(); while (w.length && BEFORE.test(w[0])) w.shift();
    if (!w.length) continue;
    const name = w[0].replace(/^\{|^.*[\\/]/g, '').replace(/\.(?:exe|cmd|bat)$/i, '').toLowerCase(), args = w.slice(1), at = SHELLS.test(name) ? args.findIndex((a) => RUN.test(a)) : name === 'eval' ? -2 : -1;
    out.push({ name, args, texts });
    if (deep > 4) continue;
    const behind = started(name, args);
    if (behind) out.push(...calls(behind, deep + 1));
    else if (at !== -1) out.push(...calls(at === -2 ? args.join(' ') : args.slice(at + 1).join(' '), deep + 1));
    else if (SHELLS.test(name)) for (const t of texts) out.push(...calls(t, deep + 1));
  }
  return out;
}
