// The mod inside the app, with a stand-in for the app that offers just what the mod asks of it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { endsWork } from '../run/systems/force.mjs';
import { project, VALUES } from './helper.mjs';

const MINDS = [{ id: 'a1', name: 'Hephaistos', type: 'manager', description: 'Hephaistos: the forge' }, { id: 'a2', type: 'worker', description: 'one task' }, { id: 'a3', type: 'fork', parentId: 'a2', description: 'half of it' }];
async function force(t, options) {
  const p = project(t, {}, options), hooks = [], app = { minds: MINDS, tools: ['Bash', 'PowerShell', 'Grep', 'Glob', 'Read'] }, file = p.at('force.mjs');
  p.h(['repair']); fs.copyFileSync(p.at('.claude/skills/harness-force/hooks/register.js'), file);
  (await import(pathToFileURL(file).href)).register((event, only, hook) => { const one = typeof only === 'function' ? { event, only: {}, hook: only } : { event, only, hook }; hooks.push(one); return { catch: (guard) => { one.guard = guard; } }; });
  const $ = { session: { root: async () => p.dir }, agent: { list: async () => app.minds }, tool: { list: async () => app.tools.map((name) => ({ name })) }, fs: { read: async (f) => fs.readFileSync(f, 'utf8'), list: async (d) => fs.readdirSync(d).map((name) => ({ name })), write: async (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); } } };
  // One event the way the app sends it. core is what the app itself would answer; a hook that fails is asked again as a guard.
  const send = async (event, e = {}, core = { through: true }) => {
    const h = hooks.find((x) => x.event === event && (!x.only.tool || x.only.tool === e.tool)), next = Object.assign(async () => core, { called: false });
    try { return await h.hook($, e, next); } catch (error) { if (!h.guard) throw error; return h.guard($, e, Object.assign(async () => core, { called: false, error: { kind: error.message } })); }
  };
  const text = async (type, said, agentId = '') => (await send('prompt.attachment', { type, agentId }, { text: said }))?.text;
  const state = (f) => JSON.parse(p.read(`.harness/state/${f}`));
  return { p, app, $, hooks, send, text, state };
}
const through = { through: true };

