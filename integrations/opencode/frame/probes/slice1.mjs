// Slice 1 private-server proof: freeze (warm-load complete plugin, agent edit, restart), ttl kept, digest savings,
// B6, B2/B3, state root. Own XDG dirs under Temp/opencode/frame-test/slice1, own port, low priority, stopped at end.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import crypto from 'node:crypto';

const FRAME = path.resolve(import.meta.dirname, '..');
const BASE = path.join(os.tmpdir(), 'opencode', 'frame-test', 'slice1');
const WORK = path.join(BASE, 'work');
const CAP = path.join(BASE, 'capture');
const PORT = 47931;
const EXE = path.join(process.env.APPDATA, 'rune-opencode.stable', 'cli', '2.6.7-x64-28499b3e75ea', 'opencode-cli.exe');
const LIVE_CFG = path.join(os.homedir(), '.config', 'opencode');
const PASSWORD = 'frame-slice1-' + Math.random().toString(36).slice(2);
const AUTH = 'Basic ' + Buffer.from('opencode:' + PASSWORD).toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

const CONFIG_DIR = path.join(WORK, 'config', 'opencode');
const CONFIG_FILE = path.join(CONFIG_DIR, 'opencode.jsonc');
const AGENTS_DIR = path.join(CONFIG_DIR, 'agents');
const COMMANDS_DIR = path.join(CONFIG_DIR, 'commands');
const PLUGINS_DIR = path.join(CONFIG_DIR, 'plugins');
const USER_DIR = path.join(CONFIG_DIR, 'frame');
const PLUGIN_LOG = path.join(USER_DIR, 'log', 'plugin.jsonl');
const WS = path.join(WORK, 'workspace');
const FRAME_TEST = path.join(BASE, 'seed');

fs.rmSync(BASE, { recursive: true, force: true });
for (const d of ['config/opencode/agents', 'config/opencode/commands', 'config/opencode/plugins', 'data', 'cache', 'state', 'appdata', 'localappdata', 'workspace/.harness/state']) fs.mkdirSync(path.join(WORK, d), { recursive: true });
fs.mkdirSync(CAP, { recursive: true });
const copyDir = (src, dst, filter = () => true) => {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (!filter(s, e)) continue;
    if (fs.statSync(s).isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyDir(s, d, filter); }
    else fs.copyFileSync(s, d);
  }
};
copyDir(path.join(LIVE_CFG, 'agents'), AGENTS_DIR);
copyDir(path.join(LIVE_CFG, 'commands'), COMMANDS_DIR);
if (fs.existsSync(path.join(LIVE_CFG, 'AGENTS.md'))) fs.copyFileSync(path.join(LIVE_CFG, 'AGENTS.md'), path.join(CONFIG_DIR, 'AGENTS.md'));
fs.writeFileSync(path.join(WS, '.harness', 'h.mjs'), "console.log('h-stub ' + process.argv.slice(2).join(' '))\n");
const BIG = 'secret sk-ant-PROBEKEY1234567890\n' + 'y'.repeat(40000) + '\n';
fs.writeFileSync(path.join(WS, 'big.txt'), BIG);
fs.writeFileSync(path.join(WS, 'hello.txt'), 'hello frame\n');
spawnSync('git', ['init'], { cwd: WS, windowsHide: true });
spawnSync('git', ['-c', 'user.email=probe@local', '-c', 'user.name=probe', 'add', '-A'], { cwd: WS, windowsHide: true });
spawnSync('git', ['-c', 'user.email=probe@local', '-c', 'user.name=probe', 'commit', '-m', 'seed'], { cwd: WS, windowsHide: true });

