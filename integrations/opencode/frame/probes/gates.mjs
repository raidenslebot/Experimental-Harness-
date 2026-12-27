// Private acceptance gate for frame: isolated OpenCode data/config, local Anthropic stand-in, no API spend.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const FRAME = path.resolve(import.meta.dirname, '..');
const BASE = path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'opencode', 'frame-gates');
const WORK = path.join(BASE, 'work');
const CAP = path.join(BASE, 'capture');
const EXE = path.join(process.env.APPDATA, 'rune-opencode.stable', 'cli', '2.6.7-x64-28499b3e75ea', 'opencode-cli.exe');
const XDG = path.join(WORK, 'config');
const CFG = path.join(XDG, 'opencode');
const LOG = path.join(CFG, 'frame', 'log', 'plugin.jsonl');
const WS = path.join(WORK, 'workspace');
const PASSWORD = 'frame-gates-' + Math.random().toString(36).slice(2);
const AUTH = 'Basic ' + Buffer.from('opencode:' + PASSWORD).toString('base64');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const out = (label, value) => console.log(`${label} ${value}`);

if (!fs.existsSync(EXE)) throw new Error(`private OpenCode executable missing: ${EXE}`);
fs.rmSync(BASE, { recursive: true, force: true });
for (const d of ['config/opencode/plugins/frame', 'data', 'cache', 'state', 'appdata', 'localappdata', 'workspace/.harness']) {
  fs.mkdirSync(path.join(WORK, d), { recursive: true });
}
fs.mkdirSync(CAP, { recursive: true });
fs.writeFileSync(path.join(WS, '.harness', 'h.mjs'), "console.log('stand-in')\n");

const copyDir = (src, dst) => {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
};
copyDir(path.join(FRAME, 'core'), path.join(CFG, 'plugins', 'frame', 'core'));
copyDir(path.join(FRAME, 'server'), path.join(CFG, 'plugins', 'frame', 'server'));
fs.copyFileSync(path.join(FRAME, 'index.ts'), path.join(CFG, 'plugins', 'frame', 'index.ts'));

const portServer = net.createServer();
await new Promise((resolve, reject) => portServer.once('error', reject).listen(0, '127.0.0.1', resolve));
const PROXY_PORT = portServer.address().port;
await new Promise((resolve) => portServer.close(resolve));
const config = {
  $schema: 'https://opencode.ai/config.json',
  update: 'disable',
  model: 'anthropic/claude-opus-5-6',
  providers: {
    anthropic: {
      settings: { baseURL: `http://127.0.0.1:${PROXY_PORT}/v1`, apiKey: 'stand-in-only' },
      models: {
        'claude-opus-5-6': { name: 'Opus stand-in', settings: { cache: { ttl: '1h' } }, limit: { context: 1000000, input: 1000000, output: 128000 } },
        'claude-opus-5-6-fast': { name: 'Opus fast stand-in', limit: { context: 1000000, input: 1000000, output: 128000 } },
        'claude-opus-5-6-free': { name: 'Opus free stand-in', limit: { context: 1000000, input: 1000000, output: 128000 } },
      },
    },
  },
};
fs.writeFileSync(path.join(CFG, 'opencode.jsonc'), JSON.stringify(config, null, 2) + '\n');

const proxy = spawn(process.execPath, [path.join(FRAME, 'probes', 'proxy.mjs'), String(PROXY_PORT), CAP], {
  stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
});
await new Promise((resolve, reject) => {
  let data = '';
  const timeout = setTimeout(() => reject(new Error('stand-in proxy ready timeout')), 15000);
  proxy.stdout.on('data', (c) => {
    data += c.toString();
    if (data.includes('PROXY_READY')) { clearTimeout(timeout); resolve(); }
  });
  proxy.once('exit', (code) => reject(new Error(`stand-in proxy exit ${code}`)));
});

