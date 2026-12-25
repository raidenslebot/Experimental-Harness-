// Puts the harness into a project, writes Tier 1's values where Claude Code reads them, and checks that all of it works.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply, neutral, SETTINGS } from './apply.mjs';
import { config, PROJECT_FILE, resetConfig } from './config.mjs';
import { accepted, exportHarness } from './git.mjs';
import { lint } from './lint.mjs';
import { transcriptDirs, transcripts } from './meter.mjs';
import { hashAll, sharedFiles, upstream } from './sync.mjs';
import { events } from './transcript.mjs';
import { CLAUDE_DIR, HARNESS, isInside, plural, Problem, read, readJson, ROOT, sha, STATE, tokens, write, writeJson } from './util.mjs';
import { current, undecided } from './values.mjs';

const TEMPLATE = path.join(HARNESS, 'settings.template.json');
const isOurs = (h) => JSON.stringify(h).includes('harness/hook.mjs');
export { apply, SETTINGS };

const merge = (a, b) => { if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b.filter((x) => !a.some((y) => JSON.stringify(y) === JSON.stringify(x)))]; if (a && b && typeof a === 'object' && typeof b === 'object') { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = k in o ? merge(o[k], v) : v; return o; } return a === undefined ? b : a; };
// The project's own settings win; the harness's hooks are replaced as a whole, so an update leaves nothing old behind.
export function mergeSettings(own, ours) {
  const out = merge({ ...own, hooks: undefined }, { ...ours, hooks: undefined });
  const hooks = {};
  for (const [event, groups] of Object.entries(own.hooks || {})) { const keep = groups.map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) })).filter((g) => g.hooks.length); if (keep.length) hooks[event] = keep; }
  for (const [event, groups] of Object.entries(ours.hooks || {})) hooks[event] = [...(hooks[event] || []), ...groups];
  out.hooks = hooks;
  return out;
}

// What a project looks like from its files: languages, and the commands that count as checking the work.
export function inspect(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  const checks = [];
  const pkg = readJson(path.join(dir, 'package.json'), null);
  for (const s of Object.keys(pkg?.scripts || {})) if (/test|lint|check|build|type/i.test(s)) checks.push(`npm run ${s}`);
  const names = fs.readdirSync(dir);
  if (names.some((n) => /\.(?:sln|csproj)$/i.test(n))) checks.push('dotnet build', 'dotnet test');
  if (has('Cargo.toml')) checks.push('cargo check', 'cargo test');
  if (has('go.mod')) checks.push('go vet ./...', 'go test ./...');
  if (has('pyproject.toml') || has('setup.py') || has('pytest.ini')) checks.push('pytest');
  if (has('Makefile')) checks.push('make');
  if (has('build.gradle') || has('build.gradle.kts')) checks.push('gradle build');
  if (has('pom.xml')) checks.push('mvn test');
  return { checks, git: has('.git'), docs: names.filter((n) => /^(?:readme|claude|agents|contributing|design|goals?|spec|todo|next)\b.*\.(?:md|txt)$/i.test(n)) };
}

export function install(target, { name, private: secret, force, library: withLibrary } = {}) {
  if (!target) throw new Problem('Write: node .claude/h.mjs install "<project folder>" --name "<Project> Harness"');
  const dir = path.resolve(target);
  if (!fs.existsSync(dir)) throw new Problem(`${dir} does not exist.`);
  if (isInside(dir, ROOT)) throw new Problem('That is this harness\'s own folder.');
  const there = path.join(dir, '.claude');
  const again = fs.existsSync(path.join(there, 'harness', 'project.json')), clash = [];
  // What a project gets is the version that passed the gate, not files that someone is still working on.
  const commit = accepted(ROOT), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-install-'));
  const from = commit ? exportHarness(ROOT, commit, temp) : CLAUDE_DIR, files = sharedFiles(from);
  for (const f of files) {
    const to = path.join(there, f), content = Buffer.from(neutral(f, fs.readFileSync(path.join(from, f), 'latin1')), 'latin1');
    if (fs.existsSync(to) && !again && !force && sha(fs.readFileSync(to)) !== sha(content)) { clash.push(f); continue; }
    write(to, content);
  }
  const library = path.join(HARNESS, 'library');
  if (withLibrary && fs.existsSync(library)) fs.cpSync(library, path.join(there, 'harness', 'library'), { recursive: true });
  const settings = path.join(there, 'settings.json');
  writeJson(settings, mergeSettings(readJson(settings, {}), readJson(TEMPLATE)));
  const seen = inspect(dir);
  if (!again) {
    writeJson(path.join(there, 'harness', 'project.json'), { name: path.basename(dir), harness: name && name !== true ? name : `${path.basename(dir)} Harness`, goals: '', agnostic: ROOT.replaceAll('\\', '/'), privateTerms: secret && secret !== true ? [].concat(secret) : [], ...(seen.checks.length ? { verify: seen.checks.map((c) => `\\b${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`) } : {}) });
    writeJson(path.join(there, 'harness', 'base.json'), { commit: commit || '', files: hashAll(from, files) });
    write(path.join(there, 'harness', 'ledger', 'NOW.md'), 'The harness was just put into this project and is not tailored yet. Next: use the tailor skill.\n');
  }
  fs.rmSync(temp, { recursive: true, force: true });
  return [`${again ? 'Updated' : 'Installed'} in ${dir}: ${plural(files.length, 'file')}.`, clash.length ? `Left alone because the project has its own: ${clash.map((f) => `.claude/${f}`).join(', ')}. Merge them by hand, or repeat with --force.` : '', seen.git ? '' : 'The folder is not a git repository. Snapshots and attempts need one: git init', seen.docs.length ? `Read these for the goals: ${seen.docs.join(', ')}` : '', 'Next: start Claude Code in that folder and use the tailor skill. Tier 1 decides every value there.'].filter(Boolean).join('\n');
}