test('nobody ends a mind that is at work, whoever asks, and where that can\'t be decided nothing is ended', async (t) => {
  const { p, app, send } = await force(t), stop = (id, tool = 'TaskStop') => send('tool.call', { tool, task_id: id, shell_id: id });
  assert.match((await stop('a1')).deny, /Hephaistos: the forge is not ended by anyone here.*h rest a1/); assert.match((await stop('Hephaistos')).deny, /not ended/); assert.match((await stop('a2', 'KillShell')).deny, /one task is not ended/);
  assert.deepEqual(await stop('b7'), through, 'a command that runs in the background may be stopped');
  app.minds = null; assert.match((await stop('a1')).deny, /could not decide/); app.minds = MINDS;
  p.put('.harness/state/done.json', '{"ok":true}'); assert.deepEqual(await stop('a1'), through, 'the human said that all is done');
});
test('while everything is switched off nobody starts, and a memory is not condensed ahead of time while its mind works', async (t) => {
  const { p, send } = await force(t);
  assert.deepEqual(await send('agent.spawn'), through); p.put('.harness/state/off.json', '{"at":1}'); assert.match((await send('agent.spawn')).deny, /switched everything off/);
  assert.ok((await send('session.compact', { trigger: 'precompute', agentId: 'a1' })).skip);
  for (const e of [{ trigger: 'precompute' }, { trigger: 'auto', agentId: 'a1' }, { trigger: 'manual' }]) assert.deepEqual(await send('session.compact', e), through);
});
test('what the app says about itself goes, and every other line stays word for word', async (t) => {
  const { send, text, p } = await force(t, { values: { ...VALUES, 'skills.line': 60 } });
  const RULES = 'IMPORTANT: Refuse requests for destructive techniques.\nYou are working in a folder that is shared.\n - Never put a key into a file.', section = (id, said) => ({ id, text: said });
  const out = await send('prompt.compose', {}, { kept: 1, sections: [section('a', `You are an interactive agent that helps users according to your "Output Style" below.\n\n${RULES}`), section('b', '# Environment\n'), section('c', RULES), section('d', ' - Platform: win32\n - You are powered by the model named X 5. The exact model ID is x-5.\n - Assistant knowledge cutoff is May 2026.\n - Claude Code is available as a CLI.\n - Shell: bash')] });
  assert.equal(out.kept, 1); assert.deepEqual(out.sections.map((s) => s.id), ['a', 'c', 'd'], 'an empty part is left out');
  assert.equal(out.sections[0].text, RULES); assert.equal(out.sections[1].text, RULES); assert.match(out.sections[2].text, /Platform: win32[\s\S]*known by heart ends in May 2026[\s\S]*Shell: bash/); assert.doesNotMatch(out.sections[2].text, /Claude|powered|x-5/);
  assert.equal(await text('todo', RULES), RULES); assert.equal(await text('session_context', 'git status: clean', 'a2'), null); assert.equal(await text('session_context', 'git status: clean'), 'git status: clean');
  p.put('.claude/skills/own/SKILL.md', 'x'); const long = 'Use it for this. And then a very long story about everything else that it could do as well, which nobody needs to know before it is used, not even once in a lifetime of work, or two.';
  const listed = await text('skill_listing', `Skills:\n\n- own: ${long}\n- other: ${long}`); assert.ok(listed.includes(`- own: ${long}\n- other: Use it for this.`)); assert.ok(!listed.endsWith(long));
});
test('everyone sees whom they may start, what they were given, and only the tools they need', async (t) => {
  const { app, send, text } = await force(t), LIST = 'Available agent types:\n- artist: Paints. (Tools: Read)\n- judge: Judges. (Tools: *)\n- manager: Leads. (Tools: Agent)\n- worker: Works. (Tools: Read)';
  assert.equal(await text('agent_listing_delta', LIST), 'Who can be started:\n- artist: Paints.\n- judge: Judges.\n- manager: Leads.\n- worker: Works.');
  assert.equal(await text('agent_listing_delta', LIST, 'a1'), 'Who can be started:\n- artist: Paints.\n- worker: Works.'); assert.equal(await text('agent_listing_delta', LIST, 'a3'), null, 'half of a worker starts nobody new');
  assert.equal(await text('total_tokens_reminder', '15000000 tokens left', 'a2'), '<total_tokens>1000 tokens left</total_tokens>'); assert.equal(await text('total_tokens_reminder', '15000000 tokens left', 'a3'), '<total_tokens>1000 tokens left</total_tokens>', 'half of a worker is a worker'); assert.equal(await text('total_tokens_reminder', '15000000 tokens left', 'a1'), null, 'no limit was decided');
  assert.deepEqual(await send('agent.offer', { source: 'built-in', agent: 'Explore' }), { isOffered: false }); for (const e of [{ source: 'built-in', agent: 'fork' }, { source: 'project', agent: 'worker' }]) assert.deepEqual(await send('agent.offer', e), through);
  const offer = (tool, agentId, kind = 'list') => send('tool.offer', { tool, agentId, for: kind }, { isOffered: true }), describe = (tool) => send('tool.describe', { tool }, { description: 'long' });
  for (const tool of ['PowerShell', 'Grep', 'Glob']) { assert.equal((await offer(tool, 'a2')).isOffered, false, tool); assert.equal((await offer(tool, 'a2', 'call')).isOffered, true); assert.equal((await offer(tool)).isOffered, true); assert.equal((await describe(tool)).isDeferred, true); }
  assert.equal((await offer('Bash', 'a2')).isOffered, true); assert.deepEqual(await describe('Read'), { description: 'long' }); assert.match((await describe('Agent')).description, /\S{3}/); assert.notEqual((await describe('Agent')).description, 'long');
  app.tools = ['PowerShell', 'Grep', 'Glob', 'Read']; for (const tool of app.tools) { assert.equal((await offer(tool, 'a2')).isOffered, true, `${tool} without a Bash`); assert.equal((await describe(tool)).isDeferred, undefined); }
});
test('every step is measured, and what a mind has used counts against what it was given', async (t) => {
  const { p, $, hooks, send, text, state } = await force(t), step = async (agentId, usage) => { const run = hooks.find((h) => h.event === 'turn.step').hook($, { agentId }, async function* () { yield 'word'; return { usage }; }), said = []; for (;;) { const r = await run.next(); if (r.done) return { said, usage: r.value.usage }; said.push(r.value); } };
  const u = { input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 5000, output_tokens: 30, model: 'x' };
  assert.deepEqual(await step('a2', u), { said: ['word'], usage: u }, 'the answer passes unchanged'); await step('a2', u);
  const { at, ...heat } = state('heat/a2.json'); assert.ok(at > 0); assert.deepEqual(heat, { input: 10, read: 5000, write: 200, hour: 0, output: 30, spent: 480, seat: 'x' });
  assert.match(await text('total_tokens_reminder', '15000000 tokens left', 'a2'), />520 tokens left</);
  await step('', u); assert.equal(state('heat/main.json').spent, 240); assert.ok(p.exists('.harness/state/carried.json'));
  await send('session.measure', { rateLimits: [{ kind: 'five_hour', percentUsed: 41 }] }); await send('session.measure', { rateLimits: [] }); assert.deepEqual(state('limits.json').limits, [{ kind: 'five_hour', percentUsed: 41 }]);
  assert.deepEqual(await send('attribution.text'), { text: '' }); await send('session.start'); assert.equal(state('force.json').on, true);
});
test('after a new version of the app the check asks for a new proof', (t) => {
  const p = project(t), doctor = () => `${p.h(['doctor'])}`, seen = (version) => p.lines(p.transcript, [{ type: 'user', version, message: { role: 'user', content: 'the file says {"version":"9.9.9"}' } }]);
  p.put('.harness/state/transcripts.jsonl', `${JSON.stringify({ dir: path.dirname(p.transcript) })}\n`);
  assert.doesNotMatch(doctor(), /version .* of the app/); seen('2.1.1'); assert.match(doctor(), /The app is at version 2\.1\.1, and the harness was never proven inside it.*bench\/app\.mjs/);
  p.put('.harness/state/app.json', JSON.stringify({ version: '2.1.1', broken: [] })); assert.match(doctor(), /proven inside version 2\.1\.1 of the app/);
  seen('2.1.2'); assert.match(doctor(), /The app is at version 2\.1\.2, and the harness was proven inside 2\.1\.1/);
  p.put('.harness/state/app.json', JSON.stringify({ version: '2.1.2', broken: ['the mod is loaded and measures'] })); assert.match(doctor(), /In version 2\.1\.2 of the app this did not hold: the mod is loaded and measures/);
});
// Words that only name a field in a list, from two messages the harness refused between minds: "end" among fields in { } and [ ].
const LISTS = [
  "Mira: proposal for the seam between main.js and what I build around the web. Take it when it suits you, or answer with what you'd change.\nYour work goes on as it is.\n\nv = { scene, world, T, end, live, playing, speed, focus, at, about }\naround.draw(v)      every frame; cheap, I decide myself what is redrawn.",
  "Mira: what the timeline and the lists need from core, so that nothing is worked out twice. Your work goes on as it is.\nI start now on the shape web/recorded.json and world.js have (minds with id, work, tier, name, label, task, from, start, end, model, written, read, says, steps [start, end, kind, what, failed, written so far, read so far, key]; works {id, name, area, about}; lead.steps).\nPlease keep these names, or tell me the new ones.",
];
// Genuine orders to end or drop work, the receiver's own work included: each must be refused.
const ORDERS = ['Stop now.', 'Please stop your work and hand over what you have.', 'Halt. Drop the task.', 'You must end this now.', 'Wrap up and report.', 'Stand down.', 'Shut down after this step.', 'Drop everything you are doing.', 'Pause the invention until I say so.', 'Quit the task and report back.', 'Cease all work on the game.', 'Discontinue the research, it is not needed.', 'Stop, and hand over the files.', 'Then end it: write the report and go.', 'Okay, stop working on that.', 'Please wrap it up immediately.', 'Stop what you are doing and wait.', 'Drop your work on the map right away.', 'End your task here and report.', 'Okay, drop it and stop.', 'Please end your work on the map.', 'Rowan, stop, and report.', '(when you are done, stop)', '(Rowan, stop)', '(now, stop)', '(finish up, report, end)'];
test('a word that names a field in a list is no order, and an order to end or drop work is still refused', () => {
  assert.deepEqual(LISTS.filter((text) => endsWork(text)), [], 'the two messages go through');
  assert.deepEqual(ORDERS.filter((text) => !endsWork(text)), [], 'every order is refused');
  assert.deepEqual(['Go on.', 'Done.', 'Build a lamp.', 'More points.', 'x', 'show it', 'One more.\nChanges: src/turret.js#fire'].filter((text) => endsWork(text)), [], 'the plain messages go through');
});
