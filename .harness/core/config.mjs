// What is special about one project: defaults that suit any project, overlaid with project.json.
import path from 'node:path';
import { HOME, kept, readJson } from './util.mjs';

export const PROJECT_FILE = path.join(HOME, 'project.json');
const RECORD = 'What the human said, and the score, only grow through the harness: h review <M-id>.';

export const DEFAULTS = {
  name: '',
  harness: 'Agnostic Harness',
  goals: '',
  // What the human is called in the texts of this project. Never leaves the project.
  human: '',
  // Folder of the Agnostic Harness on this machine. Improvements that apply anywhere are copied there.
  agnostic: '',
  // Words that mark text as belonging to this project. Text that contains one is never copied to the Agnostic Harness.
  privateTerms: [],
  index: {
    roots: ['.'],
    // Folders that builds write into. Many projects keep sources under the same names, so what git tracks in them counts.
    output: ['**/build/**', '**/obj/**', '**/target/**', '**/coverage/**', '**/.idea/**', '**/.vs/**'],
    exclude: ['**/.git', '**/.git/**', '**/.svn/**', '**/.hg/**', '**/node_modules/**', '**/bower_components/**', '**/bin/Debug/**', '**/bin/Release/**', '**/dist/**',
      '**/.venv/**', '**/venv/**', '**/site-packages/**', '**/__pycache__/**', '**/.{tox,nox,mypy_cache,pytest_cache,ruff_cache,gradle,next,nuxt,svelte-kit,turbo,parcel-cache,dart_tool,terraform}/**',
      '**/*.min.{js,css}', '**/*.map', '**/{package-lock,packages.lock,npm-shrinkwrap}.json', '**/{yarn,Cargo,poetry,uv,pdm,Pipfile,Gemfile,composer,mix,pubspec,flake,bun}.lock', '**/pnpm-lock.yaml', '**/go.sum', '**/go.work.sum',
      '.harness/state/**', '.harness/library/**',
      // Written by the harness for the app; their sources are in .harness/host.
      '.claude/agents/{manager,worker,scout,artist,judge,dreamer}.md', '.claude/skills/{solve,lead,improve,tailor,harness-*}/**', '.claude/output-styles/harness.md'],
  },
  adapters: [],
  // Whether one conversation leads and every other one in this folder only works behind the guards. The score it starts with.
  oneLeader: false,
  scoreStart: null,
  // Commands that count as checking the work, as regular expressions.
  verify: ['\\b(test|tests|check|verify|lint|build|compile|pytest|jest|vitest|msbuild|dotnet|cargo|tsc|make|gradle|mvn|go (test|vet|build))\\b'],
  guard: {
    // Shell commands: { match: regex, unless?: regex, roles?: [...], and one of deny, ask or note: "why" }.
    commands: [
      { match: '\\.harness[\\\\/]+(?:off\\.(?:mjs|cmd)|on\\.cmd)', unless: '^\\s*(?:cat|head|tail|rg|grep|git|ls|dir|type|Get-Content|Select-String)\\b[^|;&>]*$', deny: 'That switch belongs to the human: they write "harness off" or "harness on" in the chat.' },
      { match: 'DEEPSEEK_API_KEY|ANTHROPIC_AUTH_TOKEN', unless: '^\\s*(?:rg|grep|git|Select-String)\\b[^|;&>]*$', deny: 'That key belongs to the human alone. Nobody reads, prints or sets it; the harness asks for it itself when somebody starts on DeepSeek. What stands there: h deepseek' },
      { match: '(?:ledger[\\\\/]+human|state[\\\\/]+(?:live|yes))', unless: '^\\s*(?:cat|head|tail|less|rg|grep|git|wc|ls|dir|type|Get-Content|Select-String)\\b[^>]*$', deny: RECORD },
      // Kept from our side: a live-state or human-ledger text piped into a shell or an interpreter is refused even when the read itself is allowed.
      { match: '(?:ledger[\\\\/]+human|state[\\\\/]+(?:live|yes))[^\\n]*\\|\\s*(?:(?:ba|z|da|k)?sh|pwsh|powershell|cmd|python3?|node|perl|ruby|iex|Invoke-Expression)\\b', deny: RECORD },
    ],
    // Files that Edit and Write may touch only under conditions: { match: glob, except?: glob, roles?: [...], and one of deny, ask or note }.
    paths: [
      { match: '**/.harness/ledger/human/**', deny: RECORD },
      { match: '**/.harness/state/{live,yes}/**', deny: 'Only the gate decides which version runs: h improve check <H-id>, or h forge.' },
      { match: '**/.harness/human/charter.json', ask: 'This file holds the human\'s own orders for the score. Change it only if they just said so.' },
      { match: '**/.claude/{settings.json,agents/{manager,worker,scout,artist,judge,dreamer}.md,skills/{solve,lead,improve,tailor,harness-*}/**,output-styles/harness.md}', deny: 'The harness writes this file. Change its source in .harness/host/ and run: h repair' },
    ],
    // Roles that may only run harness commands in a shell.
    harnessOnly: ['manager', 'dreamer'],
  },
  // Tools of the app that nobody here uses. Their descriptions would cost tokens at every step.
  off: [],
  // Tools that are rarely needed. Tier 1 sees only their names and asks for the description; the others don't see them. On
  // Windows the last three cost 3400 tokens in every request; they stay where there is no Bash to do the same.
  later: ['Workflow', 'ReportFindings', 'ScheduleWakeup', 'ListAgents', 'PowerShell', 'Grep', 'Glob'],
  // This project's own standing orders per role (main, manager, worker, artist), given to every one of them at the start.
  orders: {},
  // Lines of work the project declares as standing, by name. Watch says when one has nobody on it. Nothing declared, nothing said.
  standing: [],
  // The number the project watches for a standstill: { name, target, command | files + committed }. Nothing named, nothing read.
  pulse: null,
  // Numbers and choices are not here. Tier 1 decides them, with reasons: h values
};

const merge = (base, over) => {
  if (Array.isArray(base) || Array.isArray(over) || typeof base !== 'object' || typeof over !== 'object' || !base || !over) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
};
export const config = () => kept('config', PROJECT_FILE, () => {
  const own = readJson(PROJECT_FILE, {}), c = merge(DEFAULTS, own);
  // The harness's own code is what the Agnostic Harness works on. In any other project it would only crowd the answers.
  if (c.agnostic) c.index.exclude = [...c.index.exclude, '.harness/**'];
  // A project adds to the default exclusions unless it sets "excludeOnly".
  if (own.index?.exclude && !own.index.excludeOnly) c.index.exclude = [...new Set([...DEFAULTS.index.exclude, ...c.index.exclude])];
  if (own.index?.excludeOnly && !own.index.output) c.index.output = [];
  // The harness's own guards always hold; a project adds to them.
  for (const k of ['commands', 'paths']) if (own.guard?.[k]) c.guard[k] = [...own.guard[k], ...DEFAULTS.guard[k]];
  return c;
});
export const human = () => config().human || 'the human';
