// The way in from a shell, and from the app where a fresh process has to answer.
import fs from 'node:fs';
import { within } from '../core/call.mjs';
import { run } from './commands.mjs';

export async function main(argv, input) {
  if (argv[0] === 'serve') { await (await import('./serve.mjs')).serve(); return 0; }
  if (argv[0] === 'hook') {
    const { handle } = await import('./events.mjs'), { logError } = await import('./memo.mjs');
    try {
      const out = await handle(JSON.parse((input ?? fs.readFileSync(0, 'utf8')).replace(/^\uFEFF/, '') || '{}'));
      if (typeof out === 'string') process.stdout.write(out); else if (out) process.stdout.write(JSON.stringify(out));
      return 0;
    } catch (e) { logError(e, 'hook'); throw e; }
  }
  // The app names the conversation in every shell it opens.
  let who = {}; try { who = JSON.parse(process.env.HARNESS_CALLER || '{}'); } catch { /* nobody known */ }
  who.session ||= process.env.CLAUDE_CODE_SESSION_ID || '';
  const r = await within(who, () => run(argv));
  if (r.text) (r.ok ? process.stdout : process.stderr).write(`${r.text}\n`);
  return r.ok ? 0 : 1;
}
