// B6: judge and artist start small. Only on the first request of a NEW session; a warm one is never trimmed.
// Keeps the role prompt (separate system parts, e.g. "# Your Model" and the agent's own instructions);
// removes the Code-Mode tool catalogue/docs, skill catalogue/guidance and the long harness orders.

export const B6 = {
  judge: { keepTools: ['read', 'grep', 'glob'] },
  artist: { keepTools: ['read', 'write', 'edit', 'glob', 'grep', 'generate_image'] },
};

export function isB6Agent(agent) { return agent === 'judge' || agent === 'artist'; }

const CUT_SECTIONS = [
  /^# Code Mode\b/,
  /^# Working under the Agnostic Harness\b/,
  /^# Skills\b/,
  /^# Available skills\b/,
];

function stripSections(text) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (/^# /.test(line)) {
      skipping = CUT_SECTIONS.some((re) => re.test(line));
      if (skipping) continue;
    }
    if (!skipping) out.push(line);
  }
  return out.join('\n').trim();
}

export function trimSystem(system, agent) {
  if (!isB6Agent(agent)) return { system, removedChars: 0, changed: false };
  const before = system.map((p) => String(p?.text ?? '').length).reduce((a, b) => a + b, 0);
  const out = [];
  for (const part of system ?? []) {
    const text = String(part?.text ?? '');
    const isInstructions = p => p && typeof p === 'object' && p.type === 'text';
    if (!isInstructions(part)) { out.push(part); continue; }
    const stripped = stripSections(text);
    if (stripped !== text.trim()) {
      if (stripped.length) out.push({ ...part, text: stripped });
      // an emptied part is dropped
    } else out.push(part);
  }
  const after = out.map((p) => String(p?.text ?? '').length).reduce((a, b) => a + b, 0);
  return { system: out, removedChars: before - after, changed: before !== after };
}

export function trimTools(tools, agent) {
  if (!isB6Agent(agent)) return { tools, removed: [] };
  const keep = new Set(B6[agent].keepTools);
  const removed = [];
  for (const name of Object.keys(tools ?? {})) {
    if (!keep.has(name)) { delete tools[name]; removed.push(name); }
  }
  return { tools, removed };
}

export function smallStart({ agent, system, tools }) {
  const before = {
    agent,
    systemChars: (system ?? []).reduce((a, p) => a + String(p?.text ?? '').length, 0),
    systemParts: (system ?? []).length,
    tools: Object.keys(tools ?? {}),
  };
  const s = trimSystem(system, agent);
  const t = trimTools(tools, agent);
  const after = {
    systemChars: (s.system ?? []).reduce((a, p) => a + String(p?.text ?? '').length, 0),
    systemParts: (s.system ?? []).length,
    tools: Object.keys(t.tools ?? {}),
  };
  return {
    system: s.system, tools: t.tools,
    measure: {
      agent,
      beforeChars: before.systemChars, afterChars: after.systemChars,
      beforeEstTokens: Math.ceil(before.systemChars / 4), afterEstTokens: Math.ceil(after.systemChars / 4),
      beforeTools: before.tools, afterTools: after.tools, removedTools: t.removed,
      removedChars: s.removedChars,
    },
  };
}
