// Where each part of the harness lives. Everything outside a part asks for it by name, so any part can be swapped.
const AT = {
  eyes: 'human/eyes', config: 'core/config', values: 'core/values', transcript: 'core/transcript', git: 'core/git', util: 'core/util',
  index: 'know/index', search: 'know/search', trim: 'know/trim', notes: 'know/notes', library: 'know/library',
  check: 'prove/check', guard: 'prove/guard', away: 'prove/away', ledger: 'prove/ledger', lessons: 'prove/lessons', dream: 'prove/dream', gold: 'prove/gold',
  record: 'human/record', said: 'human/said', review: 'human/review', score: 'human/score', knowing: 'human/knowing', voice: 'human/voice', takeover: 'human/takeover',
  meter: 'lead/meter', economy: 'lead/economy', account: 'lead/account', focus: 'lead/focus', usage: 'lead/usage', minds: 'lead/minds', watchman: 'lead/watchman', ground: 'lead/ground', bank: 'lead/bank', recall: 'lead/recall', handover: 'lead/handover', heat: 'lead/heat', deepseek: 'lead/deepseek', seats: 'lead/seats', journal: 'lead/journal',
  lake: 'lead/lake', lakeRunner: 'lead/lake-runner', research: 'lead/research', work: 'lead/work', improve: 'grow/improve', gate: 'grow/gate', sync: 'grow/sync', setup: 'grow/setup', behind: 'grow/behind', lint: 'grow/lint', host: 'grow/host',
};
export const part = (name) => import(`../${AT[name]}.mjs`);
export const parts = Object.keys(AT);
