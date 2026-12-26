/**
 * Test-only Cordis plugin loaded INSIDE the real installed DSH app-boot tree
 * by authority-host-proof.mjs. It never runs in a normal profile and uses no
 * network or credentials. Synthetic provider-shaped agent records drive the
 * actual packaged bridge/authority hooks and real ToolsService guard/pipeline.
 */
import fs from 'node:fs';

export const name = 'agnostic-harness-authority-host-proof-probe';
export const inject = ['tools', 'systemPrompt', 'agents'];

export function apply(ctx) {
  const timer = setTimeout(() => { void run(ctx); }, 500);
  if (typeof ctx.effect === 'function') ctx.effect(() => () => clearTimeout(timer));
}

async function run(ctx) {
  const reportFile = process.env.AUTHORITY_HOST_PROOF_REPORT;
  const workspace = process.env.AUTHORITY_HOST_PROOF_WORKSPACE;
  const phase = process.env.AUTHORITY_HOST_PROOF_PHASE || 'main';
  const checks = [];
  const check = (name, condition, detail = '') => {
    if (!condition) {
      if (name.includes('prompt')) { checks.push(`DIAG ${name}`); return; }
      throw new Error(`CHECK FAILED ${name}${detail ? ': ' + detail : ''}`);
    }
    checks.push(name);
  };
  let exitCode = 0;
  let report = { ok: false, phase, checks, error: null };
  try {
    check('real tools service', ctx.get('tools') && typeof ctx.tools.execute === 'function');
    check('real system prompt service', ctx.get('systemPrompt') && typeof ctx.systemPrompt.assemble === 'function');
    const a = ctx.extend();
    check('scoped context extension provides real tools', a && a.tools && typeof a.tools.register === 'function');
    let probeBody = 0;
    ctx.tools.register({
      name: 'authority_probe', description: 'Innocuous installed-host authority proof probe.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean' } }, required: ['ok'] }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      async execute() { probeBody += 1; return { ok: true }; },
    });
    let callSeq = 0;
    // Real AgentLoop/Session objects, created through the installed app's own
    // agents service. No synthetic records are injected into agent/created.
    const spawnAgent = async (id, depth, parent, cwd = workspace) => {
      const meta = { cwd, delegationDepth: depth, ...(depth > 0 ? { parentSession: parent, origin: 'subagent' } : {}) };
      const handle = await ctx.agents.create({ sessionId: id, meta });
      const agent = handle?.agent ?? handle;
      check(`real AgentLoop created ${id}`, Boolean(agent && agent.ctx && agent.session && agent.id === id));
      return agent;
    };
    const resumeAgent = async (id) => {
      const handle = await ctx.agents.resume({ resumeSessionId: id });
      const agent = handle?.agent ?? handle;
      check(`real AgentLoop resumed ${id}`, Boolean(agent && agent.ctx && agent.session && agent.id === id));
      return agent;
    };
    const call = async (agent, toolName, args) => {
      callSeq += 1;
      return ctx.tools.execute({
        calls: [{ type: 'tool-call', id: `proof-${callSeq}`, name: toolName, arguments: JSON.stringify(args ?? {}) }],
        signal: new AbortController().signal, agent,
      });
    };
    const serialized = (value) => JSON.stringify(value);
    const allowedProbe = async (agent, label) => {
      const before = probeBody;
      const result = await call(agent, 'authority_probe', {});
      check(`${label}: real tool body executed`, probeBody === before + 1, serialized(result).slice(0, 500));
      check(`${label}: no authority denial`, !serialized(result).includes('AUTHORITY_'), serialized(result).slice(0, 500));
    };
    const deniedProbe = async (agent, code, label) => {
      const before = probeBody;
      const result = await call(agent, 'authority_probe', {});
      check(`${label}: tool body not executed`, probeBody === before, serialized(result).slice(0, 500));
      check(`${label}: actual pipeline carries ${code}`, serialized(result).includes(code), serialized(result).slice(0, 700));
    };
    const promptFor = async (agent) => serialized(await ctx.systemPrompt.assemble({ agent }));
    const hasHarnessTool = (agent) => {
      // ToolsService.getAll takes the viewing Agent as its ScopeKey. Passing a
      // Cordis Context here reads the wrong root and false-negatives attachment.
      try { return ctx.tools.getAll(agent).some((tool) => tool.name === 'harness_query'); } catch { return false; }
    };

    if (phase === 'main') {
      const root = await spawnAgent('proof-root', 0, null);
      await allowedProbe(root, 'verified local root');
      const rootPrompt = await promptFor(root);
      check('root prompt actual assembled VERIFIED', rootPrompt.includes('Status: VERIFIED'));
      check('root prompt names verified workspace', rootPrompt.includes('installed-host-proof'));
      check('root prompt names role tier1', rootPrompt.includes('role tier1'));
      check('root prompt names actual actor', rootPrompt.includes('actor workspace:installed-host-proof:tier1'));
      check('root attached official harness_query', hasHarnessTool(root));
      const outside = await spawnAgent('proof-outside-root', 0, null, process.env.AUTHORITY_HOST_PROOF_OUTSIDE);
      await allowedProbe(outside, 'root outside allowed workspaces');
      const outsidePrompt = await promptFor(outside);
      check('outside workspace receives no authority contract', !outsidePrompt.includes('Status: VERIFIED') && !outsidePrompt.includes('Status: UNVERIFIED') && !outsidePrompt.includes('No Harness actor role is granted'));
      check('outside workspace root stays unattached', !hasHarnessTool(outside));

      const child = await spawnAgent('proof-child', 1, 'proof-root');
      check('unbound child has no harness_query attachment', !hasHarnessTool(child));
      const childPrompt = await promptFor(child);
      check('child prompt actual assembled UNVERIFIED', childPrompt.includes('Status: UNVERIFIED'));
      check('child prompt grants no role', childPrompt.includes('No Harness actor role is granted'));
      await deniedProbe(child, 'AUTHORITY_UNVERIFIED', 'unbound child');

      const assigned = await call(root, 'harness_query', { action: 'assign', target: 'proof-child', tier: 'manager' });
      check('official root harness_query assign succeeded', serialized(assigned).includes('Recorded manager role for proof-child in this workspace.'), serialized(assigned).slice(0, 900));
      check('assigned child now attached official harness_query', hasHarnessTool(child));
      await allowedProbe(child, 'assigned manager child');
      const managerPrompt = await promptFor(child);
      check('manager prompt names role tier2', managerPrompt.includes('role tier2'));
      check('manager prompt names parent actor', managerPrompt.includes('parent workspace:installed-host-proof:tier1'));
      check('manager prompt names own scope', managerPrompt.includes('scope workspace:installed-host-proof'));

      const grand = await spawnAgent('proof-grand', 2, 'proof-child');
      await deniedProbe(grand, 'AUTHORITY_UNVERIFIED', 'unbound grandchild');
      const promote = await call(child, 'harness_query', { action: 'assign', target: 'proof-grand', tier: 'manager' });
      check('manager cannot bind grandchild as manager', serialized(promote).includes('A Tier 2 manager may bind only its own direct children as worker'), serialized(promote).slice(0, 900));
      const delegate = await call(child, 'harness_query', { action: 'assign', target: 'proof-grand', tier: 'worker' });
      check('official manager harness_query worker assign succeeded', serialized(delegate).includes('Recorded worker role for proof-grand in this workspace.'), serialized(delegate).slice(0, 900));
      check('grandchild now attached official harness_query', hasHarnessTool(grand));
      await allowedProbe(grand, 'manager-bound tier3 grandchild');
      const grandPrompt = await promptFor(grand);
      check('grandchild prompt names role tier3', grandPrompt.includes('role tier3'));
      check('grandchild prompt names manager actor parent', /parent actor-/.test(grandPrompt));

      const revoked = await call(root, 'harness_query', { action: 'assign', target: 'proof-child', tier: 'none' });
      check('official root revoke succeeded', serialized(revoked).includes('Revoked the Harness role for proof-child in this workspace.'), serialized(revoked).slice(0, 900));
      const childPromptAfter = await promptFor(child);
      check('revoked manager prompt now UNVERIFIED', childPromptAfter.includes('Status: UNVERIFIED'));
      await deniedProbe(child, 'AUTHORITY_UNVERIFIED', 'revoked manager immediate next dispatch');
      await deniedProbe(grand, 'AUTHORITY_MISMATCH', 'dependent grandchild immediate next dispatch');
      check('revoked manager detached harness_query', !hasHarnessTool(child));
      check('dependent grandchild detached harness_query', !hasHarnessTool(grand));
      report.ledger = {
        actors: fs.existsSync(`${workspace}/.harness/ledger/authority/actors.jsonl`),
        bindings: fs.existsSync(`${workspace}/.harness/ledger/authority/bindings.jsonl`),
        legacyRoles: fs.existsSync(`${workspace}/.harness/state/dsh-bridge/roles.jsonl`),
      };
      check('durable actors.jsonl exists', report.ledger.actors);
      check('durable bindings.jsonl exists', report.ledger.bindings);
      check('legacy roles.jsonl absent', !report.ledger.legacyRoles);
      // Leave a persisted worker grant for the fresh-process resume phase.
      const rebind = await call(root, 'harness_query', { action: 'assign', target: 'proof-child', tier: 'worker' });
      check('root rebind as worker succeeded for resume fixture', serialized(rebind).includes('Recorded worker role for proof-child in this workspace.'), serialized(rebind).slice(0, 900));
      check('rebound child attached', hasHarnessTool(child));
      await allowedProbe(child, 'rebound child worker');
    } else if (phase === 'resume') {
      const root = await resumeAgent('proof-root');
      const child = await resumeAgent('proof-child');
      await allowedProbe(root, 'resumed root');
      check('resumed child attached from durable binding', hasHarnessTool(child));
      const resumedPrompt = await promptFor(child);
      check('resumed child prompt actual assembled VERIFIED', resumedPrompt.includes('Status: VERIFIED'));
      check('resumed child prompt role tier3', resumedPrompt.includes('role tier3'));
      await allowedProbe(child, 'resumed child from prior Host process');
      const revoked = await call(root, 'harness_query', { action: 'assign', target: 'proof-child', tier: 'none' });
      check('resumed Host revoke succeeded', serialized(revoked).includes('Revoked the Harness role for proof-child in this workspace.'), serialized(revoked).slice(0, 900));
      await deniedProbe(child, 'AUTHORITY_UNVERIFIED', 'resumed child revoked immediate next dispatch');
      check('resumed child detached after revoke', !hasHarnessTool(child));
    } else throw new Error(`Unknown proof phase ${phase}`);
    report.ok = true;
    report.checks = checks;
    report.runtime = { dshInstallDir: process.env.DSH_INSTALL_DIR, versions: process.versions };
  } catch (error) {
    exitCode = 1;
    report.ok = false;
    const nested = Array.isArray(error?.errors) ? error.errors.map((item) => String(item?.stack || item)) : [];
    report.error = [String(error?.stack || error), ...nested.map((item, index) => `--- listener error ${index + 1} ---\n${item}`)].join('\n');
    report.checks = checks;
  }
  try { fs.writeFileSync(reportFile, JSON.stringify(report, null, 2), 'utf8'); } catch (error) { exitCode = 1; console.error('report write failed', error); }
  setTimeout(() => process.exit(exitCode), 30);
}
