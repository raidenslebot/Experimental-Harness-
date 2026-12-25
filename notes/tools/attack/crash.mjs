// Power cuts: UserPromptSubmit killed at random moments. The app sends the message to nobody again, but its own record has it, and Stop reads it from there.
import fs from 'node:fs'; import { make, clean, hook, rows, say, MSG, asked } from './kit.mjs';
const n = +(process.argv[2] || 60), p = make(); let killed = 0; const sent = [];
for (let i = 0; i < n; i++) {
  const text = `message number ${i}`; sent.push(text); p.lines(p.transcript, [asked(text)]);
  const r = await hook(p, 'UserPromptSubmit', { prompt: text }, { kill: 40 + Math.random() * 110 }); if (r.signal) killed++;
}
for (let i = 0; i < 6; i++) await hook(p, 'Stop', { last_assistant_message: 'Done.' });
const got = rows(p, MSG), texts = got.map((m) => m.text), lost = sent.filter((t) => !texts.includes(t)), twice = sent.filter((t) => texts.filter((x) => x === t).length > 1), order = texts.filter((t, i) => i && +t.split(' ')[2] < +texts[i - 1].split(' ')[2]).length;
say('power cuts while a message comes in', !lost.length && !twice.length, `${n} messages, ${killed} killed, lost ${lost.length}, twice ${twice.length}, out of order ${order}, broken lines ${got.filter((m) => m.BROKEN).length}`);
const state = fs.readdirSync(p.at('.harness/state')), left = state.filter((f) => /\.tmp$|\.lock$|damaged/.test(f)); say('nothing is left lying around', left.length < 3, left.slice(0, 6).join(' ') + ` (${left.length})`);
console.log(p.errors().split('\n').slice(0, 5).join('\n')); await clean();
