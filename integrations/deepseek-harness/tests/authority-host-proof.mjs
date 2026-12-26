#!/usr/bin/env node
/**
 * Runnable real installed-build Host proof runner.
 *
 * Creates a fresh temporary DSH_HOME and workspace under the OS temp folder,
 * installs a COPY of this package and a test-only probe bundle through the
 * actual installed `dsh plugin --profile ... add` CLI, disables the headless
 * runner in that disposable profile only, and launches the actual installed
 * app-boot service tree. No active profile, session, credential or model
 * network is used. Exits nonzero on any failed assertion.
 *
 * Usage (ordinary Node is enough for the runner):
 *   node integrations/deepseek-harness/tests/authority-host-proof.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, '..');
const repository = path.resolve(packageDir, '..', '..');
const installDir = process.env.DSH_INSTALL_DIR;
const electron = process.env.DSH_NODE_EXECUTABLE;
assert.ok(installDir && electron, 'DSH_INSTALL_DIR and DSH_NODE_EXECUTABLE must identify the installed DSH build');
const cli = path.join(installDir, 'lib', 'bin.js');
for (const name of ['authority.mjs', 'topology.mjs']) {
  const canonical = fs.readFileSync(path.join(repository, '.harness', 'lead', name));
  const packaged = fs.readFileSync(path.join(packageDir, 'lib', name));
  assert.ok(canonical.equals(packaged), `packaged lib/${name} is stale; run sync-authority.mjs`);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-authority-host-'));
const dshHome = path.join(root, 'dsh-home');
const workspace = path.join(root, 'workspace');
const packagedBridge = path.join(root, 'packaged-bridge');
const probePackage = path.join(root, 'probe-package');
const outsideWorkspace = path.join(root, 'outside-workspace');
fs.mkdirSync(outsideWorkspace, { recursive: true });
fs.mkdirSync(path.join(workspace, '.harness', 'state'), { recursive: true });
fs.writeFileSync(path.join(workspace, '.harness', 'project.json'), JSON.stringify({ id: 'installed-host-proof', name: 'Installed Host Proof', harness: 'Agnostic Harness' }));
fs.writeFileSync(path.join(workspace, '.harness', 'h.mjs'), "console.log('isolated host proof stub');\n");

// Install a COPY, not a link to the checkout, so imports resolve from its own lib/.
fs.cpSync(packageDir, packagedBridge, {
  recursive: true,
  filter: (source) => {
    const relative = path.relative(packageDir, source);
    return relative !== 'tests' && !relative.startsWith(`tests${path.sep}`) && relative !== 'scripts' && !relative.startsWith(`scripts${path.sep}`);
  },
});
fs.mkdirSync(path.join(probePackage, 'node_modules'), { recursive: true });
fs.writeFileSync(path.join(probePackage, 'package.json'), JSON.stringify({
  name: 'agnostic-harness-authority-host-probe', version: '1.0.0', private: true, type: 'module', main: 'index.js',
  dsh: { bundle: { patch: './cordis.patch.yml' } },
}, null, 2));
fs.writeFileSync(path.join(probePackage, 'cordis.patch.yml'), "- insert:\n    - id: authority-host-proof-probe\n      name: 'agnostic-harness-authority-host-probe'\n");
fs.copyFileSync(path.join(here, 'authority-host-probe.mjs'), path.join(probePackage, 'index.js'));

function dshEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(DSH_PROFILE_DIR|DSH_SESSION_ID|DSH_WEB_URL|DEEPSEEK_|OPENAI_|ANTHROPIC_|API_KEY)/i.test(key)) delete env[key];
  }
  Object.assign(env, { ELECTRON_RUN_AS_NODE: '1', DSH_HOME: dshHome, DSH_PROFILE: 'headless', ...extra });
  return env;
}
function runDsh(args, { cwd = root, env = {}, timeout = 45000 } = {}) {
  const result = spawnSync(electron, [cli, ...args], { cwd, env: dshEnv(env), encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  return { status: result.status, signal: result.signal, stdout: result.stdout || '', stderr: result.stderr || '', error: result.error };
}
function must(result, label) {
  if (result.error && result.error.code === 'ETIMEDOUT') throw new Error(`${label} timed out`);
  if (result.status !== 0) throw new Error(`${label} exited ${result.status}\nSTDOUT:\n${result.stdout.slice(-3000)}\nSTDERR:\n${result.stderr.slice(-4000)}`);
  return result;
}

let reportPaths = [];
try {
  console.log(`installed DSH CLI: ${cli} (through ${electron})`);
  console.log('temporary DSH_HOME:', dshHome);
  // Actual installed launcher initializes the disposable profile and installs the copied package.
  const installed = must(runDsh(['plugin', '--profile', 'headless', 'add', packagedBridge], { cwd: workspace, timeout: 120000 }), 'install packaged bridge');
  const probeInstalled = must(runDsh(['plugin', '--profile', 'headless', 'add', probePackage], { cwd: workspace, timeout: 120000 }), 'install probe bundle');
  const profileDir = path.join(dshHome, 'profiles', 'headless');
  const profilePkg = JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8'));
  assert.ok(profilePkg.dsh.profile.bundles.includes('@agnostic-harness/dsh-bridge'), 'actual CLI registered packaged bridge bundle');
  assert.ok(profilePkg.dsh.profile.bundles.includes('agnostic-harness-authority-host-probe'), 'actual CLI registered proof probe bundle');
  assert.ok(fs.existsSync(path.join(profileDir, 'node_modules', '@agnostic-harness', 'dsh-bridge', 'lib', 'topology.mjs')), 'installed copy carries packaged topology');
  const workspaceYaml = fs.realpathSync.native(workspace).replace(/\\/g, '/');
  fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), [
    '# Disposable proof profile only: no model runner, explicit allowed workspace.',
    '- id: headless-runner',
    '  disabled: true',
    '- id: agnostic-harness-dsh-bridge',
    '  config:',
    '    allowedRoots:',
    `      - '${workspaceYaml}'`,
    '    namedRoster: false',
    '',
  ].join('\n'));

  const results = [];
  for (const phase of ['main', 'resume']) {
    const reportFile = path.join(root, `report-${phase}.json`);
    reportPaths.push(reportFile);
    const launched = runDsh(['--profile', 'headless', '--json', 'authority-host-proof'], {
      cwd: workspace, timeout: 45000,
      env: { AUTHORITY_HOST_PROOF_REPORT: reportFile, AUTHORITY_HOST_PROOF_WORKSPACE: workspace, AUTHORITY_HOST_PROOF_OUTSIDE: outsideWorkspace, AUTHORITY_HOST_PROOF_PHASE: phase },
    });
    if (!fs.existsSync(reportFile)) throw new Error(`${phase} probe produced no report (exit ${launched.status}, signal ${launched.signal})\nSTDOUT:\n${launched.stdout.slice(-3000)}\nSTDERR:\n${launched.stderr.slice(-5000)}`);
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    if (!report.ok) throw new Error(`${phase} probe failed:\n${report.error}\npassed checks: ${report.checks.join('; ')}\nHOST STDERR:\n${launched.stderr.slice(-5000)}`);
    if (launched.status !== 0) throw new Error(`${phase} probe exit ${launched.status}\nSTDERR:\n${launched.stderr.slice(-3000)}`);
    results.push(report);
    console.log(`${phase} phase: ${report.checks.length} checks passed`);
    for (const item of report.checks) console.log(`  PASS ${item}`);
  }
  console.log('INSTALLED HOST AUTHORITY PROOF PASSED (real app-boot services + actual guard/tool dispatch; synthetic agent records; no model/network)');
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(0);
} catch (error) {
  console.error('INSTALLED HOST AUTHORITY PROOF FAILED');
  console.error(error?.stack || error);
  for (const reportFile of reportPaths) {
    if (fs.existsSync(reportFile)) {
      const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
      console.error(`--- ${path.basename(reportFile)} ok=${report.ok} passed=${report.checks?.length ?? 0}`);
      for (const item of report.checks ?? []) console.error(`PASS ${item}`);
      if (report.error) console.error(report.error);
    }
  }
  console.error('temporary artifacts kept for diagnosis:', root);
  process.exit(1);
}
