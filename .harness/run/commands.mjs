// The harness in the hands of a mind. Every command answers in a few lines, and one call may carry many of them.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { caller, within } from '../core/call.mjs';
import { count } from '../lead/meter.mjs';
import { abs, cost, HOME, now, parseArgs, list, plural, Problem, read, readJson, rel, ROOT, splitLine, STATE } from '../core/util.mjs';
import { value } from '../core/values.mjs';
import { isOff } from '../off.mjs';
import { logError } from './memo.mjs';
import { part } from './parts.mjs';
import { task } from './task.mjs';
import { adapters } from '../know/index.mjs';

const said = (a, from = 0) => a._.slice(from).join(' ').trim();
// The longer text that came with a command, from the call or from the pipe.
// Text that came in through a pipe. A pipe that stays open with no text would hold the command for ever, so after a short silence it counts as empty.
const PIPE_SILENCE = 2000;
const piped = () => new Promise((done) => {
  let text = '', timer = null;
  const onData = (d) => { text += d; clearTimeout(timer); timer = setTimeout(finish, PIPE_SILENCE); };
  const finish = () => { clearTimeout(timer); process.stdin.off('data', onData); process.stdin.off('end', finish); process.stdin.off('error', finish); process.stdin.pause(); done(text.replace(/^\uFEFF/, '')); };
  process.stdin.setEncoding('utf8'); process.stdin.on('data', onData); process.stdin.on('end', finish); process.stdin.on('error', finish);
  timer = setTimeout(finish, PIPE_SILENCE);
});
const given = async () => { const w = caller(); if (w.resident) return w.text || ''; if (process.stdin.isTTY) return ''; return piped(); };
const act = (a, actions, use) => { const f = actions[a._[0]]; if (!f) throw new Problem(use); return f(); };
const tier1 = () => {
  if (caller().id) throw new Problem('Only tier 1 does that. Tell your lead what you found.');
  if (caller().unsure) throw new Problem('Only tier 1 does that, and nobody can say whose step this is: it came out of a script, or the shell put its words together. Write the command out word for word in a step of your own, with a longer text behind <<\'EOF\', or ask through the tool h.');
};

