// Project settings: defaults that suit any project, overlaid with .claude/harness/project.json.
import path from 'node:path';
import { HARNESS, readJson } from './util.mjs';

export const PROJECT_FILE = path.join(HARNESS, 'project.json');

export const DEFAULTS = {
  name: '',
  harness: 'Agnostic Harness',
  goals: '',
  // Folder of the Agnostic Harness on this machine. Improvements that apply anywhere are copied there.
  agnostic: '',
  // Words that mark text as belonging to this project. Text that contains one is never copied to the Agnostic Harness.
  privateTerms: [],
  index: {
    roots: ['.'],
    exclude: ['**/.git/**', '**/node_modules/**', '**/bin/Debug/**', '**/bin/Release/**', '**/obj/**', '**/dist/**', '**/build/**', '**/target/**', '**/.venv/**', '**/__pycache__/**', '**/*.min.js', '**/*.map', '**/package-lock.json', '**/yarn.lock', '**/pnpm-lock.yaml', '.claude/harness/state/**', '.claude/harness/library/**'],
  },
  adapters: [],
  // Commands that count as checking the work, as regular expressions.
  verify: ['\\b(test|tests|check|verify|lint|build|compile|pytest|jest|vitest|msbuild|dotnet|cargo|tsc|make|gradle|mvn|go (test|vet|build))\\b'],
  guard: {
    // Shell commands: { match: regex, unless?: regex, roles?: [...], and one of deny, ask or note: "why" }.
    commands: [
      { match: 'ledger[\\\\/]+tier0', unless: '^\\s*(?:cat|head|tail|less|rg|grep|git|wc|ls|dir|type|Get-Content|Select-String)\\b[^>]*$', deny: 'The record of what the user said, and of the score, only grows through the harness: node .claude/h.mjs review.' },
    ],
    // Files that Edit and Write may touch only under conditions: { match: glob, except?: glob, roles?: [...], and one of deny, ask or note }.
    paths: [
      { match: '**/.claude/harness/ledger/tier0/**', deny: 'The record of what the user said, and of the score, only grows through the harness: node .claude/h.mjs review.' },
      { match: '**/.claude/harness/tier0/charter.json', ask: 'This file holds the user\'s own orders for the score. Change it only if they just said so.' },
    ],
    // Agent types that may only run harness commands in a shell.
    harnessOnly: ['manager'],
  },
  // The line of orders each kind of agent sees again and again. The full orders are in the files it names.
  reminders: {
    main: 'Tier 1 decides, briefs and reviews; managers and workers do the work. Orders: .claude/rules/harness.md',
    manager: 'Workers do the work; you brief, check and correct them, and answer to tier 1.',
    worker: 'Do exactly this task and prove it. BLOCKED with a reason is a good answer; a guess handed over as done is not.',
    artist: 'All pictures, interface and visual design are yours. Look at every result yourself before you report.',
  },
  // This project's own standing orders per role (manager, worker, artist), given to every such agent at its start.
  orders: {},
  // Numbers are not here. Tier 1 decides them, with reasons: node .claude/h.mjs values
};

const merge = (base, over) => {
  if (Array.isArray(base) || Array.isArray(over) || typeof base !== 'object' || typeof over !== 'object' || !base || !over) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
};

let cached;
export function config() {
  if (!cached) {
    const own = readJson(PROJECT_FILE, {});
    cached = merge(DEFAULTS, own);
    // A project adds to the default exclusions unless it sets "excludeOnly".
    // The harness's own code is what the Agnostic Harness works on. In any other project it would only crowd the answers.
    if (cached.agnostic) cached.index.exclude = [...cached.index.exclude, '.claude/harness/**'];
    if (own.index?.exclude && !own.index.excludeOnly) cached.index.exclude = [...new Set([...DEFAULTS.index.exclude, ...cached.index.exclude])];
    // The harness's own guards always hold; a project adds to them.
    for (const k of ['commands', 'paths']) if (own.guard?.[k]) cached.guard[k] = [...own.guard[k], ...DEFAULTS.guard[k]];
  }
  return cached;
}
export const resetConfig = () => { cached = undefined; };