const baseCfg = {
  $schema: 'https://opencode.ai/config.json',
  model: 'deepseek/deepseek-flash',
  update: 'disable',
  compaction: { auto: true, buffer: '40%', keep: { tokens: 24000 } },
  agents: { title: { model: 'deepseek/deepseek-flash#low' }, explore: { model: 'deepseek/deepseek-flash#high' }, general: { model: 'deepseek/deepseek-flash#high' } },
  providers: {
    deepseek: { settings: { apiKey: 'sk-dummy-no-spend' } },
    anthropic: {
      settings: { baseURL: `http://127.0.0.1:${PORT}/v1`, apiKey: 'proxy-dummy-key' },
      models: {
        'claude-opus-5-6': { settings: { cache: { ttl: '1h' } }, limit: { context: 1000000, input: 1000000, output: 128000 } },
        'claude-sonnet-5-6': { settings: { cache: { ttl: '1h' } }, limit: { context: 1000000, input: 1000000, output: 128000 } },
        'claude-haiku-5-5': { limit: { context: 1000000, input: 1000000, output: 128000 } },
      },
    },
  },
};
const writeConfig = () => fs.writeFileSync(CONFIG_FILE, JSON.stringify(baseCfg, null, 2) + '\n');
writeConfig();

const proxy = spawn(process.execPath, [path.join(FRAME, 'probes', 'proxy.mjs'), String(PORT), CAP], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
await new Promise((resolve, reject) => { let b = ''; proxy.stdout.on('data', (c) => { b += c; if (b.includes('PROXY_READY')) resolve(); }); proxy.on('exit', (c) => reject(new Error('proxy exited ' + c))); });

const env = { ...process.env, OPENCODE_PASSWORD: PASSWORD, XDG_CONFIG_HOME: path.join(WORK, 'config'), XDG_DATA_HOME: path.join(WORK, 'data'), XDG_CACHE_HOME: path.join(WORK, 'cache'), XDG_STATE_HOME: path.join(WORK, 'state'), APPDATA: path.join(WORK, 'appdata'), LOCALAPPDATA: path.join(WORK, 'localappdata'), OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_CLIENT: 'frame-slice1' };
let child = null, url = null;
function startServer() {
  return new Promise((resolve, reject) => {
    child = spawn(EXE, ['serve', '--stdio', '--port', '0'], { cwd: WS, env, stdio: ['pipe', 'pipe', fs.openSync(path.join(BASE, 'server.stderr.log'), 'a')], windowsHide: true });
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

async function prompt(sid, text, { timeout = 120000 } = {}) {
  const c0 = capFiles().length;
  await api('POST', `/api/session/${sid}/prompt`, { text });
  await api('POST', `/api/experimental/session/${sid}/wait`, undefined, timeout);
  await sleep(250);
  const files = capFiles().slice(c0);
  return files.map((f) => ({ file: f, ...readCap(f) }));
}
const shape = (body) => JSON.stringify({ model: body?.model, max_tokens: body?.max_tokens, thinking: body?.thinking, output_config: body?.output_config, tools: body?.tools, system: body?.system });
const mainReq = (caps) => caps.filter((c) => Array.isArray(c.body?.tools) && c.body.tools.length > 0);
const blocks = (c) => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []);
function toolResults(body) {
  const out = [];
  for (const m of body?.messages || []) for (const b of blocks(m?.content)) if (b && b.type === 'tool_result') {
    let t = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => (x?.type === 'text' ? x.text : '')).join('\n') : JSON.stringify(b.content ?? '');
    out.push({ id: b.tool_use_id, is_error: !!b.is_error, text: String(t) });
  }
  return out;
}
// The newest tool_result in the conversation (ignores older results carried in history/summary).
function lastToolResult(caps) {
  let found = null;
  for (const c of caps) for (const r of toolResults(c.body)) found = r;
  return found;
}

const result = { t: new Date().toISOString(), checks: {}, shapes: {}, numbers: {}, log: {} };
const need = (name, ok, detail) => { result.checks[name] = { ok: !!ok, ...(detail ? { detail } : {}) }; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + JSON.stringify(detail).slice(0, 240) : '')); };

