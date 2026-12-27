// Policy core for B2 (Claude only judge/artist/fixme) and the fail-closed guard wrapper used for B2/B3.
export const CLAUDE_AGENTS = new Set(['judge', 'artist']);
export const HELPER_MODEL = {
  worker: 'deepseek/deepseek-flash#low',
  deepseek: 'deepseek/deepseek-flash#high',
  scout: 'deepseek/deepseek-flash#low',
  manager: 'deepseek/deepseek-flash#max',
  judge: 'anthropic/claude-opus-5-6#high',
  artist: 'anthropic/claude-opus-5-6#max',
};
export const isAnthropic = (model) => /^anthropic\//i.test(String(model ?? '')) || /^claude/i.test(String(model ?? ''));
export const allowsClaude = (agent) => CLAUDE_AGENTS.has(String(agent ?? ''));

// Return the model a helper must run on. Undefined = leave the configured agent model alone.
export function forcedModel(agent, requested) {
  const a = String(agent ?? '');
  if (a === 'fixme') return { refuse: true, reason: 'fixme is the human\'s own command, not a helper' };
  if (a === 'artist') return { model: HELPER_MODEL.artist, changed: requested !== HELPER_MODEL.artist };
  if (a === 'judge') return { model: undefined, changed: false };
  if (!allowsClaude(a)) {
    const want = HELPER_MODEL[a] || 'deepseek/deepseek-flash#high';
    if (!requested || isAnthropic(requested)) return { model: want, changed: true };
    return { model: undefined, changed: false };
  }
  return { model: undefined, changed: false };
}

export function rewriteSubagent(input) {
  if (!input || typeof input !== 'object') return { changed: false, input };
  const agent = input.agent;
  const forced = forcedModel(agent, input.model);
  if (forced.refuse) return { changed: false, input, refuse: forced.reason, guard: 'claude-policy' };
  if (!forced.model || !forced.changed) return { changed: false, input, agent };
  const next = { ...input, model: forced.model };
  return { changed: true, input: next, agent, from: input.model ?? '', to: forced.model };
}

export function rewriteSessionCreate(input) {
  if (!input || typeof input !== 'object') return { changed: false, input };
  const agent = input.agent;
  if (!agent) return { changed: false, input };
  const forced = forcedModel(agent, input.model ? `${input.model.providerID}/${input.model.id}${input.model.variant ? '#' + input.model.variant : ''}` : undefined);
  if (forced.refuse || !forced.model) return { changed: false, input, agent };
  const [prov, rest] = forced.model.split('/');
  const [id, variant] = rest.split('#');
  return { changed: true, input: { ...input, model: { providerID: prov, id, ...(variant ? { variant } : {}) } }, agent, to: forced.model };
}

// A guard that crashed must REFUSE for B2 and B3 (fail closed); every other guard fails open.
export function guardCall(name, fn, ...args) {
  const closed = name === 'claude-policy' || name === 'keys-guard';
  try {
    return fn(...args);
  } catch (e) {
    if (closed) return { refuse: true, guard: name, crashed: true, reason: `${name} guard failed and refuses for safety: ${String(e?.message ?? e)}` };
    return { crashed: true, guard: name, error: String(e?.message ?? e) };
  }
}
