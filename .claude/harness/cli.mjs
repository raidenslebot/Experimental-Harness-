// The harness on the command line. Every command answers in a few lines that fit an agent's context.
import fs from 'node:fs';
import path from 'node:path';
import { count } from './lib/meter.mjs';
import { abs, CLAUDE_DIR, HARNESS, now, parseArgs, plural, Problem, read, rel, ROOT, STATE } from './lib/util.mjs';

const lib = (name) => import(`./lib/${name}.mjs`);
const text = (a, from = 0) => a._.slice(from).join(' ').trim();
// The text piped into the command, if any.
const stdin = () => { if (process.stdin.isTTY) return ''; try { return fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; } };
const act = (a, actions, usage) => { const f = actions[a._[0]]; if (!f) throw new Problem(usage); return f(); };

const commands = {
  // Finding things without guessing or reading whole files
  find: { use: 'find <name>  declarations by name: Owner.Name, the start of a name, or words. --in <folder> --kind class,method', run: async (a) => (await lib('search')).find(text(a), a) },
  show: { use: 'show <Owner.Name | file:line | file:10-40 | file#Name>  prints just that code. --all --pick <n>', flags: ['all'], run: async (a) => (await lib('search')).show(text(a), a) },
  uses: { use: 'uses <name or text>  where it occurs, declaring file first. --in <folder>', flags: ['case'], run: async (a) => (await lib('search')).uses(text(a), a) },
  outline: { use: 'outline <file>  its declarations with line numbers, and its digest', run: async (a) => (await lib('search')).outline(text(a), a) },
  tree: { use: 'tree <type>  what it derives from and what derives from it. --link <kind>', run: async (a) => (await lib('search')).tree(text(a), a) },
  path: { use: 'path <part of a name, or a pattern such as src/**/*.cs>  real file paths', run: async (a) => (await lib('search')).paths(text(a), a) },
  map: { use: 'map [folder]  what is where, biggest first', run: async (a) => (await lib('search')).map(text(a) || '.', a) },
  pack: { use: 'pack "<task>"  what the index knows about the names in a task, to put into a brief', run: async (a) => (await lib('search')).pack(text(a), a) },
  note: { use: 'note <file> "<digest>"  what a large file is for and where its important parts are; the next reader gets it first', run: async (a) => (await lib('notes')).addNote(a._[0], text(a, 1)) },
  index: { use: 'index  brings the index up to date. --full builds it from nothing', flags: ['full'], run: async (a) => { const r = await (await lib('index')).buildIndex({ full: !!a.full, log: (m) => process.stderr.write(`${m}\n`) }); return `${plural(r.files, 'file')}, ${plural(r.symbols, 'declaration')}: ${r.added} new, ${r.changed} changed, ${r.removed} gone, ${(r.ms / 1000).toFixed(1)} s`; } },
  // Proving things
  check: { use: 'check <file | ->  tests a report against the files: paths, lines, quotes, names, unproven wording', run: async (a) => { const t = a._[0] && a._[0] !== '-' ? read(abs(a._[0])) : stdin(); if (!t) throw new Problem('Give a file, or pipe the text in.'); const bad = await (await lib('check')).checkText(t, { cwd: ROOT }); return bad.length ? bad.map((x) => `- ${x}`).join('\n') : 'Everything it names exists. That proves nothing right; it only rules out invented references.'; } },
  coverage: { use: 'coverage "<pattern>"  which of these files the transcripts show as really opened. --session <id>', run: coverage },
  // Solving problems
  try: { use: 'try start "<problem>" --target "<what perfect looks like>" --measure "<command, count or comparison>"\n    try log <P-id> "<what changed>" --score <0-100> --by "<how measured>" --gaps "<still wrong; next gap>" [--better "<other way>"]\n    try show | brief | done | reopen <P-id>  (brief: the handover to a fresh agent)', run: attempt },
  why: { use: 'why <P-id> "<cause>" [--of <C-id>] [--proof "<path:line or command>"], or --root | --fixed | --refuted <C-id> --proof "..."', run: async (a) => (await lib('ledger')).why(a._[0], text(a, 1), a) },
  guess: { use: 'guess add "<guess>" --test "<cheapest check that would disprove it>" [--for <P-id>] | kill <G-id> "<evidence>" | confirm <G-id> "<evidence>" | list', flags: ['all'], run: async (a) => { const { guess } = await lib('ledger'); return act(a, { add: () => guess.add(text(a, 1), a), kill: () => guess.settle(a._[1], 'dead', text(a, 2)), confirm: () => guess.settle(a._[1], 'fact', text(a, 2)), list: () => guess.list(a.all) }, commands.guess.use); } },
  decide: { use: 'decide "<decision>" --why "<reason>"', run: async (a) => (await lib('ledger')).decide(text(a), a.why === true ? '' : a.why) },
  snap: { use: 'snap "<what this state is>"  keeps the current files so that nothing is lost by trying', run: async (a) => (await lib('ledger')).snap(text(a)) },
  now: { use: 'now  what the next session starts from; with text (argument or piped) it is replaced', run: async (a) => { const l = await lib('ledger'), t = text(a) || stdin(); return t.trim() ? l.setNow(t) : l.resume(a.budget ? Number(a.budget) : undefined) || 'Nothing recorded yet.'; } },
  // Learning
  learn: { use: 'learn "<rule in one sentence>" --id <short-name> --when "<situation>" --proof "<evidence>" [--scope agnostic] [--files a,b] [--body "..."] [--expires 2027-01-31]', flags: ['force'], run: async (a) => { const l = await lib('lessons'), r = l.add(text(a), a); return `Recorded as "${r.id}" (${r.status}, ${r.scope}).${r.scope === 'agnostic' ? ' The Agnostic Harness gets it with the next sync.' : ''}`; } },
  lessons: { use: 'lessons [words] | helped <id> | wrong <id> "<why>" | trust <id> | retire <id>', run: async (a) => { const l = await lib('lessons'), id = a._[1]; const f = { helped: () => l.helped(id), wrong: () => l.wrong(id, text(a, 2)), trust: () => l.trust(id), retire: () => l.retire(id) }[a._[0]]; return f && id ? f() : l.listing(text(a)); } },
  library: { use: 'library <words>  searches collected skills, agents and commands | library use <skill>  copies one into this project', run: async (a) => { const l = await lib('library'); return a._[0] === 'use' ? l.use(a._[1]) : l.library(text(a), a); } },
  // Listening to the user
  review: { use: 'review <M-id>  prints a message and the review form; with the review piped in, checks and stores it', run: async (a) => (await lib('tier0')).review(a._[0], stdin()) },
  user: { use: 'user  what they praise, complain about, asked for and decided, and how the score moved | user facts <M-id> | user import <file>', run: async (a) => { const t = await lib('tier0'); return a._[0] === 'facts' ? t.facts(a._[1]) : a._[0] === 'import' ? t.importMessages(abs(a._[1] || '')) : t.profile(); } },
  asks: { use: 'asks  open requests | asks done <A-id> "<proof>" | asks dropped <A-id> "<the user\'s words>"', run: async (a) => { const t = await lib('tier0'); return a._[0] ? t.settle(a._[1], a._[0] === 'done' ? 'done' : 'dropped', text(a, 2)) : t.openAsks().map((x) => `${x.id} ${x.text} ("${x.quote}")`).join('\n') || 'No open requests.'; } },
  // Steering
  values: { use: 'values  every number the harness works with, what it means and why it was chosen | values set  lines "name = number | why" piped in', run: values },
  usage: { use: 'usage  the 5-hour limit, its real reset time, the pace and what to do | usage set <percent> --resets <time> [--week <percent>]', run: async (a) => { const u = await lib('usage'); await u.checkClock(); u.estimate(); return a._[0] === 'set' ? u.setReading(a._[1], { resets: a.resets, week: a.week, weekResets: a['week-resets'] }) : u.report({ detail: true }); } },
  focus: { use: 'focus harness "<what>" | focus work "<what>"  what the tokens go to from now on', run: async (a) => { const f = await lib('focus'); return a._[0] ? f.setFocus(a._[0], text(a, 1)) : f.shareText(); } },
  agents: { use: 'agents  what every running agent is doing, one line each. --all with the finished ones', flags: ['all'], run: async (a) => (await lib('agents')).agents(a) },
  watch: { use: 'watch  runs until stopped and prints a line only when an agent is stuck or the pace leaves the plan; start it with the Monitor tool', run: async () => { await (await lib('usage')).checkClock(); return (await lib('agents')).watch((t) => fs.writeSync(1, `${t}\n`)); } },
  stats: { use: 'stats  tokens, cost, failures and repeated reading, from the transcripts. --days <n> --session <id>', run: async (a) => (await lib('meter')).stats(a) },
  weight: { use: 'weight  what every session and agent carries before any work', run: async () => (await lib('setup')).weight() },
  price: { use: 'price <model> --in <$> --read <$> --write <$> --out <$> --source <url>  per million tokens', run: async (a) => (await lib('meter')).setPrice(a._[0], a) },
  // Getting better
  improve: { use: 'improve  where the harness is weak, from evidence | improve start "<weakness>" --case tests/<name>.test.mjs --expect "<what gets measurably better>" | improve check <H-id> | improve drop <H-id> "<lesson>" | improve history', flags: ['outside'], run: async (a) => { const i = await lib('improve'); return a._[0] ? act(a, { start: () => i.begin(text(a, 1), a), check: () => i.check(a._[1], a), drop: () => i.drop(a._[1], text(a, 2)), history: () => i.history() }, commands.improve.use) : i.targets(); } },
  sync: { use: 'sync  exchanges improvements with the Agnostic Harness. --dry only says what would happen', flags: ['dry'], run: async (a) => (await lib('sync')).sync(a) },
  share: { use: 'share <file under .claude>  makes it part of the harness that every project gets', run: async (a) => (await lib('sync')).share(a._[0] || '') },
  install: { use: 'install "<project folder>" --name "<Project> Harness"  puts this harness into another project; --library copies the library too', flags: ['force', 'library'], run: async (a) => (await lib('setup')).install(a._[0], a) },
  doctor: { use: 'doctor  checks the installation', run: async () => (await lib('setup')).doctor() },
  repair: { use: 'repair  writes the hooks and the values that Claude Code reads into its settings again', run: async () => (await lib('setup')).repair() },
  test: { use: 'test [file]  runs the harness\'s own tests', run: async (a) => { const { node, TESTS } = await lib('gate'); const r = node(ROOT, ['--test', '--test-reporter=tap', ...(a._.length ? a._ : [TESTS])]), out = `${r.stdout}`; const n = +/^# pass (\d+)/m.exec(out)?.[1]; if (r.status || !n) throw new Problem(out.split('\n').filter((l) => /^\s*(?:not ok|error:|code:|location:)/.test(l)).join('\n') || `${out}${r.stderr}`); return `${plural(n, 'test')} passed.`; } },
  help: { use: 'help  this list', run: () => help() },
  background: { hidden: true, use: 'background  what the hooks start on their own: clock, index, exchange', run: background },
};

function help(name) {
  if (name) return `node .claude/h.mjs ${commands[name].use}`;
  return `node .claude/h.mjs <command>. Answers stay within the tokens tier 1 decided; --budget <tokens> changes that for one call.\n${Object.values(commands).filter((c) => !c.hidden).map((c) => `  ${c.use}`).join('\n')}`;
}

async function attempt(a) {
  const l = await lib('ledger'), id = a._[1];
  return act(a, {
    start: () => l.start(text(a, 1), a), log: () => l.log(id, text(a, 2), a), done: () => l.done(id, text(a, 2), a), reopen: () => l.reopen(id, text(a, 2)), show: () => l.show(id), brief: () => l.brief(id),
    list: () => l.open().problems.map(l.status).join('\n') || 'No open problems.',
  }, commands.try.use);
}

async function values(a) {
  const v = await lib('values');
  if (a._[0] !== 'set') return `${v.listing(await evidence())}\nDecide with: node .claude/h.mjs values set <<'EOF' and lines "name = number | why"`;
  const lines = text(a, 1) || stdin();
  if (!lines.trim()) throw new Problem('Pipe in lines of the form: name = number | why');
  const { out, bad } = v.decideMany(lines);
  const written = out.length && Object.entries(v.definitions()).some(([n, d]) => d.settings && out.some((o) => o.startsWith(`${n} =`))) ? (await lib('setup')).apply() : '';
  if (bad.length) throw new Problem([...out.map((o) => `Decided: ${o}`), ...bad].join('\n'));
  const left = v.undecided();
  return [`Decided: ${out.join(', ')}.`, written, left.length ? `Still undecided: ${left.join(', ')}` : 'All values are decided. Decide again whenever the evidence changes.'].filter(Boolean).join('\n');
}
// What this project's own record says about a value, next to each one that is still to be decided or judged again.
async function evidence() {
  const out = {}, { measure, happened } = await lib('meter'), { config } = await lib('config');
  const m = measure(), h = happened(), n = (x) => h[x]?.n || 0;
  const contexts = (who) => { const all = [...m.groups].filter(([k]) => k.startsWith(who)).flatMap(([, g]) => g.context).sort((x, y) => x - y); return all.length ? `context per step here: median ${all[Math.floor(all.length / 2)]}, highest ${all.at(-1)}, ${all.length} steps` : ''; };
  out['compact.main'] = contexts('main');
  for (const r of ['worker', 'manager', 'artist']) out[`compact.${r}`] = contexts('agent');
  if (n('trim')) out['output.keep'] = `${n('trim')} outputs shortened so far, ${h.trim.saved} tokens saved`;
  if (n('outline')) out['read.outline'] = `${n('outline')} outlines shown, ${h.outline.saved} tokens saved`;
  if (n('report-checked')) out['report.returns'] = `${n('report-returned')} of ${n('report-checked')} reports sent back, ${n('report-unfixed')} still wrong afterwards`;
  if (n('budget')) out['budget.worker'] = `${n('budget')} calls refused because a budget was used up`;
  // What the Agnostic Harness decided, as a starting point for a new project.
  const there = config().agnostic && path.join(path.resolve(config().agnostic), '.claude', 'harness', 'ledger', 'values.jsonl');
  if (there && fs.existsSync(there)) for (const e of (await lib('util')).readLines(there)) out[e.name] = `${out[e.name] ? `${out[e.name]}; ` : ''}the Agnostic Harness chose ${e.value}: ${e.why}`;
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

async function coverage(a) {
  const pattern = text(a);
  if (!pattern) throw new Problem(commands.coverage.use);
  const { globRe } = await lib('util'), { opened } = await lib('meter'), { needIndex } = await lib('index'), { fill } = await lib('search'), { need } = await lib('values');
  const db = await needIndex(), re = globRe(pattern.includes('/') ? pattern : `**/${pattern}`);
  let files; try { files = db.prepare('SELECT path FROM files').all().map((f) => f.path).filter((p) => re.test(p)); } finally { db.close(); }
  if (!files.length) throw new Problem(`No indexed file matches ${pattern}.`);
  const by = opened({ session: a.session }), key = (p) => abs(p).replaceAll('\\', '/').toLowerCase();
  const done = files.filter((f) => by.has(key(f))), left = files.filter((f) => !by.has(key(f)));
  return `${done.length} of ${files.length} files were opened${left.length ? `. Not opened:\n${fill(left, need('answer.tokens', a.budget), (n) => `(${n} more)`).text}` : '.'}`;
}

async function background() {
  const log = (what, e) => { if (!(e instanceof Problem)) fs.appendFileSync(path.join(STATE, 'errors.log'), `${now()} background ${what}: ${String(e?.stack || e).split('\n').slice(0, 3).join(' | ')}\n`); };
  const step = async (what, fn) => { try { await fn(); } catch (e) { log(what, e); } };
  fs.mkdirSync(STATE, { recursive: true });
  await step('clock', async () => (await lib('usage')).checkClock());
  await step('usage', async () => (await lib('usage')).estimate());
  await step('index', async () => (await lib('index')).buildIndex());
  await step('sync', async () => { const s = await lib('sync'); if (s.outOfStep()) s.sync(); });
  // What was remembered about sessions whose transcripts are gone is of no use to anyone.
  await step('cleaning', async () => {
    const { transcriptDirs, transcripts } = await lib('meter');
    const times = transcriptDirs().flatMap((d) => [...transcripts(d)]).map((f) => fs.statSync(f).mtimeMs), dir = path.join(STATE, 'seen');
    if (times.length && fs.existsSync(dir)) { const oldest = times.reduce((m, t) => Math.min(m, t)); for (const d of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, d)).mtimeMs < oldest) fs.rmSync(path.join(dir, d), { recursive: true, force: true }); }
  });
  return '';
}

export async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || name === '--help' || name === '-h') { console.log(help()); return 0; }
  const c = commands[name];
  if (!c) { console.error(`There is no command "${name}".\n${help()}`); return 1; }
  try {
    const a = parseArgs(rest, c.flags || []);
    if (a.help) { console.log(help(name)); return 0; }
    if (!c.hidden) count(`h ${name}`);
    const out = await c.run(a);
    if (out) console.log(out);
    return 0;
  } catch (e) {
    if (e instanceof Problem) { console.error(e.message); return 1; }
    fs.mkdirSync(STATE, { recursive: true });
    fs.appendFileSync(path.join(STATE, 'errors.log'), `${now()} h ${name}: ${String(e?.stack || e).split('\n').slice(0, 3).join(' | ')}\n`);
    console.error(`The harness itself failed in "h ${name}": ${e?.message || e}. Logged in ${rel(path.join(HARNESS, 'state', 'errors.log'))}. The code is in ${rel(path.join(CLAUDE_DIR, 'harness'))}.`);
    return 1;
  }
}
export { commands };
