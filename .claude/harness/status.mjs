// The status line: score, usage limit and pace. Claude Code hands it the usage limits with every answer, so it also
// stores them for the pacing.
import fs from 'node:fs';
import { focus } from './lib/focus.mjs';
import { charter, pending, score } from './lib/tier0.mjs';
import { plan, saveReading, showTime } from './lib/usage.mjs';

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  if (input.rate_limits) saveReading(input.rate_limits, 'the status line');
  const p = plan(), w = input.context_window?.used_percentage, waiting = pending().length;
  const limit = !p.known || p.fresh ? '' : p.alone ? `5h ${p.l.used}%, tier 1 alone until ${showTime(p.l.resets)}` : `5h ${p.l.used}%${p.needed === null ? '' : `, goal ${p.target}% at ${showTime(p.l.resets - p.lead * 6e4)}`}`;
  console.log([`score ${score()}/${charter().scale.highest}`, waiting ? `${waiting} to review` : '', limit, w === undefined || w === null ? '' : `context ${Math.round(w)}%`, `on: ${focus()}`].filter(Boolean).join(' | '));
} catch (e) { console.log(`harness: ${e.message}`); }
