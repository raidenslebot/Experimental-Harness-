// Decides whether a changed harness may replace the accepted one. The agent that made a change is the worst judge of it,
// so this asks only things that can be measured: the weakness shows in the old version and is gone in the new one,
// everything that worked still works, nothing always-on got heavier without a reason, and nothing private leaks.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { privateIn } from './lessons.mjs';
import { globRe, readJson, sha, tokens } from './util.mjs';

// Without the variables of a test run around this one, or a test runner started here would silently run nothing.
const clean = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:HARNESS_|NODE_TEST_CONTEXT$)/.test(k)));
export const node = (cwd, args, extra = {}) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: Infinity, ...extra, env: { ...clean(), ...extra.env } });
const files = (dir, prefix = '') => { let out = []; let list; try { list = fs.readdirSync(path.join(dir, prefix), { withFileTypes: true }); } catch { return out; } for (const e of list) { const r = prefix ? `${prefix}/${e.name}` : e.name; if (e.isDirectory()) { if (!['state', 'node_modules', 'library'].includes(e.name)) out = out.concat(files(dir, r)); } else out.push(r); } return out; };
const same = (a, b) => { try { return sha(fs.readFileSync(a)) === sha(fs.readFileSync(b)); } catch { return false; } };
export const copyHarness = (from, to) => fs.cpSync(from, to, { recursive: true, filter: (s) => !/[\\/](?:state|library|node_modules|\.git)$/.test(s) });

