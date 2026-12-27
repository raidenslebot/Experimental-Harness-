// Puts the harness into a project, makes it ready, and checks that all of it works.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, PROJECT_FILE } from '../core/config.mjs';
import { accepted, exportHarness, tryGit } from '../core/git.mjs';
import { events, tail } from '../core/transcript.mjs';
import { APP, cost, HOME, isInside, LEDGER, plural, Problem, read, readJson, readLines, ROOT, sha, STATE, write, writeJson } from '../core/util.mjs';
import { current, inherit, inherited, undecided } from '../core/values.mjs';
import { condensingWarnings } from '../lead/condensing.mjs';
import { transcriptDirs, transcripts } from '../lead/meter.mjs';
import { reachedBy } from '../prove/reach.mjs';
import { tight } from '../prove/space.mjs';
import { behind } from './behind.mjs';
import { generate, isOurs, LIGHT_OFF, leftAlone, SETTINGS } from './host.mjs';
import { lint } from './lint.mjs';
import { publish, renewed } from './live.mjs';
import { common, hashAll, sharedFiles, takeOut, upstream } from './sync.mjs';

// What a project looks like from its files: the commands that count as checking the work, and what tells about its goals.
export function inspect(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f)), checks = [], pkg = readJson(path.join(dir, 'package.json'), null), names = fs.readdirSync(dir);
  for (const s of Object.keys(pkg?.scripts || {})) if (/test|lint|check|build|type/i.test(s)) checks.push(`npm run ${s}`);
  if (names.some((n) => /\.(?:sln|csproj)$/i.test(n))) checks.push('dotnet build', 'dotnet test');
  for (const [f, c] of [['Cargo.toml', ['cargo check', 'cargo test']], ['go.mod', ['go vet ./...', 'go test ./...']], ['pyproject.toml', ['pytest']], ['pytest.ini', ['pytest']], ['Makefile', ['make']], ['build.gradle', ['gradle build']], ['pom.xml', ['mvn test']]]) if (has(f)) checks.push(...c);
  return { checks, git: has('.git'), docs: names.filter((n) => /^(?:readme|claude|agents|contributing|design|goals?|spec|todo|next)\b.*\.(?:md|txt)$/i.test(n)) };
}
const projectFile = (dir, name, extra = {}) => { const seen = inspect(dir); return { name: path.basename(dir), harness: name, goals: '', ...extra, ...(seen.checks.length ? { verify: seen.checks.map((c) => `\\b${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`) } : {}) }; };

