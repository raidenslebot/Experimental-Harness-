import { make, clean, hook, MSG } from './kit.mjs'; import fs from 'node:fs';
const p = make({}, { git: true }); p.h(['repair']); p.put('a.txt', 'one\n');
await hook(p, 'SessionStart', { source: 'startup' }); await hook(p, 'UserPromptSubmit', { prompt: 'Make the button blue.' }); await hook(p, 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: p.at('a.txt') } }); await hook(p, 'Stop', { last_assistant_message: 'Done.' });
console.log(p.h(['repair'])+'', p.h(['index'])+'');
console.log(fs.readdirSync(p.at('.harness'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${e.parentPath}/${e.name}`.replace(p.dir, '')).filter((f) => /state|ledger|lessons|json/.test(f)).map(f=>f+' '+fs.statSync(p.dir+f).size).join('\n')); console.log(p.errors()); await clean();
