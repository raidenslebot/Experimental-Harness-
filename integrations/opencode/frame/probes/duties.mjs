// Duties book probe (first form): private server, own XDG dirs, local capture proxy (no paid model spend).
// Proves: raw human demand before work; lead promise/gap entries; child report owned by parent; disposition closes report;
// desk once per change; identical captured-message prefix; first end injects one loose synthetic and continues;
// second end hands the same set to frame and ends.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const FRAME = path.resolve(import.meta.dirname, '..');
const BASE = path.join(os.tmpdir(), 'opencode', 'frame-test', 'duties');
const WORK = path.join(BASE, 'work');
const CAP = path.join(BASE, 'capture');
const PORT = 47933;
const EXE = path.join(process.env.APPDATA, 'rune-opencode.stable', 'cli', '2.6.7-x64-28499b3e75ea', 'opencode-cli.exe');
const PASSWORD = 'frame-duties-' + Math.random().toString(36).slice(2);
const AUTH = 'Basic ' + Buffer.from('opencode:' + PASSWORD).toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CONFIG_DIR = path.join(WORK, 'config', 'opencode');
const CONFIG_FILE = path.join(CONFIG_DIR, 'opencode.jsonc');
const PLUGINS_DIR = path.join(CONFIG_DIR, 'plugins');
const USER_DIR = path.join(CONFIG_DIR, 'frame');
const PLUGIN_LOG = path.join(USER_DIR, 'log', 'plugin.jsonl');
const WS = path.join(WORK, 'workspace');
const DUTY_LOG = path.join(WS, '.harness', 'state', 'frame', 'duties.jsonl');
const ROOT_TEXT = 'DUTY_ROOT please build the widget.';
const CHILD_TEXT = 'DUTY_CHILD report please';

fs.rmSync(BASE, { recursive: true, force: true });
for (const d of ['config/opencode/plugins', 'data', 'cache', 'state', 'appdata', 'localappdata', 'workspace/.harness/state']) fs.mkdirSync(path.join(WORK, d), { recursive: true });
fs.mkdirSync(CAP, { recursive: true });
const copyDir = (src, dst) => {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
};
// the plugin layout the loader picks up: <config>/plugins/frame/{index.ts,core/,server/} — copied AFTER the server
// is up, as slice1 proves: the watcher then loads it into the running server (the same way the live switch-in works).
const copyPlugin = () => {
  copyDir(path.join(FRAME, 'core'), path.join(PLUGINS_DIR, 'frame', 'core'));
  copyDir(path.join(FRAME, 'server'), path.join(PLUGINS_DIR, 'frame', 'server'));
  fs.copyFileSync(path.join(FRAME, 'index.ts'), path.join(PLUGINS_DIR, 'frame', 'index.ts'));
};
fs.writeFileSync(path.join(WS, '.harness', 'h.mjs'), "console.log('h-stub ' + process.argv.slice(2).join(' '))\n");
fs.writeFileSync(path.join(WS, 'hello.txt'), 'hello duties\n');
spawnSync('git', ['init'], { cwd: WS, windowsHide: true });
spawnSync('git', ['-c', 'user.email=probe@local', '-c', 'user.name=probe', 'add', '-A'], { cwd: WS, windowsHide: true });
spawnSync('git', ['-c', 'user.email=probe@local', '-c', 'user.name=probe', 'commit', '-m', 'seed'], { cwd: WS, windowsHide: true });

const baseCfg = {
  $schema: 'https://opencode.ai/config.json',
  model: 'anthropic/claude-opus-5-6',
  update: 'disable',
  agents: {
    title: { model: 'anthropic/claude-opus-5-6#low' },
    explore: { model: 'anthropic/claude-opus-5-6#low' },
    general: { model: 'anthropic/claude-opus-5-6#low' },
  },
  providers: {
    anthropic: {
      settings: { baseURL: `http://127.0.0.1:${PORT}/v1`, apiKey: 'proxy-dummy-key' },
      models: { 'claude-opus-5-6': { settings: { cache: { ttl: '1h' } }, limit: { context: 1000000, input: 1000000, output: 128000 } } },
    },
  },
};
fs.writeFileSync(CONFIG_FILE, JSON.stringify(baseCfg, null, 2) + '\n');

