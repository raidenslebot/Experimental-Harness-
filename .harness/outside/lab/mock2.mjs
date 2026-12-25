// Scripted stand-in for the Anthropic Messages API.
// Lets the real Claude Code run a fixed scenario without a model, so harness changes can be
// tested for free: which hooks fire, what each role receives, and how many tokens it costs.
//
// Scenario: { roles: { main: "MAIN-TASK", worker: "WORKER-TASK" }, main: [step, ...], worker: [step, ...] }
// A step is { tool, input } or { tools: [{ tool, input }, ...] } or { say }. "${PROJECT}" is replaced by the project folder.
// The role of a conversation is the last role whose marker appears in its first user message.
import http from 'node:http';
import fs from 'node:fs';

const flat = (c) => typeof c === 'string' ? c : (c || []).map((b) => b.text ?? (typeof b.content === 'string' ? b.content : flat(b.content))).join('\n');

export function startMock({ scenario, logFile, project, port = 0 }) {
  let n = 0;
  const raw = (b) => JSON.stringify(b.messages || []);
  const fill = (v) => JSON.parse(JSON.stringify(v).replaceAll("${AGENT0}", [...(scenario.ids ?? [])][0] ?? "none"));

  function answer(body) {
    const msgs = body.messages || [];
    const users = msgs.filter((m) => m.role === 'user').map((m) => flat(m.content));
    const head = users.slice(0, 2).join('\n');
    let role = 'other';
    for (const [name, marker] of Object.entries(scenario.roles)) if (head.includes(marker)) role = name;
    scenario.ids ??= new Set(); for (const m of raw(body).matchAll(/agentId: ([a-z0-9]+)/g)) scenario.ids.add(m[1]);
    const names = new Set((body.tools || []).map((t) => t.name));
    if (role === 'other' || !names.size) return { role, step: { say: scenario.summary || 'SUMMARY: nothing to add.' } };
    const turn = msgs.filter((m) => m.role === 'assistant').length;
    const steps = scenario[role] || [];
    return { role, step: fill(steps[Math.min(turn, steps.length - 1)] || { say: 'DONE' }) };
  }

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (!req.url.includes('/messages')) return json({});
      let body = {};
      try { body = JSON.parse(raw); } catch { /* answered as an empty request */ }
      if (req.url.includes('count_tokens')) return json({ input_tokens: Math.ceil(raw.length / 4) });
      const { role, step } = answer(body);
      n += 1;
      if (logFile) fs.appendFileSync(logFile, JSON.stringify({ n, t: Date.now(), role, model: body.model, bytes: raw.length, body }) + '\n');
      const calls = step.tools || (step.tool ? [{ tool: step.tool, input: step.input }] : null);
      const content = calls
        ? calls.map((c, i) => ({ type: 'tool_use', id: `toolu_${n}_${i}_${Date.now()}`, name: c.tool, input: c.input }))
        : [{ type: 'text', text: step.say }];
      const usage = { input_tokens: scenario.fakeInputTokens || Math.ceil(raw.length / 4), output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
      const stop = calls ? 'tool_use' : 'end_turn';
      const msg = { id: `msg_${n}`, type: 'message', role: 'assistant', model: body.model, content, stop_reason: stop, stop_sequence: null, usage };
      if (!body.stream) return json(msg);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ev = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
      ev('message_start', { message: { ...msg, content: [], stop_reason: null } });
      content.forEach((block, index) => {
        const isTool = block.type === 'tool_use';
        ev('content_block_start', { index, content_block: isTool ? { ...block, input: {} } : { type: 'text', text: '' } });
        ev('content_block_delta', { index, delta: isTool ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } : { type: 'text_delta', text: block.text } });
        ev('content_block_stop', { index });
      });
      ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage });
      ev('message_stop', {});
      res.end();
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ port: server.address().port, close: () => server.close() })));
}
