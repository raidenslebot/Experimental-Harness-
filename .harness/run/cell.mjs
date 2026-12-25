// Runs one program closed off from everything: this process may read nothing but this file and start nothing. Whatever the
// program wants done, it asks for, and the other side does it by the same rules as any single step.
import { AsyncLocalStorage } from 'node:async_hooks';
import vm from 'node:vm';

const open = new Map(), watching = new AsyncLocalStorage(), printed = [];
let count = 0;
const call = (what, ...args) => new Promise((ok, bad) => { count += 1; open.set(count, { ok, bad, by: watching.getStore() }); process.send({ id: count, what, args }); });
const text = (v) => (typeof v === 'string' ? v : JSON.stringify(v, null, 1));
const wide = (r) => (r instanceof RegExp || Object.prototype.toString.call(r) === '[object RegExp]' ? { source: r.source, flags: r.flags } : { text: String(r) });

function tools(keep) {
  const t = {
    keep,
    print: (...v) => { printed.push(v.map(text).join(' ')); },
    read: (file, from, to) => call('read', String(file), from, to),
    files: (glob) => call('files', String(glob)),
    grep: (what, glob = '**/*', around = 0) => call('grep', wide(what), String(glob), around),
    sh: (command, options = {}) => call('sh', String(command), { ...options }),
    edit: (file, old, text_, options = {}) => call('edit', String(file), String(old), String(text_), { ...options }),
    write: (file, text_) => call('write', String(file), String(text_)),
    h: (line, text_ = '') => call('h', String(line), String(text_)),
    ask: (question, about, options = {}) => call('ask', String(question), typeof about === 'string' ? about : text(about), { ...options }),
    askAll: (question, glob, options = {}) => call('askAll', String(question), [].concat(glob).map(String), { ...options }),
    depends: (...globs) => call('depends', globs.map(String)),
    // What fn finds out is kept with everything it looked at, and found out again only when some of that has changed.
    known: async (name, fn, ...args) => {
      const key = [String(name), String(fn), text(args) ?? ''], have = await call('recall', key);
      if (have.hit) { for (const d of have.looked) watching.getStore()?.push(d); return have.value; }
      const looked = [], value = await watching.run(looked, () => fn(...args));
      watching.getStore()?.push(...looked);
      await call('store', key, looked, value === undefined ? null : value);
      return value;
    },
  };
  return t;
}
process.on('message', async (m) => {
  if (m.id) { const o = open.get(m.id); open.delete(m.id); if (m.looked) o.by?.push(...m.looked); if (m.error !== undefined) o.bad(new Error(m.error)); else o.ok(m.value); return; }
  const keep = m.keep || {}, end = {};
  try {
    const box = vm.createContext({ ...tools(keep), setTimeout, clearTimeout, structuredClone, URL, TextDecoder, TextEncoder });
    const value = await new vm.Script(`(async () => {${m.code}\n})()`, { filename: 'program' }).runInContext(box);
    end.value = value === undefined ? '' : text(value);
  } catch (e) {
    const at = /program:(\d+)/.exec(String(e?.stack || ''))?.[1];
    end.error = `${e?.name === 'SyntaxError' ? 'The program does not parse' : 'The program stopped'}${at ? ` at line ${at}` : ''}: ${e?.message || e}`;
  }
  let kept = null; try { kept = JSON.stringify(keep); } catch (e) { end.error = [end.error, `keep can only hold plain data: ${e.message}`].filter(Boolean).join('\n'); }
  process.send({ end: { ...end, printed, keep: kept } }, () => process.exit());
});
process.send({ ready: true });
