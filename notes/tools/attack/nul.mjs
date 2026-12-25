// The last lines of a log that a power cut turned into zeros: does the next line survive, and does the lost one come back?
import fs from 'node:fs'; import { make, clean, hook, rows, say, MSG, asked } from './kit.mjs';
for (const how of ['zeros', 'half zeros', 'cut']) {
  const p = make(); p.h(['repair']); const says = (t) => p.lines(p.transcript, [{ ...asked(t), uuid: `u-${t}` }]);
  for (const t of ['one', 'two', 'three']) { says(t); await hook(p, 'UserPromptSubmit', { prompt: t }); await hook(p, 'Stop', { last_assistant_message: 'Done.' }); }
  const f = p.at(MSG), b = fs.readFileSync(f), at = b.subarray(0, -1).lastIndexOf(10) + 1, from = how === 'zeros' ? at : at + 40;
  fs.writeFileSync(f, how === 'cut' ? b.subarray(0, from) : Buffer.concat([b.subarray(0, from), Buffer.alloc(b.length - from)]));
  says('four'); await hook(p, 'UserPromptSubmit', { prompt: 'four' }); await hook(p, 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: '/x' } }); await hook(p, 'Stop', { last_assistant_message: 'Done.' });
  const seen = `${p.h(['human', '--all'])}`, { readLines } = await import(`${p.at('.harness/core/store.mjs')}`); const got = readLines(f).map((m) => m.text);
  say(`${how}: the next message survives`, got.includes('four'), got.join(',')); say(`${how}: the lost one comes back from the chat's record`, got.includes('three'), got.join(',')); console.log(p.errors().slice(0, 200));
}
await clean();
