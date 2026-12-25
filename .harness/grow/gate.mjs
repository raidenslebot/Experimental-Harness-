// Decides whether a changed harness may replace the accepted one. Whoever made a change is the worst judge of it,
// so this asks only things that can be measured: the weakness shows in the old version and is gone in the new one,
// everything that worked still works, nothing always-on got heavier without a reason, and nothing private leaks.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { privateIn } from '../prove/lessons.mjs';
import { cost, globRe, readJson, sha } from '../core/util.mjs';

// Without the variables of a test run around this one, or a test runner started here would silently run nothing.
const clean = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:HARNESS_|NODE_TEST_CONTEXT$)/.test(k)));
export const node = (cwd, args, extra = {}) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: Infinity, ...extra, env: { ...clean(), ...extra.env } });
const files = (dir, prefix = '') => { let out = []; let list; try { list = fs.readdirSync(path.join(dir, prefix), { withFileTypes: true }); } catch { return out; } for (const e of list) { const r = prefix ? `${prefix}/${e.name}` : e.name; if (e.isDirectory()) { if (!['state', 'node_modules', 'library', 'ledger', 'lessons'].includes(e.name)) out = out.concat(files(dir, r)); } else out.push(r); } return out; };
const same = (a, b) => { try { return sha(fs.readFileSync(a)) === sha(fs.readFileSync(b)); } catch { return false; } };
export const copyHarness = (from, to) => fs.cpSync(from, to, { recursive: true, filter: (s) => !/[\\/](?:state|library|ledger|lessons|node_modules|\.git)$/.test(s) });

// What everybody carries without having asked for it, in tokens, and how long an event takes.
const TIMER = `import { performance } from 'node:perf_hooks'; const { handle } = await import(process.argv[1]); const t = []; for (let i = 0; i < 40; i += 1) { const a = performance.now(); await handle({ hook_event_name: 'PreToolUse', session_id: 'weigh', transcript_path: '', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'git status' } }); t.push(performance.now() - a); } console.log(Math.round(t.sort((a, b) => a - b)[20] * 10) / 10);`;
export function weigh(dir) {
  const root = path.dirname(dir), text = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
  const front = (t) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(t)?.[1] || '', body = (t) => t.replace(/^---[\s\S]*?\n---/, ''), says = (t) => /^description:.*$/m.exec(front(t))?.[0] || '';
  const all = files(dir), sum = (list, pick) => list.reduce((s, f) => s + cost(pick(text(f))), 0), roles = all.filter((f) => /^host\/roles\/.*\.md$/.test(f));
  const out = { orders: cost(body(text('host/style.md'))), roles: sum(roles, says), skills: sum(all.filter((f) => /^host\/skills\/[^/]+\/SKILL\.md$/.test(f)), says), tool: cost(/description: '([\s\S]*?)',\n/.exec(text('run/serve.mjs'))?.[1] || '') };
  for (const f of roles) out[path.basename(f, '.md')] = cost(body(text(f)));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'h-weigh-'));
  try {
    const env = { HARNESS_STATE: path.join(temp, 'state'), HARNESS_LEDGER: path.join(temp, 'ledger'), HARNESS_LESSONS: path.join(temp, 'lessons'), CLAUDE_CONFIG_DIR: path.join(temp, 'config'), HARNESS_QUIET: '1', HARNESS_LIVE: 'work' };
    const run = (input) => { const r = node(root, [path.join(dir, 'h.mjs'), 'hook'], { env, input: JSON.stringify({ session_id: 'weigh', transcript_path: path.join(temp, 't.jsonl'), cwd: root, ...input }) }); try { return cost(JSON.parse(r.stdout || '{}').hookSpecificOutput?.additionalContext || ''); } catch { return cost(r.stdout); } };
    out['a start'] = run({ hook_event_name: 'SessionStart', source: 'startup' });
    out['a birth'] = run({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'worker' });
    out['ms per event'] = Number(node(root, ['--input-type=module', '-e', TIMER, pathToFileURL(path.join(dir, 'run', 'events.mjs')).href], { env }).stdout) || 0;
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  return out;
}

