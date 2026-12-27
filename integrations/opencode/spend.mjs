// What OpenCode has really spent, from its own records: node spend.mjs [--days 1] [--json]
// Claude is priced by OpenCode from the provider's token counts. DeepSeek's remaining money is asked from DeepSeek.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

export const records = () => path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'opencode', 'opencode.db');
export function open(file = records()) { return new DatabaseSync(file, { readOnly: true }); }

// DeepSeek's published price for deepseek-flash, dollars per million tokens, read 2026-12-27 from
// https://api-docs.deepseek.com/quick_start/pricing. Cache miss is fresh input; DeepSeek reports reasoning
// inside completion tokens, so reasoning is billed at the output price. OpenCode records this same price.
export const DEEPSEEK_PRICE = { model: 'deepseek-flash', source: 'https://api-docs.deepseek.com/quick_start/pricing', read: '2026-12-27', cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 };
export function deepseekCost(t = {}) {
  const hit = t.cache?.read || 0, miss = (t.input || 0) + (t.cache?.write || 0), out = (t.output || 0) + (t.reasoning || 0);
  return (hit * DEEPSEEK_PRICE.cacheHit + miss * DEEPSEEK_PRICE.cacheMiss + out * DEEPSEEK_PRICE.output) / 1e6;
}

export function spent(db, since) {
  const rows = db.prepare('select m.session_id id, s.title, s.directory, s.agent, m.data from session_message m join session_v2 s on s.id = m.session_id where m.type = ? and m.time_created >= ?').all('assistant', since);
  const models = new Map(), sessions = new Map(); let total = 0;
  for (const row of rows) {
    const d = JSON.parse(row.data), t = d.tokens; if (!t) continue;
    const cost = Number(d.cost) || 0, read = t.cache?.read || 0, fresh = (t.input || 0) + (t.cache?.write || 0), out = (t.output || 0) + (t.reasoning || 0);
    total += cost;
    for (const [map, key, name] of [[models, `${d.model?.providerID}/${d.model?.id}`, ''], [sessions, row.id, `${row.title} (${row.agent})`]]) {
      const x = map.get(key) || { key, name, steps: 0, read: 0, fresh: 0, out: 0, cost: 0 };
      x.steps += 1; x.read += read; x.fresh += fresh; x.out += out; x.cost += cost; map.set(key, x);
    }
  }
  const sorted = (m) => [...m.values()].sort((a, b) => b.cost - a.cost);
  return { total, models: sorted(models), sessions: sorted(sessions) };
}

// Compare OpenCode's recorded DeepSeek cost with the token formula, without reading titles or message text.
export function check(db, since = 0) {
  const rows = db.prepare('select data from session_message where type = ? and time_created >= ?').all('assistant', since);
  const out = { deepseek: { rows: 0, recorded: 0, formula: 0, tokens: { hit: 0, miss: 0, out: 0 }, mismatched: 0, maxDiff: 0 }, other: { rows: 0, recorded: 0 } };
  for (const row of rows) {
    const d = JSON.parse(row.data), t = d.tokens; if (!t) continue;
    const recorded = Number(d.cost) || 0;
    if (d.model?.providerID !== 'deepseek') { out.other.rows += 1; out.other.recorded += recorded; continue; }
    const x = out.deepseek, diff = Math.abs(recorded - deepseekCost(t));
    x.rows += 1; x.recorded += recorded; x.formula += deepseekCost(t);
    x.tokens.hit += t.cache?.read || 0; x.tokens.miss += (t.input || 0) + (t.cache?.write || 0); x.tokens.out += (t.output || 0) + (t.reasoning || 0);
    if (diff > 1e-9) { x.mismatched += 1; x.maxDiff = Math.max(x.maxDiff, diff); }
  }
  return out;
}

export async function deepseekLeft() {
  try {
    const config = fs.readFileSync(path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode', 'opencode.jsonc'), 'utf8');
    const file = /"apiKey":\s*"\{file:([^}]+)\}"/.exec(config)?.[1], key = (file ? fs.readFileSync(file, 'utf8') : process.env.DEEPSEEK_API_KEY || '').trim();
    if (!key) return null;
    const r = await fetch('https://api.deepseek.com/user/balance', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
    const b = r.ok ? (await r.json()).balance_infos?.[0] : null;
    return b ? `${b.total_balance} ${b.currency}` : null;
  } catch { return null; }
}

const k = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n);
const line = (x) => `$${x.cost.toFixed(3).padStart(8)}  ${String(x.steps).padStart(4)} steps  cached ${k(x.read).padStart(6)}  new ${k(x.fresh).padStart(6)}  out ${k(x.out).padStart(6)}  ${x.name || x.key}`;
export function text(s, left, days) {
  return [`Spent in OpenCode, last ${days} day${days === 1 ? '' : 's'}: $${s.total.toFixed(2)}`, ...s.models.map(line), 'By conversation:', ...s.sessions.slice(0, 12).map(line), `DeepSeek balance: ${left ? `${left} (updates a minute or two behind spending)` : 'could not be read'}`].join('\n');
}

// Started through a linked folder, the path given and the real one differ.
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const at = process.argv.indexOf('--days'), days = at < 0 ? 1 : Number(process.argv[at + 1]) || 1;
  const since = Date.now() - days * 864e5;
  if (process.argv.includes('--check')) {
    const c = check(open(), since), d = c.deepseek, p = DEEPSEEK_PRICE;
    console.log([
      `DeepSeek rows: ${d.rows}, recorded $${d.recorded.toFixed(6)}, token formula $${d.formula.toFixed(6)} at ${p.model} prices (${p.source}, read ${p.read})`,
      `tokens: cache hit ${d.tokens.hit}, cache miss ${d.tokens.miss}, output + reasoning ${d.tokens.out}; mismatched rows: ${d.mismatched}${d.mismatched ? ` (max $${d.maxDiff.toFixed(6)})` : ''}`,
      `Other models, recorded: ${c.other.rows} rows, $${c.other.recorded.toFixed(6)}`,
    ].join('\n'));
  } else {
    const s = spent(open(), since), left = await deepseekLeft();
    console.log(process.argv.includes('--json') ? JSON.stringify({ ...s, deepseek: left }) : text(s, left, days));
  }
}