const env = {
  ...process.env,
  OPENCODE_PASSWORD: PASSWORD,
  XDG_CONFIG_HOME: XDG,
  XDG_DATA_HOME: path.join(WORK, 'data'),
  XDG_CACHE_HOME: path.join(WORK, 'cache'),
  XDG_STATE_HOME: path.join(WORK, 'state'),
  APPDATA: path.join(WORK, 'appdata'),
  LOCALAPPDATA: path.join(WORK, 'localappdata'),
  OPENCODE_DISABLE_CLAUDE_CODE: '1',
  OPENCODE_CLIENT: 'frame-gates',
};
let server = null, url = '';
const startServer = ({ cwd = WS, serverEnv = env, stderr = path.join(BASE, 'server.stderr.log') } = {}) => new Promise((resolve, reject) => {
  server = spawn(EXE, ['serve', '--stdio', '--port', '0'], {
    cwd, env: serverEnv, stdio: ['pipe', 'pipe', fs.openSync(stderr, 'a')], windowsHide: true,
  });
  try { os.setPriority(server.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  let line = '';
  const timeout = setTimeout(() => reject(new Error('OpenCode private server ready timeout')), 60000);
  server.stdout.on('data', (c) => {
    line += c.toString();
    if (!line.includes('\n')) return;
    clearTimeout(timeout);
    try { url = JSON.parse(line.split(/\r?\n/)[0]).url; resolve(); }
    catch (e) { reject(new Error(`bad private server ready line: ${line.slice(0, 200)} ${e}`)); }
  });
  server.once('exit', (code) => reject(new Error(`private server exit ${code}`)));
});
const stopServer = async () => {
  if (!server) return;
  try { server.stdin.end(); } catch {}
  await sleep(300);
  try { server.kill(); } catch {}
  await sleep(300);
  server = null;
};
const api = async (method, endpoint, body, timeout = 120000) => {
  const response = await fetch(url + endpoint, {
    method,
    headers: { authorization: AUTH, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${endpoint} -> ${response.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : undefined;
};
const captures = () => fs.readdirSync(CAP).filter((f) => /^\d+\.json$/.test(f)).sort();
const readCapture = (f) => JSON.parse(fs.readFileSync(path.join(CAP, f), 'utf8'));
const logs = () => {
  try { return fs.readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean).map((x) => JSON.parse(x)); }
  catch { return []; }
};
const prompt = async (sid, text) => {
  const n = captures().length;
  await api('POST', `/api/session/${sid}/prompt`, { text });
  await api('POST', `/api/experimental/session/${sid}/wait`, undefined);
  await sleep(400);
  return captures().slice(n).map(readCapture);
};
const newSession = async (id = 'claude-opus-5-6') => {
  const created = await api('POST', '/api/session', {
    title: 'frame acceptance gate',
    agent: 'build',
    model: { providerID: 'anthropic', id, ...(id === 'claude-opus-5-6' ? { variant: 'xhigh' } : {}) },
  });
  return (created?.data ?? created).id;
};
const asText = (m) => (Array.isArray(m?.content) ? m.content : []).filter((p) => p?.type === 'text').map((p) => p.text).join('\n');
const mainReq = (items) => items.filter((c) => Array.isArray(c.body?.tools) && c.body.tools.length);
const configFor = (configDir, withPlugin) => {
  fs.mkdirSync(configDir, { recursive: true });
  if (withPlugin) {
    copyDir(path.join(FRAME, 'core'), path.join(configDir, 'plugins', 'frame', 'core'));
    copyDir(path.join(FRAME, 'server'), path.join(configDir, 'plugins', 'frame', 'server'));
    fs.copyFileSync(path.join(FRAME, 'index.ts'), path.join(configDir, 'plugins', 'frame', 'index.ts'));
  }
  fs.writeFileSync(path.join(configDir, 'opencode.jsonc'), JSON.stringify(config, null, 2) + '\n');
};
const readLog = (file) => {
  try { return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((x) => JSON.parse(x)); }
  catch { return []; }
};
const createEnv = (root, configDir) => ({
  ...env,
  XDG_CONFIG_HOME: configDir,
  XDG_DATA_HOME: path.join(root, 'data'),
  XDG_CACHE_HOME: path.join(root, 'cache'),
  XDG_STATE_HOME: path.join(root, 'state'),
  APPDATA: path.join(root, 'appdata'),
  LOCALAPPDATA: path.join(root, 'localappdata'),
});
const oneConfig = (baseDir, plugin) => configFor(path.join(baseDir, 'config', 'opencode'), plugin);

let failure = null;
try {
  await startServer();
  await api('GET', '/api/session');
  const sid = await newSession();
  const first = await prompt(sid, 'First private gate request.');
  const second = await prompt(sid, 'Second private gate request.');
  const request = mainReq(second).at(-1)?.body;
  const desks = (request?.messages ?? []).flatMap((m, i) => asText(m).startsWith('FRAME DESK (current:') ? [i] : []);
  const looseNotes = (request?.messages ?? []).filter((m) => /^\[frame\] loose/i.test(asText(m)));
  const earlierDesk = desks.length === 1 && desks[0] === request.messages.length - 1;
  const looseLog = logs().filter((e) => e.kind === 'duties.loose.inject');
  const takeover = logs().filter((e) => e.kind === 'duties.takeover');
  const ok = first.length > 0 && second.length > 0 && earlierDesk && looseNotes.length === 0 && looseLog.length === 0 && takeover.length > 0;
  out('GATE1', JSON.stringify({ pass: ok, oneDeskAtEnd: earlierDesk, looseNotes: looseNotes.length, syntheticLoose: looseLog.length, takeovers: takeover.length }));
  if (!ok) failure = 'point 1 failed';

  // Prepare one warm, ~550k-atom conversation in an isolated stand-in database, then replay the
  // exact same next prompt against identical DB copies with and without the plugin.
  await stopServer();
  const warm = path.join(BASE, 'warm');
  const seedRoot = path.join(warm, 'seed');
  const plainRoot = path.join(warm, 'plain');
  const framedRoot = path.join(warm, 'framed');
  const warmWS = path.join(warm, 'workspace');
  fs.mkdirSync(path.join(warmWS, '.harness'), { recursive: true });
  fs.writeFileSync(path.join(warmWS, '.harness', 'h.mjs'), "console.log('stand-in')\n");
  oneConfig(seedRoot, false);
  await startServer({ cwd: warmWS, serverEnv: createEnv(seedRoot, path.join(seedRoot, 'config')), stderr: path.join(warm, 'seed.stderr.log') });
  await api('GET', '/api/session');
  const warmSID = await newSession();
  await prompt(warmSID, 'Warm the stand-in conversation.');
  await stopServer();

  const dbSeed = path.join(seedRoot, 'data', 'opencode', 'opencode.db');
  const db = new DatabaseSync(dbSeed);
  const atoms = 550000;
  const huge = Array(atoms).fill('x').join(' ');
  const current = db.prepare('SELECT MAX(seq) AS seq FROM session_message WHERE session_id = ?').get(warmSID);
  const seq = Number(current?.seq || 0) + 1;
  const now = Date.now();
  db.prepare('INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('msg_frame_gate_550k', warmSID, 'user', seq, now, now, JSON.stringify({ time: { created: now }, text: huge }));
  db.prepare('UPDATE session_v2 SET time_updated = ? WHERE id = ?').run(now, warmSID);
  db.close();
  for (const root of [plainRoot, framedRoot]) {
    fs.mkdirSync(path.join(root, 'data', 'opencode'), { recursive: true });
    fs.copyFileSync(dbSeed, path.join(root, 'data', 'opencode', 'opencode.db'));
  }
  oneConfig(plainRoot, false);
  oneConfig(framedRoot, true);

  await startServer({ cwd: warmWS, serverEnv: createEnv(plainRoot, path.join(plainRoot, 'config')), stderr: path.join(warm, 'plain.stderr.log') });
  await api('GET', '/api/session');
  const plainCapture = await prompt(warmSID, '[frame-probe] same next request.');
  const plainBody = mainReq(plainCapture).at(-1)?.body;
  await stopServer();
  await startServer({ cwd: warmWS, serverEnv: createEnv(framedRoot, path.join(framedRoot, 'config')), stderr: path.join(warm, 'framed.stderr.log') });
  await api('GET', '/api/session');
  const framedCapture = await prompt(warmSID, '[frame-probe] same next request.');
  const framedBody = mainReq(framedCapture).at(-1)?.body;
  const framedLog = readLog(path.join(framedRoot, 'config', 'opencode', 'frame', 'log', 'plugin.jsonl'));
  const warmSnapshot = framedLog.find((e) => e.kind === 'freeze.snapshot' && e.sessionID === warmSID);
  const same = !!plainBody && !!framedBody &&
    JSON.stringify(plainBody.system) === JSON.stringify(framedBody.system) &&
    JSON.stringify(plainBody.tools) === JSON.stringify(framedBody.tools) &&
    JSON.stringify(plainBody.messages) === JSON.stringify(framedBody.messages);
  const giantMessage = framedBody?.messages?.find((m) => asText(m).split(/\s+/).length === atoms);
  const warmOK = same && warmSnapshot?.warm === true && !!giantMessage && !framedBody.tools.some((t) => t.name === 'h');
  out('GATE2', JSON.stringify({
    pass: warmOK,
    generatedAtoms: atoms,
    bytes: Buffer.byteLength(huge),
    systemSame: !!plainBody && JSON.stringify(plainBody.system) === JSON.stringify(framedBody?.system),
    toolsSame: !!plainBody && JSON.stringify(plainBody.tools) === JSON.stringify(framedBody?.tools),
    earlierMessagesSame: same,
    warmSnapshot: warmSnapshot?.warm ?? null,
    ownToolAbsent: !!framedBody && !framedBody.tools.some((t) => t.name === 'h'),
  }));
  if (!warmOK) failure ||= 'point 2 failed';
  await stopServer();
} catch (e) {
  failure = String(e?.stack || e);
} finally {
  await stopServer();
  try { proxy.kill(); } catch {}
}
if (failure) {
  console.error('GATE_ERROR ' + failure);
  process.exitCode = 1;
}