// Checks the installation and says what to do about each finding.
export function doctor() {
  const out = [], ok = [];
  const [major, minor] = process.versions.node.split('.').map(Number);
  (major > 22 || (major === 22 && minor >= 13) ? ok : out).push(`Node.js ${process.versions.node}${major > 22 || (major === 22 && minor >= 13) ? '' : ' is too old: 22.13 or later is needed'}`);
  const s = readJson(SETTINGS, {}), want = readJson(TEMPLATE).hooks;
  const missing = Object.keys(want).filter((e) => !(s.hooks?.[e] || []).some((g) => (g.hooks || []).some(isOurs)));
  if (missing.length) out.push(`Hooks missing in .claude/settings.json: ${missing.join(', ')}. Run: node .claude/h.mjs repair`); else ok.push('hooks are wired');
  if (s.disableAllHooks) out.push('disableAllHooks is on in .claude/settings.json, so no hook runs.');
  const user = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
  for (const [f, where] of [[path.join(CLAUDE_DIR, 'settings.local.json'), '.claude/settings.local.json'], [user, 'the user settings, which win over the project\'s']]) if (readJson(f, {}).disableAllHooks) out.push(`disableAllHooks is on in ${where}, so no hook runs.`);
  const u = undecided();
  if (u.length) out.push(`${plural(u.length, 'value')} undecided: ${u.join(', ')}. Tier 1 decides them: node .claude/h.mjs values`); else ok.push(`${current().size} values decided`);
  if (!fs.existsSync(path.join(STATE, 'index.db'))) out.push('There is no index yet: node .claude/h.mjs index'); else ok.push('index exists');
  const up = upstream();
  if (up.none && config().agnostic) out.push(up.none);
  if (!config().goals && config().agnostic) out.push('project.json has no goals yet. Use the tailor skill.');
  if (!fs.existsSync(PROJECT_FILE)) out.push('.claude/harness/project.json is missing.');
  const errors = (read(path.join(STATE, 'errors.log')) || '').trim();
  if (errors) out.push(`Hook errors were logged in ${path.relative(ROOT, path.join(STATE, 'errors.log')).replaceAll('\\', '/')}; the last one: ${errors.split('\n').at(-1)}`);
  const law = read(path.join(ROOT, 'CLAUDE.md'));
  if (law !== null) ok.push(`CLAUDE.md about ${tokens(law)} tokens, read by every agent`);
  for (const p of lint()) out.push(p);
  return `${out.length ? `${out.map((x) => `- ${x}`).join('\n')}\n` : 'No problems found.\n'}In order: ${ok.join('; ')}.`;
}

// What every session carries before any work, by part, from the newest transcripts.
export function weight() {
  const files = transcriptDirs().flatMap((d) => [...transcripts(d)]).map((f) => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t);
  const pick = { main: files.find((x) => !/[\\/]subagents[\\/]|[\\/]agent-/.test(x.f)), agent: files.find((x) => /[\\/]subagents[\\/]|[\\/]agent-/.test(x.f)) };
  const out = [];
  for (const [who, x] of Object.entries(pick)) {
    if (!x) continue;
    const parts = new Map();
    let first = null;
    for (const e of events(x.f)) {
      if (e.type === 'assistant' && e.message?.usage) { const u = e.message.usage; first = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); break; }
      const text = e.type === 'attachment' ? (e.rendered || []).map((r) => (typeof r.content === 'string' ? r.content : JSON.stringify(r.content))).join('\n') || JSON.stringify(e.attachment) : e.type === 'user' ? JSON.stringify(e.message?.content || '') : '';
      const key = e.type === 'attachment' ? e.attachment?.type : e.type === 'user' ? 'the task' : '';
      if (key && text) parts.set(key, (parts.get(key) || 0) + tokens(text));
    }
    if (first === null) continue;
    const known = [...parts.values()].reduce((a, b) => a + b, 0);
    out.push(`${who}: the first step carried ${first} tokens. In the conversation: ${[...parts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}. System prompt and tool definitions: about ${Math.max(0, first - known)}.`);
  }
  if (!out.length) return 'No transcripts of this project yet.';
  return `${out.join('\n')}\nEvery step pays for this again. What this project does not use can go, in .claude/settings.json: "disableClaudeAiConnectors": true, "enabledPlugins": { "<plugin>": false }, "deniedMcpServers", "skillOverrides", "disableBundledSkills": true, "claudeMdExcludes".`;
}
export function repair() {
  writeJson(SETTINGS, mergeSettings(readJson(SETTINGS, {}), readJson(TEMPLATE)));
  resetConfig();
  return `Hooks written again. ${apply()}`;
}
