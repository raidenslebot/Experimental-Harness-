// A chat that is split off from another one: the app copies the record under a new name, with the same or with new ids.
import { make, clean, hook, rows, say, MSG, asked, step } from './kit.mjs'; import fs from 'node:fs'; import path from 'node:path';
for (const [name, change] of Object.entries({ 'same ids': (x) => x, 'new ids, same times': (x) => ({ ...x, uuid: `f-${x.uuid}`, forkedFrom: { sessionId: 's1', messageUuid: x.uuid } }) })) {
  const p = make({ 'a.txt': 'a\n' }); p.h(['repair']); const old = [];
  await hook(p, 'SessionStart', { source: 'startup' }); for (const [i, t] of ['one', 'two', 'three'].entries()) { const u = { ...asked(t), uuid: `u-${t}`, sessionId: 's1' }, a = { ...step(`m${i}`, { output_tokens: 5 }, [{ type: 'text', text: 'ok' }]), uuid: `a-${t}`, sessionId: 's1' }; old.push(u, a); p.lines(p.transcript, [u, a]); await hook(p, 'UserPromptSubmit', { prompt: t }); await hook(p, 'Stop', { last_assistant_message: 'Done.' }); }
  const f = path.join(path.dirname(p.transcript), 's2.jsonl'); p.lines(f, old.map((x) => ({ ...change(x), sessionId: 's2' })));
  const s = await hook(p, 'SessionStart', { source: 'resume' }, { session: 's2' }); p.lines(f, [{ ...asked('four'), uuid: 'u-four', sessionId: 's2' }]); const m = await hook(p, 'UserPromptSubmit', { prompt: 'four' }, { session: 's2' }); await hook(p, 'Stop', { last_assistant_message: 'Done.' }, { session: 's2' });
  const got = rows(p, MSG).map((x) => x.text).join(); console.log(`== ${name}`); say('every message once', got === 'one,two,three,four', got);
  say('the split-off chat is not taken for one from before the harness', !/older than the harness/.test(s.out + m.out), /This conversation is[^.]*/.exec(s.out + m.out)?.[0]); say('no second copy of the record', !fs.existsSync(p.at('.harness/state/conversations/s2.jsonl')));
  console.log(p.errors().slice(0, 300));
}
await clean();