try {
  await startServer();
  await api('GET', '/api/session');
  const created = await api('POST', '/api/session', { title: 'freeze probe', agent: 'build', model: { providerID: 'anthropic', id: 'claude-opus-5-6', variant: 'xhigh' } });
  const sid = (created?.data ?? created).id;
  result.sid = sid;
  // 1. conversation WITHOUT plugin
  const c1 = await prompt(sid, 'Reply with OK.');
  const m1 = mainReq(c1);
  if (!m1.length) throw new Error('no main request captured before plugin');
  const R1 = m1[m1.length - 1].body;
  const h1 = sha(shape(R1));
  result.shapes.R1_no_plugin = h1;
  result.numbers.R1_tools = R1.tools.map((t) => t.name);
  result.numbers.R1_system = R1.system.map((s) => String(s.text || '').length);

  // 2. load the COMPLETE plugin (with own `h` tool) into the running server / warm conversation
  copyDir(path.join(FRAME, 'core'), path.join(PLUGINS_DIR, 'frame', 'core'));
  copyDir(path.join(FRAME, 'server'), path.join(PLUGINS_DIR, 'frame', 'server'));
  fs.copyFileSync(path.join(FRAME, 'index.ts'), path.join(PLUGINS_DIR, 'frame', 'index.ts'));
  let setup = await waitLog((e) => e.kind === 'setup', 12000);
  if (!setup) { try { await api('POST', '/api/location/reload', {}); } catch {} setup = await waitLog((e) => e.kind === 'setup', 12000); }
  need('plugin.loaded', !!setup, setup ? { location: setup.location, mainRoot: setup.mainRoot, timerLock: setup.timerLock } : { error: 'no setup log' });
  if (!setup) throw new Error('plugin did not load');

  const c2 = await prompt(sid, 'Reply with OK again.');
  const m2 = mainReq(c2);
  if (!m2.length) throw new Error('no main request captured after plugin load');
  const R2 = m2[m2.length - 1].body;
  result.shapes.R2_after_plugin_load = sha(shape(R2));
  const snap1 = pluginLog().find((e) => e.kind === 'freeze.snapshot' && e.sessionID === sid);
  need('warmLoad.identical', sha(shape(R2)) === h1 && !R2.tools.some((t) => t.name === 'h'), { shape: result.shapes.R2_after_plugin_load, snap: snap1, tools: R2.tools.map((t) => t.name) });
  result.log.warmLoad = { snapshot: snap1 };

  // 3. edit an agent file (changes subagent tool description) -> request stays byte-identical
  fs.writeFileSync(path.join(AGENTS_DIR, 'newbie.md'), ['---', 'description: Newbie probe subagent for freeze test.', 'mode: subagent', 'model: deepseek/deepseek-flash#low', '---', 'Reply OK.', ''].join('\n'));
  await sleep(1800);
  const c3 = await prompt(sid, 'Reply with OK three.');
  const m3 = mainReq(c3);
  const R3 = m3[m3.length - 1].body;
  result.shapes.R3_after_agent_edit = sha(shape(R3));
  need('agentEdit.identical', sha(shape(R3)) === h1, { shape: result.shapes.R3_after_agent_edit });

  // 4. restart the server -> plugin loads beginnings from disk; request stays byte-identical
  await stopServer();
  await startServer();
  await api('GET', '/api/session');
  const c4 = await prompt(sid, 'Reply with OK after restart.');
  const m4 = mainReq(c4);
  const R4 = m4[m4.length - 1].body;
  result.shapes.R4_after_restart = sha(shape(R4));
  need('restart.identical', sha(shape(R4)) === h1, { shape: result.shapes.R4_after_restart, toolNames: R4.tools.map((t) => t.name) });

  // 5. ttl kept from the first request when config changes mid-session
  baseCfg.providers.anthropic.models['claude-opus-5-6'].settings.cache.ttl = '5m';
  writeConfig();
  await sleep(2200);
  const c5 = await prompt(sid, 'Reply with OK after ttl change.');
  const m5 = mainReq(c5);
  const R5 = m5[m5.length - 1].body;
  result.shapes.R5_after_ttl_change = sha(shape(R5));
  const ttlOf = (body) => {
    const out = new Set();
    for (const arr of [body.system, body.tools, body.messages]) for (const it of arr || []) {
      if (it?.cache_control) out.add(it.cache_control.ttl ?? 'none');
      if (Array.isArray(it?.content)) for (const p of it.content) if (p?.cache_control) out.add(p.cache_control.ttl ?? 'none');
    }
    return [...out].sort();
  };
  const rewrite = pluginLog().filter((e) => e.kind === 'ttl.rewrite').at(-1);
  need('ttl.kept', sha(shape(R5)) === h1 && ttlOf(R5).join(',') === '1h', { shape: result.shapes.R5_after_ttl_change, ttls: ttlOf(R5), rewrite });
  need('ttl.rewriteLogged', !!rewrite && rewrite.to === '1h', rewrite || { error: 'no ttl.rewrite log' });
  result.log.ttl = { frozen: pluginLog().find((e) => e.kind === 'ttl.frozen'), lastRewrite: rewrite, failed: pluginLog().filter((e) => e.kind === 'ttl.failed').slice(-2) };
  // restore 1h for later captures
  baseCfg.providers.anthropic.models['claude-opus-5-6'].settings.cache.ttl = '1h';
  writeConfig();

  // 6. digest (Claude, read + shell) measured on captured requests
  const c6 = await prompt(sid, 'READ_BIG_FILE please');
  const tr1 = c6.flatMap((c) => toolResults(c.body));
  const dig1 = lastToolResult(c6);
  const outDir = path.join(WS, '.harness', 'state', 'out');
  const outFiles = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
  const outText = outFiles.length ? fs.readFileSync(path.join(outDir, outFiles.find((f) => fs.readFileSync(path.join(outDir, f), 'utf8').includes('yyyy'))) || outFiles[0], 'utf8') : '';
  const appliedRead = pluginLog().find((e) => e.kind === 'digest.applied' && e.tool === 'read');
  const origTokens = Math.ceil(BIG.length / 4);
  const digestTokens = dig1 ? Math.ceil(dig1.text.length / 4) : null;
  const savedTokens = dig1 ? origTokens - digestTokens : 0;
  need('digest.read', !!dig1 && dig1.text.includes('[frame digest') && !tr1.some((r) => r.text.includes('y'.repeat(1000))) && outText.length > 39000, {
    origTokens, digestTokens, savedTokens, savedUsdAtOpusInputPerStep: +(savedTokens / 1e6 * 4).toFixed(5),
    footer: dig1 ? dig1.text.split('\n').slice(-1)[0] : null, outFiles: outFiles.length, outFileLen: outText.length,
  });
  need('digest.redactedBeforeWrite', outText.length > 39000 && !outText.includes('PROBEKEY1234567890') && outText.includes('[key]'), { outFileLen: outText.length, hasKey: outText.includes('PROBEKEY1234567890'), hasRedacted: outText.includes('[key]') });
  result.numbers.digestRead = { origTokens, digestTokens, savedTokens, savedUsdAtOpusInputPerStep: +(savedTokens / 1e6 * 4).toFixed(5) };

  const c7 = await prompt(sid, 'RUN_SHELL_BIG please');
  const tr7 = c7.flatMap((c) => toolResults(c.body));
  const digShell = lastToolResult(c7);
  need('digest.shell', !!digShell && digShell.text.includes('[frame digest shell') && !tr7.some((r) => r.text.includes('y'.repeat(1000))), { digestTokens: digShell ? Math.ceil(digShell.text.length / 4) : null, footer: digShell ? digShell.text.split('\n').slice(-1)[0] : null });

  // 7. reread unchanged -> pointer; cleared at compaction -> digest again
  const c8 = await prompt(sid, 'READ_BIG_FILE again');
  const ptr = lastToolResult(c8);
  need('pointer.unchangedRead', !!ptr && ptr.text.includes('[frame pointer]'), { pointer: ptr ? ptr.text.slice(0, 160) : null });
  try {
    await api('POST', `/api/session/${sid}/compact`, {});
    await sleep(600);
    await api('POST', `/api/experimental/session/${sid}/wait`, undefined, 120000);
    await sleep(400);
    const c9 = await prompt(sid, 'READ_BIG_FILE after compact');
    const tr9 = lastToolResult(c9);
    const ptrAfter = !!tr9 && tr9.text.includes('[frame pointer]');
    const digAgain = !!tr9 && tr9.text.includes('[frame digest');
    need('pointer.clearedAtCompaction', !ptrAfter && digAgain, { pointerAfter: ptrAfter, digestAgain: digAgain, tail: tr9 ? tr9.text.slice(0, 120) : null });
  } catch (e) { need('pointer.clearedAtCompaction', false, { error: String(e?.message || e) }); }

  // 8. B3 key refusal (live)
  const c10 = await prompt(sid, 'READ_KEY please');
  const refusal = lastToolResult(c10);
  const b3log = pluginLog().find((e) => e.kind === 'b3.refuse');
  need('b3.keyRefused', !!b3log && !!refusal && refusal.text.includes('keys-guard'), { log: b3log, refusal: refusal ? refusal.text.slice(0, 200) : null });

  // 9. B6 judge starts small (new judge session, first request trimmed then frozen)
  const jcreated = await api('POST', '/api/session', { title: 'judge probe', agent: 'judge', model: { providerID: 'anthropic', id: 'claude-opus-5-6', variant: 'high' } });
  const jsid = (jcreated?.data ?? jcreated).id;
  const cj = await prompt(jsid, 'Reply with OK.');
  const mj = mainReq(cj);
  const RJ = mj[mj.length - 1].body;
  const jtools = RJ.tools.map((t) => t.name);
  const jSystem = RJ.system.map((s) => String(s.text || '')).join('\n');
  const b6 = pluginLog().find((e) => e.kind === 'b6.trim' && e.sessionID === jsid);
  const roleKept = jSystem.includes('Somebody on a far cheaper model');
  need('b6.judge', jtools.every((n) => ['read', 'grep', 'glob'].includes(n)) && jtools.length > 0 && roleKept && !!b6, {
    tools: jtools, rolePromptKept: roleKept, measure: b6 ? { beforeTokens: b6.beforeEstTokens, afterTokens: b6.afterEstTokens, removedTools: b6.removedTools, removedChars: b6.removedChars } : null,
  });
  result.numbers.b6JudgeSavedEstTokens = b6 ? b6.beforeEstTokens - b6.afterEstTokens : null;

  // 10. B2 subagent refusal (live): worker subagent named on Claude Opus -> refused with one sentence, no call made
  await api('POST', `/api/session/${sid}/prompt`, { text: 'B2_SUBAGENT now' });
  await sleep(3500);
  const b2 = pluginLog().find((e) => e.kind === 'b2.refuse' && /may not run on anthropic\/claude-opus-5-6/.test(e.reason || ''));
  need('b2.refused', !!b2 && !pluginLog().some((e) => e.kind === 'b2.rewrite' && e.agent === 'worker'), { log: b2 || { error: 'no b2.refuse log' } });
  result.log.b2 = b2;

  // 11. state root + timer lock
  const lockOk = fs.existsSync(path.join(USER_DIR, 'timer.lock'));
  need('state.rootAndLock', outDir.startsWith(path.join(WS, '.harness', 'state')) && lockOk, { outDir, lockFile: path.join(USER_DIR, 'timer.lock'), lockExists: lockOk, mainRoot: setup.mainRoot });
} catch (e) {
  result.error = String(e?.stack || e);
  result.checks.probeError = { ok: false, detail: String(e?.message || e) };
  console.error('PROBE ERROR', result.error);
} finally {
  try { await stopServer(); } catch {}
  try { proxy.kill(); } catch {}
}

const required = Object.entries(result.checks).filter(([, v]) => !v.ok).map(([k]) => k);
result.failed = required;
result.pass = required.length === 0;
fs.writeFileSync(path.join(FRAME, 'probes', 'slice1-result.json'), JSON.stringify(result, null, 1));
console.log('RESULT pass=' + result.pass + ' failed=' + JSON.stringify(required));
process.exit(result.pass ? 0 : 1);