// Tokens of everything that is loaded without being asked for, and how long a hook takes.
export function weigh(claude) {
  const root = path.dirname(claude), text = (f) => { try { return fs.readFileSync(path.join(claude, f), 'utf8'); } catch { return ''; } };
  const front = (t) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(t)?.[1] || '';
  const all = files(claude), sum = (list, pick) => list.reduce((s, f) => s + tokens(pick(text(f))), 0);
  const out = { rules: sum(all.filter((f) => /^rules\/.*\.md$/.test(f) && !/^paths:/m.test(front(text(f)))), (t) => t), agents: sum(all.filter((f) => /^agents\/.*\.md$/.test(f)), (t) => /^description:.*$/m.exec(front(t))?.[0] || ''), skills: sum(all.filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f)), (t) => (/^disable-model-invocation: true/m.test(front(t)) ? '' : /^description:.*$/m.exec(front(t))?.[0] || '')) };
  for (const f of all.filter((x) => /^agents\/.*\.md$/.test(x))) out[path.basename(f, '.md')] = tokens(text(f).replace(/^---[\s\S]*?\n---/, ''));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-weigh-'));
  try {
    const env = { HARNESS_STATE: path.join(temp, 'state'), CLAUDE_CONFIG_DIR: path.join(temp, 'config'), HARNESS_QUIET: '1' };
    const base = { session_id: 'weigh', transcript_path: path.join(temp, 't.jsonl'), cwd: root };
    const run = (input) => { const at = process.hrtime.bigint(); const r = node(root, [path.join(claude, 'harness', 'hook.mjs')], { env, input: JSON.stringify({ ...base, ...input }) }); const ms = Number(process.hrtime.bigint() - at) / 1e6; let t = ''; try { t = JSON.parse(r.stdout || '{}').hookSpecificOutput?.additionalContext || ''; } catch { t = r.stdout; } return { t: tokens(t), ms }; };
    out['session start'] = run({ hook_event_name: 'SessionStart', source: 'startup' }).t;
    out['agent start'] = run({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'worker' }).t;
    const calls = [1, 2, 3].map(() => run({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git status' } }).ms).sort((a, b) => a - b);
    out['ms per tool call'] = Math.round(calls[1]);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  return out;
}

export const TESTS = '.claude/harness/tests/**/*.test.mjs';
const runTests = (root, only) => { const r = node(root, ['--test', '--test-reporter=tap', ...(only || [TESTS])]); return { ok: r.status === 0, failed: [...`${r.stdout}`.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]), text: `${r.stdout || ''}${r.stderr || ''}` }; };
const firstError = (t) => (/^\s*error: (.+)$/m.exec(t)?.[1] || t.split('\n').find((l) => /error/i.test(l)) || '').trim();

// candidate and base are .claude folders. kase is a test file, relative to harness/, that shows the weakness.
// changed: reasons for tests of the old version that had to change. worth: why more always-on tokens are worth it.
export function gate({ candidate, base, kase = '', worth = '', changed = {}, outside = false }) {
  const problems = [], notes = [];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-gate-'));
  try {
    const a = path.join(work, 'new', '.claude'), b = path.join(work, 'old', '.claude');
    copyHarness(candidate, a); copyHarness(base, b);
    const now = files(a), before = new Set(files(b));
    const moved = now.filter((f) => !before.has(f) || !same(path.join(a, f), path.join(b, f)));
    if (!moved.length) return { ok: false, problems: ['Nothing is different from the accepted version.'], notes, numbers: {} };
    for (const f of now.filter((x) => x.endsWith('.mjs'))) { const r = node(path.dirname(a), ['--check', path.join(a, f)]); if (r.status) problems.push(`${f} does not parse: ${firstError(r.stderr) || r.stderr.split('\n')[4] || ''}`); }
    if (problems.length) return { ok: false, problems, notes, numbers: {} };

    // Files the improving agent must not change on its own: the gate itself, the user's scoring orders, the shared list.
    const guarded = (readJson(path.join(b, 'harness', 'shared.json'), {}).guarded || []).map((g) => globRe(g));
    const touched = [...moved, ...[...before].filter((f) => !now.includes(f))].filter((f) => guarded.some((g) => g.test(f)));
    if (touched.length && !outside) problems.push(`${touched.join(', ')} ${touched.length === 1 ? 'is' : 'are'} not for the improving agent to change. Propose it to the user or the designer with your evidence, and leave it out of this change.`);
    for (const f of moved) { const p = privateIn(fs.readFileSync(path.join(a, f), 'utf8')); if (p.length && !/^harness\/(?:ledger|project\.json|base\.json)/.test(f)) problems.push(`${f} names ${p.join(', ')}. The shared harness must fit any project.`); }

    if (kase) {
      const file = path.join(a, 'harness', kase);
      if (!fs.existsSync(file)) problems.push(`The case ${kase} does not exist.`);
      else {
        fs.mkdirSync(path.dirname(path.join(b, 'harness', kase)), { recursive: true });
        fs.copyFileSync(file, path.join(b, 'harness', kase));
        if (runTests(path.dirname(b), [`.claude/harness/${kase}`]).ok) problems.push(`${kase} passes on the accepted version too, so it does not show a weakness.`);
        const r = runTests(path.dirname(a), [`.claude/harness/${kase}`]);
        if (!r.ok) problems.push(`${kase} still fails: ${firstError(r.text)}`);
        fs.rmSync(path.join(b, 'harness', kase), { force: true });
      }
    }
    // The old version's tests judge the new version, also where the new version rewrote them.
    for (const f of [...before].filter((x) => /^harness\/tests\/.*\.mjs$/.test(x) && x !== `harness/${kase}`)) {
      if (now.includes(f) && same(path.join(a, f), path.join(b, f))) continue;
      const why = changed[path.basename(f)];
      if (why) { notes.push(`Test ${path.basename(f)} was changed: ${why}`); continue; }
      problems.push(`The test ${f} was ${now.includes(f) ? 'changed' : 'removed'}. If the old expectation was wrong, say why: --changed "${path.basename(f)}: why"`);
      fs.mkdirSync(path.dirname(path.join(a, f)), { recursive: true });
      fs.copyFileSync(path.join(b, f), path.join(a, f));
    }
    const tests = runTests(path.dirname(a));
    if (!tests.ok) problems.push(`Tests fail: ${tests.failed.join('; ') || firstError(tests.text)}`);

    const [old, fresh] = [weigh(b), weigh(a)];
    const heavier = Object.keys(fresh).filter((k) => k !== 'ms per tool call' && fresh[k] > (old[k] || 0));
    if (heavier.length && !worth) problems.push(`Always-on text grew: ${heavier.map((k) => `${k} ${old[k] || 0} -> ${fresh[k]} tokens`).join(', ')}. Shorten something else, or say what it buys: --worth "why"`);
    if (worth) notes.push(`More always-on text, because ${worth}`);
    return { ok: !problems.length, problems, notes, moved, numbers: { old, new: fresh } };
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
export const describe = ({ numbers }) => Object.entries(numbers.new || {}).map(([k, v]) => `${k} ${numbers.old[k] === v ? v : `${numbers.old[k] ?? 0} -> ${v}`}`).join(', ');
