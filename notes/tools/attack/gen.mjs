// Makes the record of one long conversation up: gen.mjs <file> <GB>. Prints how many messages, steps and calls are in it.
// Rows as the app writes them: messages, answers with their use, calls, results of every size, pictures, what a mind says on the
// side, and rows of kinds nobody asks about.
import fs from 'node:fs'; import path from 'node:path';
const [file, gb] = [process.argv[2], Number(process.argv[3])], want = gb * 1e9; fs.mkdirSync(path.dirname(file), { recursive: true });
const words = 'the door window handle hinge green blue open close paint wood glass frame check again slowly before after under over left right first last every other one two three'.split(' ');
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = () => words[Math.floor(rnd() * words.length)];
const text = (n) => { let s = ''; while (s.length < n) s += `${pick()} `; return s.slice(0, n); }, lump = text(2 ** 20), cut = (n) => { const a = Math.floor(rnd() * (lump.length - Math.min(n, lump.length))); let s = lump.slice(a, a + n); while (s.length < n) s += lump.slice(0, n - s.length); return s; };
const picture = 'iVBORw0KGgoAAAANSUhEUgAA'.repeat(200000);
const fd = fs.openSync(file, 'w'); let size = 0, n = 0, messages = 0, steps = 0, calls = 0, part = [], held = 0, t = Date.parse('2026-06-01T08:00:00Z'), parent = null;
const base = () => { n += 1; t += 1500; const uuid = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, b = { parentUuid: parent, isSidechain: false, userType: 'external', cwd: '/project', sessionId: 's1', version: '2.3.0', gitBranch: 'main', uuid, timestamp: new Date(t).toISOString() }; parent = uuid; return b; };
const add = (o) => { const l = `${JSON.stringify(o)}\n`; part.push(l); held += l.length; if (held > 2 ** 24) flush(); };
function flush() { const b = Buffer.from(part.join('')); fs.writeSync(fd, b); size += b.length; part = []; held = 0; }
while (size + held < want) {
  messages += 1; add({ ...base(), type: 'user', message: { role: 'user', content: `Message number ${messages}: ${cut(60 + Math.floor(rnd() * 400))}` } });
  for (let k = 0; k < 25; k += 1) {
    steps += 1; calls += 1; const id = `msg_${steps}`, use = `toolu_${calls}`, u = { input_tokens: 4, cache_creation_input_tokens: 900, cache_read_input_tokens: 90000, output_tokens: 400 }, r = rnd(), name = r < 0.5 ? 'Bash' : r < 0.8 ? 'Read' : 'Edit';
    add({ ...base(), type: 'assistant', message: { id, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: cut(300) }], usage: u } });
    add({ ...base(), type: 'assistant', message: { id, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: use, name, input: name === 'Bash' ? { command: `node build.mjs ${calls}`, description: 'build' } : name === 'Read' ? { file_path: `/project/src/file${calls % 900}.mjs` } : { file_path: `/project/src/file${calls % 900}.mjs`, old_string: cut(500), new_string: cut(700) } }], usage: u } });
    const q = rnd(), long = q < 0.002 ? 0 : q < 0.05 ? 200000 : q < 0.4 ? 30000 : 3000, content = q < 0.002 ? [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: picture } }] : cut(long);
    add({ ...base(), type: 'user', message: { role: 'user', content: [{ tool_use_id: use, type: 'tool_result', content, is_error: rnd() < 0.05 }] }, toolUseResult: typeof content === 'string' ? { stdout: content, stderr: '' } : { type: 'image' } });
    if (k % 5 === 0) add({ type: 'file-history-snapshot', messageId: use, snapshot: { trackedFileBackups: {} }, isSnapshotUpdate: false });
  }
}
flush(); fs.closeSync(fd); console.log(JSON.stringify({ bytes: size, messages, steps, calls, rows: n }));
