// Policy core for B2 (Claude only judge/artist; helpers only on DeepSeek or a Claude model named on purpose:
// anthropic/claude-haiku-5-5) and the free-offer refusal, plus the fail-closed guard wrapper used for B2/B3.
export const CLAUDE_AGENTS = new Set(['judge', 'artist']);
export const HAIKU_NAMED = 'anthropic/claude-haiku-5-5';
export const DEFAULT_HELPER = 'deepseek/deepseek-flash#high';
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
const bare = (model) => String(model ?? '').split('#')[0];

// "provider/id[#variant]" text for a string or a {providerID,id,variant} object.
export function modelText(model) {
  if (model && typeof model === 'object') return `${model.providerID ?? ''}/${model.id ?? ''}${model.variant ? '#' + model.variant : ''}`;
  return String(model ?? '');
}
const zeroPrice = (model) => {
  const c = model && typeof model === 'object' ? model.cost : undefined;
  return !!c && Number(c.input) === 0 && Number(c.output) === 0;
};
// A free offer is refused everywhere: "free" in its id, or a price of 0 when the model carries one.
export function freeRefusal(model) {
  const text = modelText(model);
  if (!/free/i.test(text) && !zeroPrice(model)) return null;
  return `${text || 'this model'} is a free offer and is refused; use ${DEFAULT_HELPER} instead.`;
}

// Return the model a helper must run on. Undefined = leave the configured agent model alone.
// Without a named model a helper runs on its own model (HELPER_MODEL), never on the lead's inherited one.
export function forcedModel(agent, requested) {
  const a = String(agent ?? '');
  if (a === 'fixme') return { refuse: true, reason: 'fixme is the human\'s own command, not a helper' };
  if (a === 'artist') return { model: HELPER_MODEL.artist, changed: requested !== HELPER_MODEL.artist };
  if (a === 'judge') return { model: undefined, changed: false };
  if (!allowsClaude(a)) {
    const want = HELPER_MODEL[a] || DEFAULT_HELPER;
    if (!requested) return { model: want, changed: true };
    if (isAnthropic(requested)) {
      if (bare(requested) === HAIKU_NAMED) return { model: undefined, changed: false };
      return { refuse: true, reason: `${a} is a helper and may not run on ${bare(requested)}; name ${HAIKU_NAMED} on purpose or leave the model out to use ${want}.` };
    }
    return { model: undefined, changed: false };
  }
  return { model: undefined, changed: false };
}

export function rewriteSubagent(input) {
  if (!input || typeof input !== 'object') return { changed: false, input };
  const free = freeRefusal(input.model);
  if (free) return { changed: false, input, refuse: true, reason: free, guard: 'free-model' };
  const agent = input.agent;
  const forced = forcedModel(agent, input.model);
  if (forced.refuse) return { changed: false, input, refuse: true, reason: forced.reason, guard: 'claude-policy' };
  if (!forced.model || !forced.changed) return { changed: false, input, agent };
  const next = { ...input, model: forced.model };
  return { changed: true, input: next, agent, from: input.model ?? '', to: forced.model };
}

export function rewriteSessionCreate(input) {
  if (!input || typeof input !== 'object') return { changed: false, input };
  const free = freeRefusal(input.model);
  if (free) return { changed: false, input, refuse: true, reason: free, guard: 'free-model' };
  const agent = input.agent;
  if (!agent) return { changed: false, input };
  const requested = input.model ? modelText(input.model) : undefined;
  const forced = forcedModel(agent, requested);
  if (forced.refuse) return { changed: false, input, refuse: true, reason: forced.reason, guard: 'claude-policy', agent };
  if (!forced.model) return { changed: false, input, agent };
  const [prov, rest] = forced.model.split('/');
  const [id, variant] = rest.split('#');
  return { changed: true, input: { ...input, model: { providerID: prov, id, ...(variant ? { variant } : {}) } }, agent, to: forced.model };
}

// A guard that crashed must REFUSE for B2 and B3 (fail closed); every other guard fails open.
export function guardCall(name, fn, ...args) {
  const closed = name === 'claude-policy' || name === 'keys-guard' || name === 'free-model';
  try {
    return fn(...args);
  } catch (e) {
    if (closed) return { refuse: true, guard: name, crashed: true, reason: `${name} guard failed and refuses for safety: ${String(e?.message ?? e)}` };
    return { crashed: true, guard: name, error: String(e?.message ?? e) };
  }
}
