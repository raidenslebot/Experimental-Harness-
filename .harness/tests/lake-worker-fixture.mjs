// Deterministic local owner worker used by lake-runner tests. It is a real,
// separate OS process speaking the runner's stdin/stdout protocol; it makes no
// model call and never touches the active profile.
import fs from 'node:fs';

let text = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) text += chunk;
const job = JSON.parse(text);
const env = process.env;
if (env.LAKE_PROOF_LOG) {
  fs.appendFileSync(env.LAKE_PROOF_LOG, JSON.stringify({
    pid: process.pid, runnerPid: job.runnerPid, leaseId: job.lease.leaseId, itemId: job.item.id,
    owner: job.item.owner, ownerRole: job.item.ownerRole, lineageActor: job.item.lineageActor,
    workspace: job.item.workspace, domain: job.item.domain, attempt: job.lease.attempt, route: job.lease.route, text: job.item.text,
  }) + '\n');
}
if (env.LAKE_PROOF_CRASH_MARKER && !fs.existsSync(env.LAKE_PROOF_CRASH_MARKER)) {
  fs.writeFileSync(env.LAKE_PROOF_CRASH_MARKER, 'first attempt simulated worker crash\n');
  process.stderr.write('simulated local worker crash on first attempt\n');
  process.exit(3);
}
if (env.LAKE_PROOF_SLEEP_MS) await new Promise((resolve) => setTimeout(resolve, Math.max(1, Number(env.LAKE_PROOF_SLEEP_MS))));
if (env.LAKE_PROOF_ALWAYS_FAIL === '1') {
  process.stdout.write(JSON.stringify({ outcome: 'failed', error: 'observed local failure', usage: {} }) + '\n');
  process.exit(0);
}
const artifact = env.LAKE_PROOF_ARTIFACT;
if (artifact) fs.appendFileSync(artifact, `completed ${job.item.id} by ${job.item.owner} in pid ${process.pid}\n`);
let usage = {};
if (env.LAKE_PROOF_USAGE) { try { usage = JSON.parse(env.LAKE_PROOF_USAGE); } catch { process.exit(4); } }
process.stdout.write(JSON.stringify({
  outcome: 'accepted', evidence: `local worker ${job.item.owner} (pid ${process.pid}) completed ${job.item.id}${artifact ? `; artifact ${artifact}` : ''}`,
  usage, quality: 0.93,
}) + '\n');