export const TESTS = '.harness/tests/**/*.test.mjs';
const runTests = (root, only) => { const r = node(root, ['--test', '--test-reporter=tap', ...(only || [TESTS])]); return { ok: r.status === 0, failed: [...`${r.stdout}`.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]), text: `${r.stdout || ''}${r.stderr || ''}` }; };
const firstError = (t) => (/^\s*error: (.+)$/m.exec(t)?.[1] || t.split('\n').find((l) => /error/i.test(l)) || '').trim();

// candidate and base are .harness folders. kase is a test file, relative to them, that shows the weakness.
// changed: reasons for tests of the old version that had to change. worth: why more to carry at every step is worth it.
export function gate({ candidate, base, kase = '', worth = '', changed = {}, outside = false }) {
  const problems = [], notes = [];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h-gate-'));
  try {
    const a = path.join(work, 'new', '.harness'), b = path.join(work, 'old', '.harness');
    copyHarness(candidate, a); copyHarness(base, b);
    const OWN = /^(?:project|base)\.json$/, now = files(a).filter((f) => !OWN.test(f)), before = new Set(files(b).filter((f) => !OWN.test(f)));
    // Taking something out is a change like any other, and often the better one.
    const moved = now.filter((f) => !before.has(f) || !same(path.join(a, f), path.join(b, f))), gone = [...before].filter((f) => !now.includes(f));
    if (!moved.length && !gone.length) return { ok: false, problems: ['Nothing is different from the accepted version.'], notes, numbers: {} };
    for (const f of moved.filter((x) => /\.[cm]?js$/.test(x))) { const r = node(path.dirname(a), ['--check', path.join(a, f)]); if (r.status) problems.push(`${f} does not parse: ${firstError(r.stderr) || r.stderr.split('\n')[4] || ''}`); }
    if (problems.length) return { ok: false, problems, notes, numbers: {} };

    // Files whoever improves the harness must not change on its own: the gate itself, the human's scoring orders, the shared list.
    const guarded = (readJson(path.join(b, 'shared.json'), {}).guarded || []).map((g) => globRe(g));
    const touched = [...moved, ...gone].filter((f) => guarded.some((g) => g.test(f)));
    if (touched.length && !outside) problems.push(`${touched.join(', ')} ${touched.length === 1 ? 'is' : 'are'} not for whoever improves the harness to change. Propose it to the human or the designer with your evidence, and leave it out of this change.`);
    const common = [...before].map((f) => fs.readFileSync(path.join(b, f), 'utf8')).join('\n');
    for (const f of moved) { const p = privateIn(fs.readFileSync(path.join(a, f), 'utf8'), common); if (p.length) problems.push(`${f} names ${p.join(', ')}. The shared harness must fit any project.`); }

    if (kase) {
      const file = path.join(a, kase);
      if (!fs.existsSync(file)) problems.push(`The case ${kase} does not exist.`);
      else {
        fs.mkdirSync(path.dirname(path.join(b, kase)), { recursive: true });
        fs.copyFileSync(file, path.join(b, kase));
        if (runTests(path.dirname(b), [`.harness/${kase}`]).ok) problems.push(`${kase} passes on the accepted version too, so it does not show a weakness.`);
        const r = runTests(path.dirname(a), [`.harness/${kase}`]);
        if (!r.ok) problems.push(`${kase} still fails: ${firstError(r.text)}`);
        fs.rmSync(path.join(b, kase), { force: true });
      }
    }
    // The old version's tests judge the new version, also where the new version rewrote them.
    for (const f of [...before].filter((x) => /^tests\/.*\.mjs$/.test(x) && x !== kase)) {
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
    const heavier = Object.keys(fresh).filter((k) => k !== 'ms per event' && fresh[k] > (old[k] || 0) + (/^a /.test(k) ? 40 : 0));
    if (heavier.length && !worth) problems.push(`What everybody carries grew: ${heavier.map((k) => `${k} ${old[k] || 0} -> ${fresh[k]} tokens`).join(', ')}. Shorten something else, or say what it buys: --worth "why"`);
    if (worth) notes.push(`More always-on text, because ${worth}`);
    return { ok: !problems.length, problems, notes, moved: [...moved, ...gone], numbers: { old, new: fresh } };
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
export const describe = ({ numbers }) => Object.entries(numbers.new || {}).map(([k, v]) => `${k} ${numbers.old[k] === v ? v : `${numbers.old[k] ?? 0} -> ${v}`}`).join(', ');
