// The way in from a shell, and from the app where a fresh process has to answer.
import fs from 'node:fs';
import { within } from '../core/call.mjs';
import { seated } from '../core/seats.mjs';
import { run } from './commands.mjs';
import { asker, leave } from './passes.mjs';

export async function main(argv, input) {
  if (argv[0] === 'serve') { await (await import('./serve.mjs')).serve(); return 0; }
  if (argv[0] === 'hook') {
    const { handle } = await import('./events.mjs'), { logError } = await import('./memo.mjs');
    try {
      const event = seated(JSON.parse((input ?? fs.readFileSync(0, 'utf8')).replace(/^\uFEFF/, '') || '{}')), out = await handle(event);
      if (out?.hookSpecificOutput?.permissionDecision !== 'deny') try { leave(event); } catch (e) { logError(e, 'passes'); }
      if (typeof out === 'string') process.stdout.write(out); else if (out) process.stdout.write(JSON.stringify(out));
      // Where no process stays, nobody else writes down what the human's panel shows.
      try { const { refresh, stale } = await import('../lead/panel.mjs'); if (stale(5000)) refresh(true); } catch (e) { logError(e, 'panel'); }
      return 0;
    } catch (e) { logError(e, 'hook'); throw e; }
  }
  // Beside the conversation: whoever is answered by DeepSeek, and whoever waits for their letters.
  if (argv[0] === 'seat' || argv[0] === 'letters') return (await import('./seat.mjs'))[argv[0]](JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '') || '{}'));
  // A long command that the running process passed on brings along who asked. Everybody else is known by their pass.
  let who = null; try { who = JSON.parse(process.env.HARNESS_CALLER || 'null'); } catch { /* nobody known */ }
  who ||= asker(argv);
  // The app names the conversation in every shell it opens.
  who.session ||= process.env.CLAUDE_CODE_SESSION_ID || '';
  const r = await within(who, () => run(argv));
  if (r.text) (r.ok ? process.stdout : process.stderr).write(`${r.text}\n`);
  return r.ok ? 0 : 1;
}