export const commands = {
  // The lake: durable intake, deterministic ownership routing and zero-token waiting
  lake: { use: 'lake submit "<raw>" [--key id] [--source human] [--workspace id] [--domain name] | lake serve [--json] | lake stop | lake cancel <W-id|lease> "<reason>" | lake run [--json] | lake tick [--worker name] [--json] | lake complete <lease> --evidence "..." [--usd n] [--tokens n] [--quality n] | lake fail <lease> "<reason>" [--usd n] [--tokens n] | lake decide <W-id> "<decision>" | lake report [--json] | lake brief', flags: ['json'], run: async (a) => {
    const m = await part('lake'), action = a._[0];
    const num = (v) => (v === undefined || v === null || v === '' || v === true ? undefined : Number(v));
    const evidence = () => (a.evidence !== undefined && a.evidence !== true ? String(a.evidence) : said(a, 2));
    if (action === 'submit') {
      const text = said(a, 1) || await given(); if (!text.trim()) throw new Problem('Give the raw human words as the argument or through stdin.');
      const r = m.submit({ text, source: a.source || 'human', dedupeKey: a.key === true ? undefined : a.key, context: { ...(a.workspace && a.workspace !== true ? { workspace: a.workspace } : {}), ...(a.domain && a.domain !== true ? { domain: a.domain } : {}) } });
      try { (await part('lakeRunner')).ensureRunner({ lake: m.lake() }); } catch { /* durable intake already succeeded */ }
      return `Lake ${r.duplicate ? 'already holds' : 'recorded'} ${r.submission.id} at ${r.submission.at} from ${r.submission.source}; raw words, seq ${r.submission.seq}.`;
    }
    if (action === 'tick') {
      const r = m.tick({ worker: a.worker && a.worker !== true ? a.worker : 'owner-runner' });
      if (a.json) return JSON.stringify(r);
      return r.started ? `Leased ${r.lease.leaseId}: ${r.lease.itemId} -> ${r.lease.owner} (${r.lease.ownerRole}) [P${r.lease.priority}] route ${r.lease.route} estimate $${r.lease.estimate.usd}; ${r.lease.text}` : `Nothing started: ${r.waiting}.`;
    }
    if (action === 'complete' || action === 'fail') {
      const leaseId = a._[1]; if (!leaseId) throw new Problem(`lake ${action} needs a lease id.`);
      const outcome = action === 'complete' ? 'accepted' : 'failed';
      const r = m.recordResult({ leaseId, outcome, evidence: evidence(), error: outcome === 'failed' ? evidence() || 'worker reported failure' : null, actualUsd: num(a.usd), actualTokens: num(a.tokens), quality: num(a.quality) });
      return `${r.outcome} recorded against ${r.itemId} (attempt ${r.attempt}); item is ${r.status}.`;
    }
    if (action === 'decide') { const id = a._[1]; const decision = said(a, 2); if (!id || !decision) throw new Problem('lake decide needs a work item id and the decision.'); const r = m.decide(id, decision, { by: 'human' }); return `Authority decision recorded for ${r.itemId}; item is ${r.status}.`; }
    if (action === 'serve') { const r = await (await part('lakeRunner')).serve({ lake: m.lake() }); return JSON.stringify(r); }
    if (action === 'stop') { const r = (await part('lakeRunner')).stopResident({ lake: m.lake() }); return `Lake resident stop requested (${r.file}).`; }
    if (action === 'cancel') { const id = a._[1]; if (!id) throw new Problem('lake cancel needs a work item id or active lease id.'); const r = m.lake().cancel(id, { by: 'human', reason: said(a, 2) || 'cancelled by human' }); return `Cancelled ${r.itemId}${r.already ? ' (already terminal)' : ''}.`; }
    if (action === 'run') {
      const r = await (await part('lakeRunner')).runOnce();
      if (a.json) return JSON.stringify(r);
      return `Lake runner: ${r.handled.length} handled, ${r.spawned} worker process${r.spawned === 1 ? '' : 'es'}, waiting ${r.waiting}; accepted ${r.report.items.completed}/${r.report.items.total}, failed ${r.report.items.failed}, queued ${r.report.items.queued}.`;
    }
    if (action === 'report') { const r = m.report(); return a.json ? JSON.stringify(r) : JSON.stringify(r, null, 2); }
    if (action === 'brief' || !action) return m.brief();
    throw new Problem(commands.lake.use);
  } },
  // Research loop: deterministic internet-need triage, then tiered collector/verifier waves with evidence cache and accounting.
  research: { use: 'research triage "<question>" [--claims "C1: claim | C2: claim"] [--local evidence.json] [--json] | research run "<question>" --adapter adapter.mjs [--claims ...] [--local evidence.json] [--policy policy.json] [--cache cache.json] [--id R-id] [--json]', flags: ['json'], run: async (a) => {
    const m = await part('research'), action = a._[0];
    if (!['triage', 'run'].includes(action)) throw new Problem(commands.research.use);
    const text = said(a, 1) || await given(); if (!text.trim()) throw new Problem('research needs a question or task text.');
    const jsonFile = (flag, label) => { if (flag === undefined) return null; if (flag === true) throw new Problem(`research ${label} needs a JSON file path.`); return JSON.parse(read(abs(String(flag))).replace(/^\uFEFF/, '')); };
    let claims;
    if (a.claims !== undefined) {
      if (a.claims === true) throw new Problem('research --claims needs JSON or "C1: claim | C2: claim".');
      try { claims = JSON.parse(String(a.claims)); } catch { claims = String(a.claims).split('|').map((part) => { const at = part.indexOf(':'); return at < 0 ? { text: part.trim() } : { id: part.slice(0, at).trim(), text: part.slice(at + 1).trim() }; }).filter((c) => c.text); }
    }
    const localEvidence = jsonFile(a.local, '--local') || [];
    const policyFile = a.policy && a.policy !== true ? abs(String(a.policy)) : path.join(abs('.harness/ledger/research'), 'policy.json');
    const policy = fs.existsSync(policyFile) ? JSON.parse(read(policyFile).replace(/^\uFEFF/, '')) : jsonFile(a.policy, '--policy') || {};
    const cacheFile = a.cache && a.cache !== true ? abs(String(a.cache)) : path.join(STATE, 'research', 'cache.json');
    const cache = new m.EvidenceCache({ file: cacheFile });
    const task = { id: a.id && a.id !== true ? String(a.id) : `R-${Date.now().toString(36)}`, text, materialClaims: claims, asOf: a['as-of'] && a['as-of'] !== true ? String(a['as-of']) : undefined };
    if (action === 'triage') {
      const r = m.triageResearch({ task, localEvidence, cache, policy });
      if (a.json) return JSON.stringify(r);
      return `Research internet: ${r.needInternet ? 'needed' : 'not needed'}; why: ${r.reasons.map((x) => x.code).join(', ')}; material claims ${r.claims.length}; local/cache usable ${r.localEvidenceUsed.length}; paid calls 0.`;
    }
    if (!a.adapter || a.adapter === true) throw new Problem('research run needs --adapter <module.mjs> exporting collector(brief) and verifier(request); no live web adapter is bundled, so no paid or fabricated run occurs without one.');
    const mod = await import(pathToFileURL(abs(String(a.adapter))).href);
    const adapter = mod.default ?? mod;
    if (typeof adapter.collector !== 'function' || typeof adapter.verifier !== 'function') throw new Problem('research adapter must export collector(brief) and verifier(request) functions.');
    const report = await m.runResearch({ task, collector: adapter.collector, verifier: adapter.verifier, policy, cache, localEvidence });
    const dir = path.join(STATE, 'research', 'reports'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${String(report.task).replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80)}-${Date.now()}.json`);
    fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n', 'utf8');
    if (a.json) return JSON.stringify({ ...report, reportFile: file });
    return `Research ${report.status}: ${report.stopReason}${report.stopDetail ? ` (${report.stopDetail})` : ''}; material coverage ${report.materialCoverage.covered}/${report.materialCoverage.total}; accepted evidence ${report.evidence.length}; residual gaps ${report.gaps.length}; actual USD ${report.spend.usdUnknownCalls ? `${report.spend.actualUsdKnown} known + ${report.spend.usdUnknownCalls} unknown` : report.spend.actualUsdKnown}; charged USD ${report.spend.chargedUsd}; report ${file}`;
  } },
  // Truthful work receipts: intent is queued, only an OS PID / exit / good done marker / tool result can prove more.
  work: { use: 'work status [--json] [--repo <path> ...] | work dispatch <id> --to <owner> --title "<what>"', flags: ['json'], run: async (a) => {
    const m = await part('work'), action = a._[0] ?? 'status';
    if (action === 'dispatch') {
      const id = a._[1]; if (!id) throw new Problem('work dispatch needs a work id.');
      const e = new m.WorkLedger().dispatch({ workId: id, owner: a.to && a.to !== true ? String(a.to) : null, title: said(a, 2) || (a.title && a.title !== true ? String(a.title) : id), by: 'root', source: 'instruction' });
      return `Work ${e.workId}: QUEUED — not started. Instruction/dispatch recorded only; no process/test evidence exists yet.`;
    }
    if (action === 'status') {
      const extra = Array.isArray(a.repo) ? a.repo : a.repo && a.repo !== true ? [a.repo] : [];
      const p = m.safeWorkProjection({ repos: [ROOT, ...extra.filter((r) => typeof r === 'string' && r.trim())] });
      return a.json ? JSON.stringify(p) : m.workText(p);
    }
    throw new Problem(commands.work.use);
  } },
  // Many steps in one, and only the result comes back
  do: { heavy: true, about: async () => (await import('./program.mjs')).ABOUT, use: 'do [--as <name>]  runs a program, given as the text, that takes many steps by itself: searches, reads, asks a reader, runs, edits, compares, loops. Only what it returns comes back. h help do', run: async (a) => (await import('./program.mjs')).program(await given(), a) },
  // Finding things without guessing or reading whole files
  find: { use: 'find <name>  declarations: Owner.Name, the start of a name, or words. --in <folder> --kind class,method', run: async (a) => (await part('search')).find(said(a), a) },
  show: { use: 'show <Owner.Name | file:line | file:10-40 | file#Name>  just that code. --all --pick <n>', flags: ['all'], run: async (a) => (await part('search')).show(said(a), a) },
  uses: { use: 'uses <name or text>  where it occurs, declaring file first. --in <folder>', flags: ['case'], run: async (a) => (await part('search')).uses(said(a), a) },
  outline: { use: 'outline <file>  its declarations with line numbers, and its digest', run: async (a) => (await part('search')).outline(said(a), a) },
  tree: { use: 'tree <type>  what it derives from and what derives from it. --link <kind>', run: async (a) => (await part('search')).tree(said(a), a) },
  path: { use: 'path <part of a name, or a pattern such as src/**/*.cs>  real file paths', run: async (a) => (await part('search')).paths(said(a), a) },
  map: { use: 'map [folder]  what is where, biggest first', run: async (a) => (await part('search')).map(said(a) || '.', a) },
  pack: { use: 'pack "<task>"  what the index knows about the names in a task', run: async (a) => (await part('search')).pack(said(a), a) },
  more: { use: 'more <id> [10-40 | <words>]  the full text behind something shortened, word for word', run: async (a) => (await part('trim')).more(a._[0], said(a, 1), a) },
  note: { use: 'note <file> "<digest>"  what a large file is for and where its important parts are; the next reader gets it first', run: async (a) => (await part('notes')).addNote(a._[0], said(a, 1)) },
  index: { use: 'index  brings the index up to date. --full builds it from nothing', heavy: true, flags: ['full'], run: async (a) => { const r = await (await part('index')).buildIndex({ full: !!a.full, log: (m) => process.stderr.write(`${m}\n`) }); return `${plural(r.files, 'file')}, ${plural(r.symbols, 'declaration')}: ${r.added} new, ${r.changed} changed, ${r.removed} gone, ${(r.ms / 1000).toFixed(1)} s`; } },
  // Proving
  check: { use: 'check <file | ->  tests a report against the files: paths, lines, quotes, names, unproven wording', run: async (a) => { const t = a._[0] && a._[0] !== '-' ? read(abs(a._[0])) : await given(); if (!t) throw new Problem('Give a file, or the text itself.'); const bad = await (await part('check')).checkText(t, { cwd: ROOT }); return bad.length ? bad.map((x) => `- ${x}`).join('\n') : 'Nothing in it is plainly wrong: what it names and can be looked up here exists. That proves nothing right; it only rules out invented references.'; } },
  coverage: { use: 'coverage "<pattern>"  which of these files were really opened. --session <id>', run: coverage },
  // Solving
  try: { heavy: true, use: 'try start "<problem>" --target "<what perfect looks like>" --measure "<command, count or comparison>" | try log <P-id> "<what changed>" --score <0-100> --by "<how measured>" --gaps "<still wrong>" [--better "<other way>"] | try show, brief, done, reopen <P-id>', run: attempt },
  why: { use: 'why <P-id> "<cause>" [--of <C-id>] [--proof "<path:line or command>"], or --root | --fixed | --refuted <C-id> --proof "..."', run: async (a) => (await part('ledger')).why(a._[0], said(a, 1), a) },
  guess: { use: 'guess add "<guess>" --test "<cheapest check that would disprove it>" [--for <P-id>] | kill <G-id> "<evidence>" | confirm <G-id> "<evidence>" | list', flags: ['all'], run: async (a) => { const { guess } = await part('ledger'); return act(a, { add: () => guess.add(said(a, 1), a), kill: () => guess.settle(a._[1], 'dead', said(a, 2)), confirm: () => guess.settle(a._[1], 'fact', said(a, 2)), list: () => guess.list(a.all) }, commands.guess.use); } },
  dream: { use: 'dream start "<what should become possible>" | add "<about>" (dreams as the text) | cross | kill <D-id> "<evidence>" | survives <D-id> "<evidence>" | list', run: async (a) => { const d = await part('dream'); return act(a, { start: () => d.start(said(a, 1)), add: async () => d.add(said(a, 1), await given()), cross: () => d.cross(), kill: () => d.settle(a._[1], 'dead', said(a, 2)), survives: () => d.settle(a._[1], 'survived', said(a, 2)), list: () => d.list() }, commands.dream.use); } },
  decide: { use: 'decide "<decision>" --why "<reason>"', run: async (a) => (await part('ledger')).decide(said(a), a.why === true ? '' : a.why) },
  snap: { heavy: true, use: 'snap "<what this state is>"  keeps the current files, so that nothing is lost by trying', run: async (a) => (await part('ledger')).snap(said(a)) },
  away: { use: 'away <exact name> [<more>...]  takes files or folders out of the project; they can be taken back | away list  what is away, and where', run: async (a) => { const w = await part('away'), other = Object.keys(a).find((k) => k !== '_'); if (a._.length === 1 && a._[0] === 'list') return w.list(a.budget); if (other) throw new Problem(`--${other} is no name. If a file is called that, write ./--${other}`); if (!a._.length) throw new Problem(commands.away.use); return w.away(a._); } },
  space: { use: 'space  shows the room on the drive and what the harness made in the temp folder | space clear  moves that into the harness\'s bin | space back <id>  takes it back', run: async (a) => (await import('../prove/space.mjs')).run(a._) },
  back: { use: 'back <id>  puts what was moved away where it came from', run: async (a) => (await part('away')).back(a._[0]) },
  now: { use: 'now  what the next conversation starts from; with text it is replaced', run: async (a) => { const l = await part('ledger'), t = said(a) || await given(); return t.trim() ? l.setNow(t) : l.resume(a.budget ? Number(a.budget) : undefined) || 'Nothing recorded yet.'; } },
  // Learning
  eyes: { use: 'eyes mark <picture> <0-10> [--note "..."] | eyes marks | eyes ask --new <state>=<picture> (repeat) --of <file> (repeat)', run: async (a) => { const m = await part('eyes'); const [c, ...rest] = a._; if (c === 'marks') return m.marks().map((x) => `${x.score} ${x.file}`).join('\n') || 'No marks yet.'; if (c === 'mark') { tier1(); return m.mark(rest[0], rest[1], a.note || ''); } if (c === 'ask') { const news = Object.fromEntries(list(a.new).map((x) => x.split('=')).map(([s, ...p]) => [s, p.join('=')])), r = m.ask(news, list(a.of)); if (r.refuse) throw new Problem(r.refuse); return r.brief; } throw new Problem('eyes mark | eyes marks | eyes ask'); } },
  learn: { use: 'learn "<rule in one sentence>" --id <short-name> --when "<situation>" --proof "<evidence>" [--scope agnostic|user] [--files a,b] [--body "..."] [--expires 2027-01-31]', flags: ['force'], run: async (a) => { const r = (await part('lessons')).add(said(a), a); return `Recorded as "${r.id}" (${r.status}, ${r.scope}).${r.scope === 'agnostic' ? ' The Agnostic Harness gets it with the next exchange.' : ''}`; } },
  lessons: { use: 'lessons [words] | helped <id> | wrong <id> "<why>" | trust <id> | retire <id>', run: async (a) => { const l = await part('lessons'), id = a._[1]; const f = { helped: () => l.helped(id), wrong: () => l.wrong(id, said(a, 2)), trust: () => { tier1(); return l.trust(id); }, retire: () => l.retire(id) }[a._[0]]; return f && id ? f() : l.listing(said(a)); } },
  gold: { use: 'gold [words]  why minds end up doing what they do, what controls it and why that works | gold add <id>, with end, why, control, works, proof, grade as lines of text', run: async (a) => { const g = await part('gold'); return a._[0] === 'add' ? g.add(a._[1], await given()) : g.gold(said(a)); } },
  library: { use: 'library <words>  searches collected skills, roles and commands | library use <skill>  copies one into this project', run: async (a) => { const l = await part('library'); return a._[0] === 'use' ? l.use(a._[1]) : l.library(said(a), a); } },
  harvest: { use: 'harvest  hands over what an older conversation learned: lines fact, trap, rule, decision, open, next as the text', run: async () => (await part('takeover')).harvest(await given(), caller()) },
  // Listening
  review: { use: 'review <M-id>  prints a message and the review form; with the review as the text, checks and stores it', run: async (a) => { tier1(); return task('review', a._[0], await given()); } },
  human: { use: 'human  what they praise, complain about, asked for and decided, how well they are foreseen, how the score moved | human facts <M-id> | human import <file>', run: async (a) => { const k = await part('knowing'); return a._[0] === 'facts' ? k.facts(a._[1]) : a._[0] === 'import' ? (await part('record')).importMessages(abs(a._[1] || '')) : k.profile(); } },
  said: { use: 'said "<words>"  everything the human ever said about it, word for word, newest first | said <M-id>  one message whole | said  the newest', run: async (a) => (await part('said')).said(said(a), a) },
  asks: { use: 'asks  open requests | asks done <A-id> "<proof>" | asks dropped <A-id> "<their words>"', run: async (a) => { const s = await part('score'); if (a._[0]) { tier1(); return s.settle(a._[1], a._[0] === 'done' ? 'done' : 'dropped', said(a, 2)); } return s.openAsks().map((x) => `${x.id} ${x.text} ("${x.quote}")`).join('\n') || 'No open requests.'; } },
  voice: { use: 'voice  the lines | voice add <id> "<line>" --for human,worker | voice retire <id>', run: async (a) => (await part('voice')).voice(a._[0], a._[1], said(a, 2), a) },
  // Leading
  minds: { use: 'minds  slots, the bank and who is doing what, one line each. --all with those who are finished', flags: ['all'], run: async (a) => `${(await part('bank')).list()}\n${(await part('minds')).agents(a)}` },
  roster: { use: 'roster  this workspace and the named minds with their saved characters, as read-only JSON for live surfaces', run: async () => JSON.stringify((await part('bank')).rosterDocument()) },
  ground: { use: 'ground  who may change what right now, and who has changed what in a copy | ground <file, file#Name, src/ui/**>  whether that is free', run: async (a) => { const g = await part('ground'), w = caller(), names = g.claimed(`Changes: ${said(a)}`); if (!names.length) return g.listing(w.session); const { places, unclear } = await g.places(names), { same, near } = g.met(places, { session: w.session, giver: w.id }); return [...unclear, ...(same.length ? ['Not free:', ...g.told(same)] : ['Free.']), ...(near.length ? ['In the same files, in other parts:', ...g.told(near)] : [])].join('\n'); } },
  summon: { use: 'summon "<Name>" --tier manager|worker|artist|dreamer --field "<what they are for>"  calls somebody into being; the character is the text', run: async (a) => (await part('bank')).summon(said(a), a, await given()) },
  adopt: { use: 'adopt <id> "<Name>" --tier <tier> --field "<what they know>"  gives a name to a mind that has none; the character is the text', run: async (a) => (await part('bank')).adopt(a._[0], said(a, 1), a, await given(), caller()) },
  arm: { use: 'arm <Name>  wakes somebody from the bank with all they know. --light  character only, the rest through recall', flags: ['light'], run: async (a) => { tier1(); return (await part('bank')).arm(said(a), a, caller()); } },
  bank: { use: 'bank  who is there | bank <Name>  puts a primed mind away whole', run: async (a) => { const b = await part('bank'); if (!a._.length) return b.list(); tier1(); return b.bank(said(a), a.why); } },
  merge: { use: 'merge <Name> <into Name>  two become one; what both knew stays findable. The text may say what is carried over', run: async (a) => { tier1(); return (await part('bank')).merge(a._[0], a._[1], await given()); } },
  delete: { use: 'delete <Name> "<why>"  takes the least valuable out of a full bank', run: async (a) => { tier1(); return (await part('bank')).remove(a._[0], said(a, 1)); } },
  recall: { use: 'recall <Name> "<words>"  word for word out of everything they ever read, did and said, without waking them | recall me "<words>"  the same out of your own past, also what was condensed away', run: async (a) => (a._[0] === 'me' ? mine(said(a, 1), a) : (await part('bank')).recall(a._[0], said(a, 1), a)) },
  handover: { use: 'handover <Name or id>  the task word for word and everything done so far, for whoever goes on with it', run: async (a) => (await part('handover')).handover(said(a), caller()) },
  rest: { use: 'rest <Name or id> "<why>"  they finish the step they are in, report and stay primed. Nobody is ever ended', run: async (a) => (await part('bank')).rest(a._[0], said(a, 1), readJson(path.join(STATE, 'done.json'), {}).ok) },
  deepseek: { use: 'deepseek  who answers new tier 2 and tier 3 minds right now, why, until when, and what it has cost | deepseek on, off, auto, stop: the human\'s own hand', run: async (a) => {
    const d = await part('deepseek'), to = a._[0]; if (!to) return d.report((await part('seats')).lines());
    if (!['on', 'off', 'auto', 'stop'].includes(to)) throw new Problem(commands.deepseek.use);
    if (caller().resident || caller().unsure || caller().id) throw new Problem(`That switch belongs to the human: they write "deepseek ${to}" in the chat. Yours are the values deepseek.five and deepseek.week: from which share on the plan counts as low.`);
    return to === 'stop' ? (await part('seats')).halt() : d.switchTo(to);
  } },
  wait: { use: 'wait  for whoever leads below tier 1: the next report of those who work for you on DeepSeek, as soon as it is there', run: async () => (await part('seats')).wait(caller()) },
  heat: { use: 'heat  who is still warm, how full they are, and what cold starts have cost', run: async () => (await part('heat')).heat(caller()) },
  watch: { use: 'watch  speaks only when somebody is stuck or the pace leaves the plan; run it with the Monitor tool: node .harness/h.mjs watch', shell: true, run: async () => { await (await part('usage')).checkClock(); return (await part('minds')).watch((t) => fs.writeSync(1, `${t}\n`)); } },
  // Steering
  values: { use: 'values [start of a name]  everything tier 1 decides, what it means and why it was chosen | values set, with lines "name = number | why" as the text', run: values },
  usage: { use: 'usage  the five-hour and the weekly limit, their real reset times, the pace and what to do | usage set <percent> --resets <time> [--week <percent> --week-resets <time>]', run: async (a) => { const u = await part('usage'); await u.checkClock(); if (!caller().resident) u.estimate(); return a._[0] === 'set' ? u.setReading(a._[1], { resets: a.resets, week: a.week, weekResets: a['week-resets'] }) : [u.report({ detail: true }), (await part('watchman')).watchLine((await part('minds')).look())].join('\n'); } },
  focus: { use: 'focus harness "<what>" | focus work "<what>"  what the tokens go to from now on', run: async (a) => { const f = await part('focus'); if (!a._[0]) return f.shareText(); tier1(); return f.setFocus(a._[0], said(a, 1)); } },
  stats: { use: 'stats  tokens, cost, failures, repeated reading, and the hours managers stood still with their starts. --days <n> --session <id>', heavy: true, run: async (a) => (await part('meter')).stats(a) },
  economy: { use: 'economy [report] | economy routes [--class <kind>] [--min-attempts <n>] [--days <n>] | economy attempts [--session <id>] [--limit <n>] | economy record "<task-id>" --tier <1|2|3> --model "<name>" --result accepted|rejected [--attempt <captured-id> | --session <dsh-session-id> | --tokens <n>] [--provider "<name>"] [--class <kind>] [--effort low|medium|high|xhigh|max] [--score <0-100>] [--usd <amount>] [--by "<who>"] [--note "<why>"] | economy list [--task <id>]  joins accepted/rejected outcomes to captured turns or sessions and their real token and money cost', run: async (a) => (await part('economy')).economyCommand(a) },
  account: { use: 'account  what tier 1 paid for in the last hours and what its steps were for, the largest share first. --hours <n> --session <id>', run: async (a) => (await part('account')).report(a) },
  weight: { use: 'weight  what every conversation and mind carries before any work', heavy: true, run: async () => (await part('setup')).weight() },
  price: { use: 'price <seat> --in <$> --read <$> --write <$> --out <$> --source <url>  per million', run: async (a) => (await part('meter')).setPrice(a._[0], a) },
  // Growing
  improve: { use: 'improve  where the harness is weak, from evidence | improve start "<weakness>" --case tests/<name>.test.mjs --expect "<what gets measurably better>" [--for <M-id>] | improve check <H-id> | improve drop <H-id> "<lesson>" | improve history | improve answer <M-id> --change <H-id> --test tests/<name>.test.mjs | improve answer <M-id> --impossible "<one line why no check can exist>" | improve adopt <commit> --case tests/<name>.test.mjs --expect "<what gets measurably better>"', heavy: true, flags: ['outside'], run: async (a) => { const i = await part('improve'); if (a._[0]) tier1(); return a._[0] ? act(a, { start: () => i.begin(said(a, 1), a), check: () => i.check(a._[1], a), drop: () => i.drop(a._[1], said(a, 2)), history: () => i.history(), answer: () => i.answer(a._[1], a), adopt: () => i.adopt(a._[1], a) }, commands.improve.use) : i.targets(); } },
  sync: { use: 'sync  exchanges improvements with the Agnostic Harness. --dry only says what would happen', heavy: true, flags: ['dry'], run: async (a) => (await part('sync')).sync(a) },
  pull: { hidden: true, use: 'pull  automatic accepted parent-to-child pull only', run: async () => (await part('sync')).pullAccepted() },
  promote: { hidden: true, use: 'promote  automatic reusable child-to-parent promotion only', run: async () => (await part('sync')).promoteAccepted() },
  auto: { hidden: true, use: 'auto  automatic parent pull and reusable child promotion, one after the other', run: async () => {
    const s = await part('sync'), out = [];
    try { out.push(await s.pullAccepted()); } catch (e) { out.push(`Automatic pull failed: ${e?.message || e}`); }
    try { out.push(await s.promoteAccepted()); } catch (e) { out.push(`Automatic promotion failed: ${e?.message || e}`); }
    try { fs.writeFileSync(path.join(STATE, 'auto-inherit.last'), `${Date.now()} ${Math.random()}\n`); } catch { /* only a trigger marker */ }
    return out.filter(Boolean).join('\n');
  } },
  share: { heavy: true, use: 'share <file under .harness>  makes it part of the harness that every project gets', run: async (a) => (await part('sync')).share(a._[0] || '') },
  install: { use: 'install "<project folder>" --name "<Project> Harness"  puts this harness into another project; --library copies the library too', heavy: true, flags: ['force', 'library'], run: async (a) => (await part('setup')).install(a._[0], a) },
  setup: { heavy: true, use: 'setup  makes this folder ready: settings, roles, the running process, the index', run: async () => (await part('setup')).setup() },
  doctor: { use: 'doctor  checks the installation', heavy: true, run: async () => (await part('setup')).doctor() },
  repair: { use: 'repair  writes everything the app reads again, from the harness\'s own sources', heavy: true, run: async () => (await part('setup')).repair() },
  light: { use: 'light on | off  puts the light mode into the app, or takes it out again', heavy: true, run: async (a) => (await part('setup')).light(a._[0]) },
  test: { use: 'test [file]  the harness\'s own tests', heavy: true, run: async (a) => { const { node, TESTS } = await part('gate'); const r = node(ROOT, ['--test', '--test-reporter=tap', ...(a._.length ? a._ : [TESTS])]), out = `${r.stdout}`; const n = +/^# pass (\d+)/m.exec(out)?.[1]; if (r.status || !n) throw new Problem(out.split('\n').filter((l) => /^\s*(?:not ok|error:|code:|location:)/.test(l)).join('\n') || `${out}${r.stderr}`); return `${plural(n, 'test')} passed.`; } },
  // The human's own switch and window
  panel: { hidden: true, use: 'panel  everything at a glance, as data', run: async () => JSON.stringify((await import('../lead/panel.mjs')).panel()) },
  switch: { hidden: true, use: 'switch off | on | deepseek on, off or auto | rest <name> | wake <name> | slots manager|worker <n>  the human\'s own hand', run: async (a) => { if (caller().resident) throw new Problem('That switch belongs to the human. Yours are h rest and h values.'); return (await import('../lead/panel.mjs')).hand(...a._); } },
  help: { use: 'help [command]', run: (a) => help(a._[0]) },
  background: { hidden: true, use: 'background', run: background },
};
// What this project's own adapters bring along. They come after the harness's own and never take one of its names.
export async function extra() {
  const out = new Map();
  for (const a of await adapters()) for (const [name, c] of Object.entries(a.commands || {})) {
    if (commands[name] || out.has(name)) throw new Problem(`The adapter ${a.name} brings a command "${name}", but that name is taken.`);
    if (typeof c?.run !== 'function' || !c.use) throw new Problem(`The command "${name}" of the adapter ${a.name} needs "use" and "run".`);
    out.set(name, c);
  }
  return out;
}
export async function help(name) {
  const more = await extra().catch(() => new Map()), c = name && (commands[name] || more.get(name));
  if (c) return `h ${c.use}${c.about ? `\n${await c.about()}` : ''}`;
  return `${[...Object.values(commands), ...more.values()].filter((c) => !c.hidden).map((c) => c.use).join('\n')}\nEvery answer keeps to the size tier 1 decided; --budget <tokens> changes that for one call.`;
}
async function mine(query, a) {
  const w = caller(), { agentFile } = await part('transcript');
  if (!w.transcript) throw new Problem('This looks through the conversation that asks, and nobody can say which conversation this is. The same command in a shell of that conversation works: node .harness/h.mjs recall me "<words>"');
  if (!query) throw new Problem('Write: h recall me "<words>"');
  return (await part('recall')).look([w.id ? agentFile(w.transcript, w.id) : w.transcript], query, a);
}
async function attempt(a) {
  const l = await part('ledger'), id = a._[1];
  return act(a, { start: () => l.start(said(a, 1), a), log: () => l.log(id, said(a, 2), a), done: () => l.done(id, said(a, 2), a), reopen: () => l.reopen(id, said(a, 2)), show: () => l.show(id), brief: () => l.brief(id), list: () => l.open().problems.map(l.status).join('\n') || 'No open problems.' }, commands.try.use);
}
async function values(a) {
  const v = await part('values');
  if (a._[0] !== 'set') return `${v.listing(await (caller().valuesEvidence?.() || task('evidence')), said(a))}\nDecide with: h values set, and lines "name = number | why" as the text`;
  tier1();
  const lines = said(a, 1) || await given();
  if (!lines.trim()) throw new Problem('Give lines of the form: name = number | why');
  const { out, bad } = v.decideMany(lines), forApp = out.some((o) => v.definitions()[o.split(' =')[0]]?.app), written = forApp ? (await part('host')).generate() : '';
  if (bad.length) throw new Problem([...out.map((o) => `Decided: ${o}`), ...bad].join('\n'));
  const left = v.undecided();
  return [`Decided: ${out.join(', ')}.`, written, left.length ? `Still undecided: ${left.join(', ')}` : 'Everything is decided. Decide again whenever the evidence changes.'].filter(Boolean).join('\n');
}
// What this project's own record says about a value, next to each one that is to be decided or judged again.
export async function evidence() {
  const out = {}, { measure, happened } = await part('meter'), m = measure(), h = happened(), n = (x) => h[x]?.n || 0;
  const contexts = (who) => { const all = [...m.groups].filter(([k]) => k.startsWith(who)).flatMap(([, g]) => g.context).sort((x, y) => x - y); return all.length ? `carried per step here: median ${all[Math.floor(all.length / 2)]}, highest ${all.at(-1)}, ${all.length} steps` : ''; };
  const others = contexts('others');
  out['compact.main'] = contexts('tier 1'); for (const r of ['worker', 'manager', 'artist']) out[`compact.${r}`] = others;
  if (n('trim')) out['output.keep'] = `${n('trim')} outputs shortened so far, ${h.trim.saved} tokens saved`;
  if (n('outline')) out['read.outline'] = `${n('outline')} outlines shown, ${h.outline.saved} tokens saved`;
  if (n('report-checked')) out['report.returns'] = `${n('report-returned')} of ${n('report-checked')} reports sent back, ${n('report-unfixed')} still wrong afterwards`;
  if (n('budget')) out['budget.worker'] = `${n('budget')} steps refused because a budget was used up`;
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}
async function coverage(a) {
  const pattern = said(a);
  if (!pattern) throw new Problem(commands.coverage.use);
  const { globRe } = await part('util'), { opened } = await part('meter'), { needIndex } = await part('index'), { fill } = await part('search'), { need } = await part('values');
  const db = await needIndex(), re = globRe(pattern.includes('/') ? pattern : `**/${pattern}`);
  let files; try { files = db.prepare('SELECT path FROM files').all().map((f) => f.path).filter((p) => re.test(p)); } finally { db.close(); }
  if (!files.length) throw new Problem(`No indexed file matches ${pattern}.`);
  const by = opened({ session: a.session }), key = (p) => abs(p).replaceAll('\\', '/').toLowerCase(), done = files.filter((f) => by.has(key(f))), left = files.filter((f) => !by.has(key(f)));
  return `${done.length} of ${files.length} files were opened${left.length ? `. Not opened:\n${fill(left, need('answer.size', a.budget), 'Narrow the pattern, or raise --budget.').text}` : '.'}`;
}
async function background() {
  // Once the harness is switched off or taken out, whatever is left here stays undone. The mark tells whoever takes it out
  // to wait for the step at hand, which would otherwise write into a folder that is gone.
  const over = () => isOff() || !fs.existsSync(path.join(HOME, 'h.mjs')), step = async (what, fn) => { if (over()) return; try { await fn(); } catch (e) { if (!(e instanceof Problem) && !over()) logError(e, `background ${what}`); } };
  if (over()) return '';
  const mark = path.join(STATE, 'background', String(process.pid)); fs.mkdirSync(path.dirname(mark), { recursive: true }); fs.writeFileSync(mark, '');
  process.on('exit', () => fs.rmSync(mark, { force: true }));
  await step('clock', async () => (await part('usage')).checkClock());
  await step('usage', async () => (await part('usage')).estimate());
  await step('index', async () => (await part('index')).buildIndex());
  await step('app', async () => (await part('host')).generate({ onlyIfChanged: true }));
  await step('sync', async () => { const s = await part('sync'); if (s.outOfStep()) await s.pullAccepted(); });
  await step('promote', async () => { const s = await part('sync'); await s.promoteAccepted(); });
  await step('project', async () => { for (const a of await adapters()) if (a.background) await step(`adapter ${a.name}`, () => a.background()); });
  await step('panel', async () => (await import('../lead/panel.mjs')).refresh(true));
  await step('ground', async () => (await part('ground')).tidy());
  await step('seats', async () => (await part('seats')).tidy());
  // What was remembered about conversations whose record is gone is of no use to anyone.
  await step('cleaning', async () => { const { transcriptDirs, transcripts } = await part('meter'), times = transcriptDirs().flatMap((d) => [...transcripts(d)]).map((f) => fs.statSync(f).mtimeMs), oldest = times.reduce((m, t) => Math.min(m, t), Infinity); for (const dir of ['seen', 'followed'].map((d) => path.join(STATE, d))) if (times.length && fs.existsSync(dir)) for (const d of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, d)).mtimeMs < oldest) fs.rmSync(path.join(dir, d), { recursive: true, force: true }); });
  return '';
}

// Every model that can call an ordinary h command gets automatic inheritance, even where no Claude hook runs. This only
// drops a stamp and starts one detached process, at most once per two minutes; it runs pull then promotion, each under the
// shared sync lock. No second trigger process competes with it for that lock.
const PULL_EVERY = 2 * 60 * 1000;
function kickPull() {
  if (process.env.HARNESS_QUIET) return;
  try {
    const stamp = path.join(STATE, 'auto-pull.stamp'), t = Date.now();
    try { if (t - fs.statSync(stamp).mtimeMs < PULL_EVERY) return; } catch { /* first command on a child */ }
    fs.mkdirSync(path.dirname(stamp), { recursive: true });
    fs.writeFileSync(stamp, `${t}\n`);
    spawn(process.execPath, [path.join(HOME, 'h.mjs'), 'auto'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch (e) { logError(e, 'background pull'); }
}

// One command. ok is false when it could not do what was asked, and text says why.
export async function run(argv) {
  const [name, ...rest] = argv; let c = commands[name];
  if (name && !c) try { c = (await extra()).get(name); } catch (e) { logError(e, `adapter for h ${name}`); return { ok: false, text: `The adapters of this project do not load: ${e?.message || e}` }; }
  if (!name) return { ok: true, text: await help() };
  if (!c) return { ok: false, text: [`There is no command "${name}". h help lists them.`, (await part('behind')).behind()].filter(Boolean).join(' ') };
  if (name && !c.hidden) kickPull();
  try {
    const a = parseArgs(rest, c.flags || []);
    if (a.help) return { ok: true, text: await help(name) };
    if (!c.hidden) count(`h ${name}`);
    // What takes long runs beside the process that answers everybody else.
    if (caller().resident && c.shell) return { ok: false, text: `Run it in a shell: node ${rel(path.join(HOME, 'h.mjs'))} ${name}` };
    if (caller().resident && c.heavy) return await child(argv);
    return { ok: true, text: String((await c.run(a)) ?? '') };
  } catch (e) {
    if (e instanceof Problem) return { ok: false, text: e.message };
    logError(e, `h ${name}`);
    return { ok: false, text: `The harness itself failed in "h ${name}": ${e?.message || e}. Logged at ${now()} in ${rel(path.join(STATE, 'errors.log'))}.` };
  }
}
const child = (argv) => new Promise((done) => { const w = caller(), c = execFile(process.execPath, [path.join(HOME, 'h.mjs'), ...argv], { cwd: ROOT, windowsHide: true, maxBuffer: 2 ** 26, env: { ...process.env, HARNESS_CALLER: JSON.stringify({ id: w.id, role: w.role, session: w.session, transcript: w.transcript, look: true }) } }, (e, out, err) => done({ ok: !e, text: (e ? `${err || out || e.message}` : out).trim() })); c.stdin.end(w.text || ''); });
// Several commands in one call: each line is one. Its answers come in the same order, within one limit for all.
export async function lines(q, text, who = {}) {
  const all = String(q || '').split('\n').map((l) => l.trim().replace(/^h\s+/, '')).filter(Boolean), most = value('answer.batch'), out = []; let bad = false, used = 0;
  if (!all.length) return { ok: true, text: await help() };
  let evidence;
  const valuesEvidence = () => evidence ||= task('evidence').catch((e) => { evidence = undefined; throw e; });
  for (const [i, l] of all.entries()) {
    const r = await within({ ...caller(), ...who, text: i === all.length - 1 || all.length === 1 ? text || '' : '', resident: true, valuesEvidence }, () => run(splitLine(l)));
    bad ||= !r.ok; used += cost(r.text);
    if (most !== null && used > most && out.length) { out.push(`## ${l}\nINCOMPLETE: ${i} of ${all.length} commands answered, the limit for one call is reached. Ask the rest again.`); break; }
    out.push(all.length === 1 ? r.text : `## ${l}\n${r.text}`);
  }
  return { ok: !bad || all.length > 1, text: out.join('\n') };
}