// Makes the folder it lies in ready. Safe to repeat: nothing that was learned or decided is touched.
export async function setup() {
  const out = [];
  if (!fs.existsSync(PROJECT_FILE)) { writeJson(PROJECT_FILE, projectFile(ROOT, 'Agnostic Harness')); out.push('project.json written.'); }
  if (!config().agnostic) { const v = publish(ROOT); if (v) out.push(`Version ${v} runs.`); }
  out.push(generate());
  if (!fs.existsSync(path.join(STATE, 'index.db'))) { const { buildIndex } = await import('../know/index.mjs'), r = await buildIndex({ full: true }); out.push(`Index: ${plural(r.files, 'file')}, ${plural(r.symbols, 'declaration')}.`); }
  out.push(doctor());
  return out.join('\n');
}
export function install(target, { name, private: secret, force, library: withLibrary } = {}) {
  if (!target) throw new Problem('Write: h install "<project folder>" --name "<Project> Harness"');
  const dir = path.resolve(target);
  if (!fs.existsSync(dir)) throw new Problem(`${dir} does not exist.`);
  if (isInside(dir, ROOT)) throw new Problem('That is this harness\'s own folder.');
  const there = path.join(dir, '.harness'), again = fs.existsSync(path.join(there, 'project.json')), clash = [];
  // What a project gets is the version that passed the gate, not files that somebody is still working on.
  const commit = accepted(ROOT), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-install-'));
  const from = commit && tryGit(ROOT, ['cat-file', '-e', `${commit}:.harness/h.mjs`]) !== null ? exportHarness(ROOT, commit, temp) : HOME, files = sharedFiles(from), before = readJson(path.join(there, 'base.json'), { files: {} }), base = before.files;
  for (const f of files) {
    const to = path.join(there, f), content = fs.readFileSync(path.join(from, f));
    // What the project improved itself goes to the Agnostic Harness first (h sync) and is not overwritten here.
    if (fs.existsSync(to) && !force && again && base[f] && hashAll(there, [f])[f] !== base[f] && sha(fs.readFileSync(to)) !== sha(content)) { clash.push(f); continue; }
    write(to, content);
  }
  // Files of an earlier version that no longer exist go, unless the project changed them.
  const old = Object.keys(base).filter((f) => !files.includes(f) && fs.existsSync(path.join(there, f)) && hashAll(there, [f])[f] === base[f]);
  for (const f of old) takeOut(there, f);
  if (withLibrary && fs.existsSync(path.join(HOME, 'library'))) fs.cpSync(path.join(HOME, 'library'), path.join(there, 'library'), { recursive: true });
  const seen = inspect(dir);
  if (!again) {
    writeJson(path.join(there, 'project.json'), projectFile(dir, name && name !== true ? name : `${path.basename(dir)} Harness`, { agnostic: ROOT.replaceAll('\\', '/'), privateTerms: secret && secret !== true ? [].concat(secret) : [] }));
    write(path.join(there, 'ledger', 'NOW.md'), 'The harness was just put into this project and does not fit it yet. Next: the skill tailor.\n');
  }
  // What was decided here is where the new project starts. Its own tier 1 judges it again.
  const values = inherit(readLines(path.join(LEDGER, 'values.jsonl')), path.join(there, 'ledger', 'values.jsonl'));
  writeJson(path.join(there, 'base.json'), common(before, commit || '', hashAll(from, files.filter((f) => !clash.includes(f))), clash));
  fs.rmSync(temp, { recursive: true, force: true });
  if (again) renewed(there);
  return [`${again ? 'Updated' : 'Installed'} in ${dir}: ${plural(files.length - clash.length, 'file')}${old.length ? `, ${old.length} old ones taken out` : ''}.`, values.length ? `${plural(values.length, 'value')} taken over as a start.` : '', clash.length ? `Improved there and left alone: ${clash.join(', ')}. h sync in that project brings both together.` : '', seen.git ? '' : 'The folder is not a git repository. Snapshots and attempts need one: git init', seen.docs.length ? `Read these for the goals: ${seen.docs.join(', ')}` : '', `Next, in that folder: node .harness/h.mjs setup, then open it in the app. A conversation that is open already has to be opened again once.`].filter(Boolean).join('\n');
}
// The app's version, as the newest record it wrote has it.
function appVersion() {
  const [f] = transcriptDirs().flatMap((d) => [...transcripts(d)]).map((file) => ({ file, ...fs.statSync(file) })).sort((a, b) => b.mtimeMs - a.mtimeMs);
  return f ? tail(f.file, 65536).map((l) => /"version":"([\d.]+)"/.exec(l)?.[1]).findLast(Boolean) || '' : '';
}
// Checks the installation and says what to do about each finding.
export function doctor() {
  const out = [...[reachedBy(ROOT), tight(), behind()].filter(Boolean)], ok = [], [major, minor] = process.versions.node.split('.').map(Number), fit = major > 22 || (major === 22 && minor >= 13);
  (fit ? ok : out).push(`Node.js ${process.versions.node}${fit ? '' : ' is too old: 22.13 or later is needed'}`);
  const s = readJson(SETTINGS, {}), missing = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Stop'].filter((e) => !(s.hooks?.[e] || []).some((g) => (g.hooks || []).some(isOurs)));
  if (missing.length) out.push(`Not wired in .claude/settings.json: ${missing.join(', ')}. Run: h repair`); else ok.push('events are wired');
  if (!readJson(path.join(ROOT, '.mcp.json'), {}).mcpServers?.h) out.push('The running process is not in .mcp.json. Run: h repair');
  if (leftAlone().length) out.push(`The project has its own ${leftAlone().join(', ')}, so the harness's part of that name is missing. Rename the project's one, then: h repair`);
  const beat = readJson(path.join(STATE, 'serve.json'), null), force = readJson(path.join(STATE, 'force.json'), null);
  if (beat) ok.push(`the running process answered last at ${beat.at}`); else out.push('The running process has not been seen yet. It starts when this folder is opened in the app (an open conversation has to be opened again once).');
  if (force) ok.push(`the force is loaded inside the app (last ${new Date(force.at).toISOString().slice(0, 19)}Z)`); else out.push('The force has not been loaded inside the app yet. Until then the same rules hold through the events.');
  // The light mode: installed or removed, and the sign the app left when it loaded it (unknown until there is one).
  const light = readJson(path.join(STATE, 'light.json'), null), lightFiles = ['.claude-plugin/plugin.json', 'hooks/hooks.json', 'hooks/register.js'].filter((f) => !fs.existsSync(path.join(ROOT, '.claude', 'skills', 'harness-light', f)));
  if (fs.existsSync(LIGHT_OFF)) ok.push('The light mode is removed. Run: h light on');
  else if (lightFiles.length) out.push('The light mode is not installed in .claude/skills/harness-light. Run: h repair');
  else if (light?.at) ok.push(`the light mode is loaded inside the app (last sign ${new Date(light.at).toISOString().slice(0, 19)}Z)`);
  else out.push('The light mode is installed, but no sign from the app yet: when it ran last is unknown. It shows once a chat is opened in this folder.');
  const version = appVersion(), proof = readJson(path.join(STATE, 'app.json'), null), again = 'Under a minute, no cost: node .harness/bench/app.mjs';
  if (proof?.broken.length) out.push(`In version ${proof.version} of the app this did not hold: ${proof.broken.join('; ')}. Mend it (host/force, run/serve.mjs, grow/host.mjs), then prove it. ${again}`);
  else if (proof && [proof.version, ''].includes(version)) ok.push(`proven inside version ${proof.version} of the app`);
  else if (version) out.push(`The app is at version ${version}, and the harness was ${proof ? `proven inside ${proof.version}` : 'never proven inside it on this computer'}. ${again}`);
  const user = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
  for (const [f, where] of [[SETTINGS, '.claude/settings.json'], [path.join(APP, 'settings.local.json'), '.claude/settings.local.json'], [user, 'the person\'s own settings, which win over the project\'s']]) if (readJson(f, {}).disableAllHooks) out.push(`disableAllHooks is on in ${where}, so nothing of the harness runs.`);
  const u = undecided();
  if (u.length) out.push(`${plural(u.length, 'value')} undecided: ${u.join(', ')}. Tier 1 decides them: h values`); else ok.push(`${current().size} values decided`);
  if (inherited().length) out.push(`${plural(inherited().length, 'value')} still as the Agnostic Harness chose, not judged for this project yet: h values`);
  if (!fs.existsSync(path.join(STATE, 'index.db'))) out.push('There is no index yet: h index'); else ok.push('index exists');
  out.push(...condensingWarnings());
  const up = upstream();
  if (up.none && config().agnostic) out.push(up.none);
  if (!config().goals) out.push('project.json has no goals yet. Use the skill tailor.');
  const errors = (read(path.join(STATE, 'errors.log')) || '').trim();
  if (errors) out.push(`Errors were logged in ${path.relative(ROOT, path.join(STATE, 'errors.log')).replaceAll('\\', '/')}; the last one: ${errors.split('\n').at(-1)}`);
  const law = read(path.join(ROOT, 'CLAUDE.md'));
  if (law !== null) ok.push(`CLAUDE.md about ${cost(law)} tokens, read by everyone but workers`);
  for (const p of lint()) out.push(p);
  return `${out.length ? `${out.map((x) => `- ${x}`).join('\n')}\n` : 'No problems found.\n'}In order: ${ok.join('; ')}.`;
}
// What every conversation carries before any work, by part, from the newest records.
export function weight() {
  const files = transcriptDirs().flatMap((d) => [...transcripts(d)]).map((f) => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t), sub = (x) => /[\\/]subagents[\\/]|[\\/]agent-/.test(x.f), out = [];
  for (const [who, x] of [['tier 1', files.find((y) => !sub(y))], ['another mind', files.find(sub)]]) {
    if (!x) continue;
    const parts = new Map(); let first = null;
    for (const e of events(x.f)) {
      if (e.type === 'assistant' && e.message?.usage) { const u = e.message.usage; first = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); break; }
      const text = e.type === 'attachment' ? (e.rendered || []).map((r) => (typeof r.content === 'string' ? r.content : JSON.stringify(r.content))).join('\n') || JSON.stringify(e.attachment) : e.type === 'user' ? JSON.stringify(e.message?.content || '') : '', key = e.type === 'attachment' ? e.attachment?.type : e.type === 'user' ? 'the task' : '';
      if (key && text) parts.set(key, (parts.get(key) || 0) + cost(text));
    }
    if (first === null) continue;
    out.push(`${who}: the first step carried ${first}. In the conversation: ${[...parts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}. Orders of the app and tools: about ${Math.max(0, first - [...parts.values()].reduce((a, b) => a + b, 0))}.`);
  }
  return out.length ? `${out.join('\n')}\nEvery step pays for this again. What this project does not use can go: tools under "off" in .harness/project.json, and under "settings" there: "disableClaudeAiConnectors": true, "enabledPlugins": { "<plugin>": false }, "deniedMcpServers", "skillOverrides", "disableBundledSkills": true, "claudeMdExcludes". Then: h repair` : 'No records of this project yet.';
}
export function repair() { renewed(HOME); return generate(); }
// The light mode inside the app: on puts it in (or back), off takes it out. Repair and setup write it, or leave it out, from then on.
export function light(mode) {
  if (mode !== 'on' && mode !== 'off') throw new Problem('Write: h light on | off');
  if (mode === 'off') writeJson(LIGHT_OFF, { at: Date.now() }); else fs.rmSync(LIGHT_OFF, { force: true });
  const done = mode === 'off' ? 'The light mode is taken out of the app. Put it back: h light on' : 'The light mode is put back into the app.';
  return [done, generate()].join('\n');
}
