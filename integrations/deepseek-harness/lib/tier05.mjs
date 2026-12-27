// Tier 0.5 — the human's red-alert controller. Only run/systems/tier05.mjs may call start(),
// and only for a genuine root UserPromptSubmit whose text is /fixme. The controller is
// always Claude Opus 5.6 at max effort through the direct API (no CLI/desktop), in its own
// console window. It gets full project context and repair tools; on exit the window closes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { ROOT, STATE } from '../../../.harness/core/util.mjs';

export const DIR = path.join(STATE, 'tier05');
export const MODEL = 'opus', MODEL_ID = 'claude-opus-5-6', EFFORT = 'xhigh', MAX_TOKENS = 24000, MAX_STEPS = 80;
export const isFixme = (text) => /^\/fixme(?:\s|$)/.test(String(text || '').trim());

export function promptFor({ root = ROOT, text = '/fixme', id, at = new Date().toISOString() }) {
  return [
    '# TIER 0.5 CONTROLLER — RED ALERT — ACTIVATED BY THE HUMAN TIER 0',
    '',
    `You are the Tier 0.5 controller, spawned only by the human's /fixme command at ${at}. Activation id ${id}. Project root: ${root}.`,
    `The human's full command was: ${JSON.stringify(String(text))}`,
    '',
    'You are Claude Opus 5.6 at Extra high (xhigh) effort via the direct Anthropic API. You now hold overarching temporary control of this project and its Harness for this activation. Tier 1 (the normal lead), all managers and workers are below you during the activation. You did not replace them permanently: your job is to find out why they are failing and make them recover.',
    '',
    'YOUR MANDATE, IN ORDER:',
    '1. Read the full situation yourself using your tools: the project goal and the human\'s latest instructions, current durable notes/ledger/state in `.harness`, staff and recent work, run artifacts, failures, progress and costs. Do not trust a summary when a file or command can show the truth. Take every explicit human expectation and constraint into account.',
    '2. Diagnose first: why is the Harness in control (Tier 1) failing to tolerate and handle the ongoing work? Why did it fail the human Tier 0\'s expectations? What in the Harness itself — routing, goals, incentives, missing capability, verification, reporting, resource handling — let this happen? Name root causes with evidence.',
    '3. Fix the root causes in the Harness and in the direction of work. Prefer durable general fixes in the parent Harness, propagated safely to maintained children without losing identity or state. Verify each change; do not claim a fix without evidence. Keep all safety rules the human set; never expose credentials or put keys in files; do not touch the human\'s apps or delete protected data.',
    '4. Regain rapid, high-quality progress toward the human\'s goal. Give concrete direction and ensure work is actually running and producing verified outcomes, not plans or status theatre. Measure progress from artifacts, tests, commits and installations, never from messages saying something started.',
    '5. Monitor until recovery is proven, and stay in control while it is still needed. When the job is 100% complete, write a concise final report with evidence to the report path below, state DONE, and end. Your window closes automatically. If something is blocked, state the concrete blocker and exactly what remains; do not pretend completion.',
    '',
    'Tools: read_file, write_file, run_shell (PowerShell, cwd is the project root). Use PowerShell for directory listings, searches, git, tests and launches. You may edit project/Harness files to repair root causes. Do not print or copy credentials or API keys. Preserve unrelated user work.',
    '',
    `ACTIVATION ARTIFACTS: ${path.join(DIR, id)}`,
    `- final report file: ${path.join(DIR, id, 'report.md')}`,
    '- progress log: transcript.log in the same folder (written by your window).',
    '',
    'Begin now. Be blunt, evidence-driven and decisive.',
  ].join('\n');
}

// Called only by the authenticated hook system. Returns the activation record after spawning
// the detached window process. test:true is only for a non-API launch smoke test.
export function start({ text = '/fixme', root = ROOT, test = false } = {}) {
  if (!test && process.env.HARNESS_TIER05_TEST !== '1') throw new Error('Tier 0.5 window UI is disabled until a polished window is built. The raw console prototype was rejected by the human.'); // DISABLED_UNTIL_POLISHED_UI
  test = test || process.env.HARNESS_TIER05_TEST === '1';
  const id = `fixme-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomBytes(3).toString('hex')}`;
  const dir = path.join(DIR, id); fs.mkdirSync(dir, { recursive: true });
  const promptFile = path.join(dir, 'prompt.md'), configFile = path.join(dir, 'config.json');
  fs.writeFileSync(promptFile, promptFor({ root, text, id }), 'utf8');
  const config = { id, at: new Date().toISOString(), root, promptFile, dir, log: path.join(dir, 'transcript.log'), report: path.join(dir, 'report.md'), done: path.join(dir, 'done.json'), model: MODEL_ID, effort: EFFORT, maxTokens: MAX_TOKENS, maxSteps: MAX_STEPS, test };
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2), 'utf8');
  const windowScript = path.join(import.meta.dirname, '..', 'tier05-window.mjs');
  const child = spawn(process.execPath, [windowScript, configFile], { cwd: root, detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  const row = { id, at: config.at, root, model: MODEL_ID, effort: EFFORT, windowPid: child.pid, state: 'launched', dir };
  fs.appendFileSync(path.join(DIR, 'launches.jsonl'), `${JSON.stringify(row)}\n`, 'utf8');
  return row;
}

export function status() {
  const file = path.join(DIR, 'launches.jsonl'); if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => { try { const r = JSON.parse(l); let done = null; try { done = JSON.parse(fs.readFileSync(path.join(r.dir, 'done.json'), 'utf8')); } catch {} return { ...r, done }; } catch { return null; } }).filter(Boolean);
}