const proxy = spawn(process.execPath, [path.join(FRAME, 'probes', 'proxy.mjs'), String(PORT), CAP], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
await new Promise((resolve, reject) => { let b = ''; proxy.stdout.on('data', (c) => { b += c; if (b.includes('PROXY_READY')) resolve(); }); proxy.on('exit', (c) => reject(new Error('proxy exited ' + c))); });

const env = { ...process.env, OPENCODE_PASSWORD: PASSWORD, XDG_CONFIG_HOME: path.join(WORK, 'config'), XDG_DATA_HOME: path.join(WORK, 'data'), XDG_CACHE_HOME: path.join(WORK, 'cache'), XDG_STATE_HOME: path.join(WORK, 'state'), APPDATA: path.join(WORK, 'appdata'), LOCALAPPDATA: path.join(WORK, 'localappdata'), OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_CLIENT: 'frame-duties' };
let child = null, url = null;
function startServer() {
  return new Promise((resolve, reject) => {
    child = spawn(EXE, ['serve', '--stdio', '--port', '0', '--print-logs'], { cwd: WS, env, stdio: ['pipe', 'pipe', fs.openSync(path.join(BASE, 'server.stderr.log'), 'a')], windowsHide: true });
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    let b = '';
    const t = setTimeout(() => reject(new Error('ready timeout ' + b.slice(0, 300))), 60000);
    child.stdout.on('data', (c) => { b += c.toString(); if (b.includes('\n')) { clearTimeout(t); try { url = JSON.parse(b.split(/\r?\n/)[0]).url; } catch (e) { return reject(new Error('bad ready line ' + b.slice(0, 200))); } resolve(); } });
    child.on('exit', (c) => reject(new Error('server exit ' + c)));
  });
}
async function stopServer() { try { child.stdin.end(); } catch {} await sleep(400); try { child.kill(); } catch {} await sleep(400); url = null; }
async function api(method, p, body, timeout = 180000) {
  const res = await fetch(url + p, { method, headers: { authorization: AUTH, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : undefined;
}
const capFiles = () => fs.readdirSync(CAP).filter((f) => /^\d+\.json$/.test(f)).sort();
const readCap = (f) => JSON.parse(fs.readFileSync(path.join(CAP, f), 'utf8'));
const pluginLog = () => { try { return fs.readFileSync(PLUGIN_LOG, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
const waitLog = async (pred, ms = 15000) => { const until = Date.now() + ms; while (Date.now() < until) { const hit = pluginLog().find(pred); if (hit) return hit; await sleep(200); } return null; };
const dutyLines = () => { try { return fs.readFileSync(DUTY_LOG, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const foldDuties = () => { const m = new Map(); for (const e of dutyLines()) m.set(e.id, e); return m; };
const mainCaps = (caps) => caps.filter((c) => Array.isArray(c.body?.tools) && c.body.tools.length > 0);
const deepStrip = (o) => {
  if (Array.isArray(o)) return o.map(deepStrip);
  if (o && typeof o === 'object') {
    const out = {};
    for (const k of Object.keys(o)) if (k !== 'cache_control') out[k] = deepStrip(o[k]);
    return out;
  }
  return o;
};
const normMsgs = (body) => (Array.isArray(body?.messages) ? body.messages : []).map((m) => deepStrip({ role: m.role, content: m.content }));
const deskCount = (body) => {
  let n = 0;
  for (const m of body?.messages || []) {
    const bs = typeof m?.content === 'string' ? [{ type: 'text', text: m.content }] : Array.isArray(m?.content) ? m.content : [];
    for (const b of bs) if (b && typeof b.text === 'string' && b.text.includes('FRAME DESK (replaces the earlier desk):')) n++;
  }
  return n;
};

const result = { t: new Date().toISOString(), checks: {}, numbers: {}, log: {} };
const need = (name, ok, detail) => { result.checks[name] = { ok: !!ok, ...(detail ? { detail } : {}) }; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + JSON.stringify(detail).slice(0, 260) : '')); };

try {
  await startServer();
  await api('GET', '/api/session');
  // root session first (as slice1 does): the location is active, then the plugin folder appears and the watcher loads it
  const created = await api('POST', '/api/session', { title: 'duties root', agent: 'build', model: { providerID: 'anthropic', id: 'claude-opus-5-6', variant: 'xhigh' } });
  const sid = (created?.data ?? created).id;
  result.sid = sid;
  // one prompt without the plugin (as slice1): the location becomes active, then the folder appears and the watcher loads it
  await api('POST', `/api/session/${sid}/prompt`, { text: 'warm up before the plugin' });
  await api('POST', `/api/experimental/session/${sid}/wait`, undefined, 120000);
  copyPlugin();
  let setup = await waitLog((e) => e.kind === 'setup', 15000);
  if (!setup) { try { await api('POST', '/api/location/reload', {}); } catch {} setup = await waitLog((e) => e.kind === 'setup', 15000); }
  need('plugin.loaded', !!setup, setup ? { location: setup.location, mainRoot: setup.mainRoot } : { error: 'no setup log' });
  if (!setup) {
    let plist = null;
    try { plist = await api('GET', '/api/plugin'); } catch (e) { plist = String(e?.message || e); }
    throw new Error('plugin did not load: ' + JSON.stringify(plist).slice(0, 1200));
  }
  const childCreated = await api('POST', '/api/session', { title: 'duties child', parentID: sid, agent: 'build', model: { providerID: 'anthropic', id: 'claude-opus-5-6', variant: 'xhigh' } });
  const childId = (childCreated?.data ?? childCreated).id;
  result.childId = childId;

  // 1. child session finishes -> report entry owner parent (and child prompt is not a human demand)
  const cChild0 = capFiles().length;
  await api('POST', `/api/session/${childId}/prompt`, { text: CHILD_TEXT });
  await api('POST', `/api/experimental/session/${childId}/wait`, undefined, 120000);
  await sleep(600);
  const childCaps = capFiles().slice(cChild0).map((f) => ({ file: f, ...readCap(f) }));
  const afterChild = dutyLines();
  const reportFirst = afterChild.find((e) => e.kind === 'report' && e.source?.sessionID === childId);
  const childDemand = afterChild.find((e) => e.kind === 'demand' && e.source?.sessionID === childId);
  need('child.reportOwnerParent', !!reportFirst && reportFirst.owner === sid && reportFirst.state === 'open' && reportFirst.source.quote.includes('Child report: widget built.') && !childDemand, {
    report: reportFirst ? { id: reportFirst.id, owner: reportFirst.owner, sourceSession: reportFirst.source.sessionID, quote: reportFirst.source.quote } : null,
    childDemand: childDemand ? childDemand.id : null,
    childCaps: childCaps.length,
  });
  if (!reportFirst) throw new Error('no report entry after child finished');

  // 2. human prompt on root -> raw demand before work; lead promise/gap + disposition; desk; loose inject; takeover
  const cRoot0 = capFiles().length;
  await api('POST', `/api/session/${sid}/prompt`, { text: ROOT_TEXT });
  await api('POST', `/api/experimental/session/${sid}/wait`, undefined, 180000);
  await sleep(900);
  const rootCapsAll = capFiles().slice(cRoot0).map((f) => ({ file: f, ...readCap(f) }));
  const rootCaps = mainCaps(rootCapsAll);
  const lines = dutyLines();
  const m = foldDuties();
  result.numbers.dutyRecords = lines.length;
  result.numbers.duties = [...m.values()].length;
  result.numbers.rootCapturedRequests = rootCaps.length;
  result.log.demand = pluginLog().filter((e) => e.kind === 'duties.demand');
  result.log.report = pluginLog().filter((e) => e.kind === 'duties.report');
  result.log.lead = pluginLog().filter((e) => e.kind === 'duties.lead');
  result.log.disposition = pluginLog().filter((e) => e.kind === 'duties.disposition');
  result.log.loose = pluginLog().filter((e) => e.kind === 'duties.loose.inject');
  result.log.takeover = pluginLog().filter((e) => e.kind === 'duties.takeover');
  result.log.desk = pluginLog().filter((e) => e.kind === 'desk.push' && e.sessionID === sid);

  const demandFirst = lines.find((e) => e.kind === 'demand' && e.source?.sessionID === sid);
  const demandCap = rootCaps[0];
  const beforeWork = !!demandFirst && !!demandCap && Date.parse(demandFirst.created) <= Date.parse(demandCap.t);
  const demandFinal = demandFirst ? m.get(demandFirst.id) : null;
  need('demand.rawBeforeWork', !!demandFirst && demandFirst.source.quote === ROOT_TEXT && demandFirst.owner === sid && !!demandFirst.source.messageID && demandFirst.state === 'open' && beforeWork && !!demandFinal && demandFinal.owner === 'frame' && demandFinal.handed === true, {
    id: demandFirst?.id, messageID: demandFirst?.source?.messageID, created: demandFirst?.created, firstCapT: demandCap?.t, beforeWork, finalOwner: demandFinal?.owner, handed: demandFinal?.handed,
  });

  const promiseE = [...m.values()].find((e) => e.kind === 'promise' && e.source?.quote === 'I will run the checks next.');
  const gapE = [...m.values()].find((e) => e.kind === 'gap' && e.source?.quote === 'The proof is not verified yet.');
  let assistantText = '';
  try {
    const db = new DatabaseSync(path.join(WORK, 'data', 'opencode', 'opencode.db'), { readOnly: true });
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      const parts = db.prepare("SELECT m.seq AS seq, p.data AS data FROM session_part p JOIN session_message m ON m.id = p.message_id WHERE p.session_id = ? AND p.type = 'text' AND m.type = 'assistant' ORDER BY m.seq ASC, p.ordinal ASC").all(sid);
      assistantText = parts.map((r) => { try { return JSON.parse(r.data).text || ''; } catch { return ''; } }).join('\n');
    } finally { try { db.close(); } catch {} }
  } catch {}
  const quoteVerbatim = !!promiseE && assistantText.includes(promiseE.source.quote) && !!gapE && assistantText.includes(gapE.source.quote);
  need('lead.promiseGap', !!promiseE && !!gapE && promiseE.state === 'open' && gapE.state === 'open' && promiseE.source?.sessionID === sid && gapE.source?.sessionID === sid && quoteVerbatim && promiseE.owner === 'frame' && gapE.owner === 'frame' && promiseE.handed === true && gapE.handed === true, {
    promise: promiseE ? { id: promiseE.id, quote: promiseE.source.quote, owner: promiseE.owner } : null,
    gap: gapE ? { id: gapE.id, quote: gapE.source.quote, owner: gapE.owner } : null,
    quoteVerbatim,
  });

  const reportFinal = m.get(reportFirst.id);
  need('disposition.closesReport', !!reportFinal && reportFinal.state === 'closed' && reportFinal.disposition?.as === 'used' && /final answer/.test(reportFinal.disposition?.target || ''), {
    id: reportFirst.id, state: reportFinal?.state, disposition: reportFinal?.disposition, log: result.log.disposition,
  });

  // synthetic loose message + continuation + second end takeover
  let synthLoose = [];
  try {
    const db = new DatabaseSync(path.join(WORK, 'data', 'opencode', 'opencode.db'), { readOnly: true });
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      const syn = db.prepare("SELECT data FROM session_message WHERE session_id = ? AND type = 'synthetic' ORDER BY seq ASC").all(sid);
      synthLoose = syn.map((r) => { try { return JSON.parse(r.data); } catch { return {}; } }).filter((d) => d?.metadata?.frame?.kind === 'loose');
    } finally { try { db.close(); } catch {} }
  } catch {}
  const injectLog = result.log.loose.filter((e) => e.sessionID === sid);
  const takeoverLog = result.log.takeover.filter((e) => e.sessionID === sid);
  const looseIds = [demandFirst?.id, promiseE?.id, gapE?.id].filter(Boolean).sort();
  const handedIds = [...m.values()].filter((e) => e.handed === true && e.owner === 'frame').map((e) => e.id).sort();
  const sameSet = (e, ids) => JSON.stringify((e.ids || []).slice().sort()) === JSON.stringify(ids);
  // two loose sets in this run: the earlier child report alone (D-0001), then the human demand + promise + gap
  const finalInjects = injectLog.filter((e) => sameSet(e, looseIds));
  const finalTakeovers = takeoverLog.filter((e) => sameSet(e, looseIds));
  const earlierTakeovers = takeoverLog.filter((e) => sameSet(e, [reportFirst.id]));
  need('loose.injectedOnceAndContinued', finalInjects.length === 1 && finalInjects[0].count === 3 && synthLoose.length === 2 && rootCaps.length >= 2 && earlierTakeovers.length === 1, {
    injectLog: injectLog.map((e) => ({ ids: e.ids, count: e.count })), synthLooseCount: synthLoose.length, rootCaps: rootCaps.length, looseIds,
  });
  need('secondEnd.takeoverEndsTurn', finalTakeovers.length === 1 && JSON.stringify(handedIds) === JSON.stringify([reportFirst.id, ...looseIds].sort()) && earlierTakeovers.length === 1, {
    takeoverLog: takeoverLog.map((e) => ({ ids: e.ids, count: e.count })), handedIds, looseIds, synthLooseCount: synthLoose.length,
  });

  // desk: exactly one new desk per change (two changes), no unchanged desk
  const deskLogs = result.log.desk;
  const counts = rootCaps.map((c) => deskCount(c.body));
  const sigs = deskLogs.map((e) => e.sig);
  const uniqueSigs = new Set(sigs);
  const firstOne = counts.length >= 1 && counts[0] === 1;
  const grewOneAtATime = counts.every((v, i) => i === 0 || v - counts[i - 1] === 1);
  const lastEqualsPushes = counts.length >= 1 && counts[counts.length - 1] === deskLogs.length;
  need('desk.onePerChange', deskLogs.length === 3 && uniqueSigs.size === 3 && grewOneAtATime && lastEqualsPushes && counts[counts.length - 1] === 3, {
    deskLogs: deskLogs.map((e) => ({ sig: e.sig, count: e.count, ids: e.ids })), deskCountsPerRequest: counts, uniqueSigs: uniqueSigs.size,
  });

  // identical prefix of messages across captured root requests
  let prefixOk = rootCaps.length >= 2;
  let prefixDetail = null;
  for (let i = 0; i + 1 < rootCaps.length && prefixOk; i++) {
    const a = normMsgs(rootCaps[i].body), b = normMsgs(rootCaps[i + 1].body);
    if (a.length > b.length) { prefixOk = false; prefixDetail = { i, reason: 'earlier longer', a: a.length, b: b.length }; break; }
    for (let j = 0; j < a.length; j++) {
      if (JSON.stringify(a[j]) !== JSON.stringify(b[j])) { prefixOk = false; prefixDetail = { i, j, reason: 'message changed' }; break; }
    }
  }
  result.numbers.rootAllCaptured = rootCapsAll.length;
  need('prefix.identical', prefixOk, { requests: rootCaps.length, detail: prefixDetail });

  // own notes never sources; no extra entries
  const badQuotes = [...m.values()].filter((e) => /^\[frame/i.test(e.source?.quote || '') || /FRAME DESK \(replaces/.test(e.source?.quote || ''));
  need('book.noFrameSource', badQuotes.length === 0 && m.size === 4, { size: m.size, ids: [...m.keys()], badQuotes: badQuotes.map((e) => e.id) });
  const errors = pluginLog().filter((e) => e.kind === 'guard.error' || e.kind === 'duties.db.error' || e.kind === 'hook.register.error');
  need('hooks.noErrors', errors.length === 0, { errors });
} catch (e) {
  result.error = String(e?.stack || e);
  result.checks.probeError = { ok: false, detail: String(e?.message || e) };
  console.error('PROBE ERROR', result.error);
} finally {
  try { await stopServer(); } catch {}
  try { proxy.kill(); } catch {}
}

const failed = Object.entries(result.checks).filter(([, v]) => !v.ok).map(([k]) => k);
result.failed = failed;
result.pass = failed.length === 0;
fs.writeFileSync(path.join(FRAME, 'probes', 'duties-result.json'), JSON.stringify(result, null, 1));
console.log('RESULT pass=' + result.pass + ' failed=' + JSON.stringify(failed));
process.exit(result.pass ? 0 : 1);
