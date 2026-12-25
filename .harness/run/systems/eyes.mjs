// The eyes gate in the events: what may be published or shown, what the human's word opens, and the judge's report.
import fs from 'node:fs';
import path from 'node:path';
import { events, textOf } from '../../core/transcript.mjs';
import { readJson, write, STATE, rel, ROOT } from '../../core/util.mjs';
import * as record from '../../human/record.mjs';
import * as eyes from '../../human/eyes.mjs';
import { times } from '../memo.mjs';

const OPEN = path.join(STATE, 'eyes', 'open.json'), SAID = /show (it|me)|let me see|send (it|me)|publish it/i;
const NOT = /\b(don'?t|doesn'?t|didn'?t|won'?t|never|not|no|stop|without|before)\b/i;
const EDITS = /^(?:Edit|Write|NotebookEdit)$/, ARTIFACT = /artifact$/i, PLAIN = /^\s*(?:cat|head|tail|ls|dir|type|grep|rg|wc|less|more)\b/;
const isOpen = (session) => { const o = readJson(OPEN, null); return !!o && !!o.on && o.session === session; };
const pictures = (v, out = []) => { if (typeof v === 'string') { if (eyes.isPicture(v)) out.push(v); } else if (v && typeof v === 'object') for (const x of Object.values(v)) pictures(x, out); return out; };
const files = (v, out = []) => { if (typeof v === 'string') { if (fs.existsSync(path.resolve(ROOT, v)) && fs.statSync(path.resolve(ROOT, v)).isFile()) out.push(path.resolve(ROOT, v)); } else if (v && typeof v === 'object') for (const x of Object.values(v)) files(x, out); return out; };
const shut = (f) => `${f} is not shown to the human until a fresh mind has ranked it. Ask first: h eyes ask --new <state>=<picture> (for each state) --of <file>, then give the judge's brief to a mind of its own.`;
// A command that names the records and the word eyes is refused, unless it is one plain reading command.
const readsOnly = (cmd) => PLAIN.test(cmd) && !/[;&|><`]|\$\(/.test(cmd);

// Before anything reaches the human, or a shell does what a door says. The human's word opens all of it for this session.
export function before(e) {
  if (!eyes.gated()) return null;
  const ok = eyes.passing(), marked = eyes.markShas(), open = isOpen(e.session_id), cmd = e.command || '';
  if (/SendUserFile$/.test(e.tool) && !open) {
    const bad = pictures(e.args).find((f) => { const p = path.resolve(ROOT, f); const h = fs.existsSync(p) ? eyes.fileSha(p) : ''; return !(ok.has(h) || marked.has(h)); });
    if (bad) return { kind: 'eyes', deny: shut(bad) };
  }
  if (ARTIFACT.test(e.tool) && !open && /^(?:|publish|create|update)$/.test(e.args.action || '')) {
    const bad = files(e.args).find((f) => !ok.has(eyes.fileSha(f)));
    if (bad) return { kind: 'eyes', deny: shut(rel(bad)) };
  }
  if (cmd && !e.own && !open) {
    const doors = (eyes.settings().doors || []).filter((d) => new RegExp(d.match).test(cmd) && !(d.unless && new RegExp(d.unless).test(cmd)));
    for (const door of doors) {
      if (!door.of?.length) return { kind: 'eyes', deny: `${door.match} stays shut: it has no "of" files that a verdict could cover.` };
      const bad = door.of.find((f) => !fs.existsSync(path.resolve(ROOT, f)) || !ok.has(eyes.fileSha(path.resolve(ROOT, f))));
      if (bad) return { kind: 'eyes', deny: shut(bad) };
    }
  }
  const editsEyes = EDITS.test(e.tool) && /(?:ledger|state)[\\/]eyes/.test(e.args.file_path || '');
  const namesEyes = !e.own && /\b(?:ledger|state)\b/.test(cmd) && /\beyes\b/.test(cmd) && !readsOnly(cmd);
  if (editsEyes || namesEyes) return { kind: 'eyes', deny: 'The eyes records are written only by the harness. Read them, do not change them.' };
  if (cmd && /h\.mjs['"]?\s+hook\b/.test(cmd)) return { kind: 'eyes', deny: 'A hand-made hook event would fake a verdict. Do not run h.mjs hook.' };
  return null;
}

// The human's word opens the doors of this session until their next message.
export function said(e) {
  const text = e.prompt || '';
  if (!e.main || !text.trim() || text.trim().startsWith('<') || record.isAutomatic(text)) return null;
  write(OPEN, JSON.stringify({ session: e.session_id, on: SAID.test(text) && !NOT.test(text), at: new Date().toISOString() }));
  return null;
}

// The report of a mind whose first message is the brief. Sent back once if it is not in the form; a wrong order is void.
export function judged(e) {
  if (!eyes.gated() || !e.agent_transcript_path || !fs.existsSync(e.agent_transcript_path)) return null;
  let first = '';
  for (const x of events(e.agent_transcript_path, {})) if (x.type === 'user' && !x.isMeta && !x.isSidechain && !(Array.isArray(x.message?.content) && x.message.content.some((b) => b.type === 'tool_result'))) { first = textOf(x.message?.content); break; }
  const r = eyes.judge(e.last_assistant_message || '', first);
  if (!r) return null;
  if (r.problems) return !eyes.returned(r.id) && (eyes.markReturned(r.id) || true) ? { kind: 'eyes-returned', block: `The ranking can't be used yet:\n- ${r.problems.join('\n- ')}\nAnswer with one line per state: \`<state>: a > b = c > d\`, every file once.` } : null;
  return null;
}
