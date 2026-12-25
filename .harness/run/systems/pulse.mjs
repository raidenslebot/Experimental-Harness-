// The standstill notice: a number the project names is read by itself, and when it has not moved while minds are at work,
// tier 1 is told at its next step. Only adds a note: it never denies, and the reading runs in a process of its own.
import { pulseNote } from '../../lead/pulse.mjs';

export function before(e) {
  if (e.own) return null;
  const note = pulseNote(Date.now(), { main: !!e.main });
  return note ? { note } : null;
}
