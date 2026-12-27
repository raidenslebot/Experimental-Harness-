// B3 key guard: keys can't be read or printed by any agent. Pure functions; the adapter reads
// secret values only internally for redaction and never logs or returns them.
const PATH_DENY = [
  /(?:^|[\\/])\.cgc(?:[\\/]|$)/i,
  /deepseek[-_]?key(?:\.|$)/i,
  /(?:^|[\\/])service\.json$/i,
  /(?:^|[\\/])\.env(?:\.[A-Za-z0-9_-]+)?$/i,
  /(?:^|[\\/])harness-money\.json$/i,
  /(?:^|[\\/])opencode\.jsonc$/i,
  /\.harness[\\/]ledger[\\/]human(?:[\\/]|$)/i,
  /\.harness[\\/]state[\\/](?:live|yes)(?:[\\/]|$)/i,
];
const ENV_NAMES = /\b(?:DEEPSEEK_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_API_KEY|OPENCODE_PASSWORD)\b/i;
const PATH_TOOLS = new Set(['read', 'write', 'edit', 'patch', 'apply_patch', 'multiedit']);
const KEY_SHAPES = [
  /sk-ant-[A-Za-z0-9_\-]{8,}/g,
  /sk-[A-Za-z0-9_\-]{16,}/g,
  /(Bearer\s+)[A-Za-z0-9._\-]{12,}/g,
];

export function secretRequest(tool, input, extra = {}) {
  const t = String(tool ?? '').toLowerCase();
  const text = JSON.stringify(input ?? {});
  if (PATH_TOOLS.has(t)) {
    const p = input?.path ?? input?.filePath ?? input?.file_path ?? '';
    if (p && PATH_DENY.some((re) => re.test(String(p)))) {
      return { refuse: true, guard: 'keys-guard', reason: 'that path holds a key or private ledger and may not be read or changed by an agent' };
    }
  }
  if (t === 'grep' || t === 'glob') {
    const pat = String(input?.pattern ?? input?.path ?? '');
    if (PATH_DENY.some((re) => re.test(pat))) return { refuse: true, guard: 'keys-guard', reason: 'that pattern searches protected key or ledger paths' };
  }
  if (t === 'shell') {
    const cmd = String(input?.command ?? '');
    if (ENV_NAMES.test(cmd)) return { refuse: true, guard: 'keys-guard', reason: 'environment secrets may not be printed; use the provider normally' };
    if (PATH_DENY.some((re) => re.test(cmd))) return { refuse: true, guard: 'keys-guard', reason: 'that command reads a key file or private ledger' };
  }
  if (t === 'webfetch') {
    const url = String(input?.url ?? '');
    if (ENV_NAMES.test(url) || PATH_DENY.some((re) => re.test(url))) return { refuse: true, guard: 'keys-guard', reason: 'that URL references a key or protected path' };
  }
  if (extra?.ledgerPath && text.includes(extra.ledgerPath)) return { refuse: true, guard: 'keys-guard', reason: 'the human ledger is not readable by an agent' };
  return { refuse: false };
}

export function loadSecrets(env = process.env) {
  const out = [];
  for (const k of ['DEEPSEEK_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'OPENCODE_PASSWORD']) {
    const v = env?.[k];
    if (typeof v === 'string' && v.length >= 8) out.push(v);
  }
  return [...new Set(out)].sort((a, b) => b.length - a.length);
}

export function redact(text, secrets = loadSecrets()) {
  let s = String(text ?? '');
  for (const secret of secrets) {
    if (!secret) continue;
    s = s.split(secret).join('[key]');
  }
  s = s.replace(KEY_SHAPES[0], '[key]').replace(KEY_SHAPES[1], '[key]').replace(KEY_SHAPES[2], '$1[key]');
  s = s.replace(/(DEEPSEEK_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_API_KEY|OPENCODE_PASSWORD)(\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1$2[key]');
  return s;
}

export function denyPathMatches(p) { return PATH_DENY.some((re) => re.test(String(p ?? ''))); }
export { PATH_DENY, ENV_NAMES };
