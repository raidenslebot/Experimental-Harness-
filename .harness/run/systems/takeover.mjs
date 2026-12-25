// A conversation that began without the harness is taken over with its first message, and what it knows is drawn out.
import { due, meet } from '../../human/takeover.mjs';
import { times } from '../memo.mjs';
export function said(e) { e.notes.push(meet({ ...e.caller, saying: e.prompt }, false)); return null; }
export function stop(e) { return due(e.session_id) && times(e.session_id, 'harvest') <= 3 ? { kind: 'harvest', block: 'What this conversation learned before the harness came is still only in your memory. Hand it over now, all of it: h harvest, with one line each for fact, trap, rule, decision, open and next as the text.' } : null; }
