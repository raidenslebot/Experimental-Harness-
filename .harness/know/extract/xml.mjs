// A small, forgiving XML reader that keeps line numbers. It returns plain nodes:
// { name, attrs, line, end, children, text }. Comments, processing instructions and doctypes are skipped.
// A tag that is never closed, or closed twice, is reported in "problems" instead of stopping the read.

const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const decode = (s) => (s.includes('&') ? s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m)) : s);

export function parseXml(text) {
  const root = { name: '', attrs: {}, line: 1, end: 1, children: [], text: '' };
  const problems = [];
  const stack = [root], open = new Map(); // how many of each name are open, so that a stray end tag needs no search
  const pop = () => { const x = stack.pop(); open.set(x.name, open.get(x.name) - 1); return x; };
  const n = text.length;
  let line = 1, pos = 0, ahead = text.indexOf('\n');
  // The next line break is remembered: a file packed into one line would otherwise be searched to its end for every tag.
  const lineAt = (i) => { while (ahead >= 0 && ahead < i) { line += 1; ahead = text.indexOf('\n', ahead + 1); } return line; };
  while (pos < n) {
    const lt = text.indexOf('<', pos);
    const top = stack[stack.length - 1];
    const chunk = text.slice(pos, lt < 0 ? n : lt);
    if (chunk.trim()) top.text += decode(chunk);
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) { const e = text.indexOf('-->', lt + 4); if (e < 0) { problems.push({ line: lineAt(lt), message: 'comment is never closed' }); break; } pos = e + 3; continue; }
    if (text.startsWith('<![CDATA[', lt)) { const e = text.indexOf(']]>', lt); top.text += text.slice(lt + 9, e < 0 ? n : e); pos = e < 0 ? n : e + 3; continue; }
    if (text[lt + 1] === '?' || text[lt + 1] === '!') { const e = text.indexOf('>', lt); pos = e < 0 ? n : e + 1; continue; }
    // Find the end of the tag, ignoring ">" inside quoted attribute values.
    let e = lt + 1, q = 0;
    for (; e < n; e += 1) { const c = text.charCodeAt(e); if (q) { if (c === q) q = 0; } else if (c === 34 || c === 39) q = c; else if (c === 62) break; }
    const tag = text.slice(lt + 1, e);
    pos = e + 1;
    if (tag[0] === '/') {
      const name = tag.slice(1).trim();
      let k = stack.length - 1;
      if (open.get(name)) while (stack[k].name !== name) k -= 1; else k = 0;
      if (k === 0) { problems.push({ line: lineAt(lt), message: `</${name}> closes nothing` }); continue; }
      const at = lineAt(e);
      while (stack.length - 1 > k) { const lost = pop(); lost.end = at; problems.push({ line: lost.line, message: `<${lost.name}> is never closed` }); }
      pop().end = at;
      continue;
    }
    const m = /^([^\s/>]+)/.exec(tag);
    if (!m) continue;
    const node = { name: m[1], attrs: {}, line: lineAt(lt), end: 0, children: [], text: '' };
    if (tag.includes('=')) for (const a of tag.slice(m[1].length).matchAll(/([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decode(a[2] ?? a[3]);
    top.children.push(node);
    if (tag.endsWith('/')) node.end = lineAt(e); else { stack.push(node); open.set(node.name, (open.get(node.name) || 0) + 1); }
  }
  const last = lineAt(n);
  while (stack.length > 1) { const lost = stack.pop(); lost.end = last; problems.push({ line: lost.line, message: `<${lost.name}> is never closed` }); }
  root.end = last;
  return { root, problems };
}

export const child = (node, name) => node?.children.find((c) => c.name === name);
export const childText = (node, name) => child(node, name)?.text.trim() || '';

const NAMED = ['id', 'Id', 'ID', 'name', 'Name', 'key', 'Key', 'x:Name', 'x:Key', 'Include'];
// An element is named by an attribute, or by a child such as <name>, <itemId> or <resourceKey> that holds one word.
const naming = (c) => !c.children.length && /(?:^|[a-z_-])(?:name|Name|NAME|id|Id|ID|key|Key|KEY)$/.test(c.name) && /^\S+$/.test(c.text.trim());
export function extractXml(text) {
  const out = [];
  // Not by calling itself: a file nested tens of thousands deep, broken or meant as an attack, would end the whole index.
  const open = [{ list: parseXml(text).root.children, i: 0, parent: '' }];
  while (open.length) {
    const at = open.at(-1), c = at.list[at.i];
    if (!c) { open.pop(); continue; }
    at.i += 1;
    const inner = c.children.find(naming), name = inner?.text.trim() || NAMED.map((k) => c.attrs[k]).find(Boolean);
    if (name && /^\S+$/.test(name)) out.push({ kind: c.name, name, parent: at.parent, line: c.line, end: c.end, sig: '' });
    if (c.children.length) open.push({ list: c.children, i: 0, parent: name || at.parent });
  }
  return out;
}
