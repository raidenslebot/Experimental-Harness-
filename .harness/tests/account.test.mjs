// Where the effort of the main conversation went, from the app's own record of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, result, step } from './helper.mjs';

const SEAT = 'claude-big-1', at = (m) => new Date(Date.now() - m * 6e4).toISOString();
test('tier 1 sees what it paid for and what its steps were for, the largest share first', (t) => {
  const p = project(t); assert.match(`${p.ask('account')}`, /no conversation on record|took no step/);
  p.hook('SessionStart', { source: 'startup' });
  const use = (n, input, usage, minutes) => step(`s${n}`, { output_tokens: 100, ...usage }, [{ type: 'tool_use', id: `c${n}`, ...input }], at(minutes), SEAT), h = (q) => ({ name: 'mcp__h__h', input: { q } });
  p.lines(p.transcript, [
    use(0, { name: 'Bash', input: { command: 'make' } }, { cache_creation_input_tokens: 900000 }, 60 * 24), result('c0', 'ok'),
    use(1, h('review M-aaaa'), { cache_creation_input_tokens: 800000 }, 50), result('c1', 'Not saved. Fix these'), use(2, h('review M-aaaa'), { cache_read_input_tokens: 800000, cache_creation_input_tokens: 1000 }, 49), result('c2', 'The score is 7.'),
    use(3, { name: 'Edit', input: { file_path: p.at('.harness/lead/x.mjs') } }, { cache_read_input_tokens: 801000 }, 48), result('c3', 'ok'), use(4, { name: 'Edit', input: { file_path: p.at('door.js') } }, { cache_read_input_tokens: 802000 }, 47), result('c4', 'ok'),
    use(5, { name: 'Agent', input: { prompt: 'x' } }, { cache_read_input_tokens: 803000 }, 46), result('c5', 'ok'), step('s6', { cache_read_input_tokens: 804000, output_tokens: 100 }, [{ type: 'text', text: 'All set.' }], at(45), SEAT)]);
  assert.match(`${p.ask('account')}`, /6 steps and holds 804k tokens\. What they cost needs a price for big-1/);
  p.ask('price claude-big-1 --in 4 --read 0.2 --write 8 --out 20 --source https://example.com');
  const told = `${p.ask('account')}`; assert.match(told, /6 steps, about \$7\.2\d\. It holds 804k tokens now/); assert.match(told, /after a break 89% \(1 time\)/); assert.match(told, /already holds 11%/);
  assert.match(told, /refused or failed 89% \(1\), hearing the human 2% \(1\)/); for (const x of ['the harness itself', 'the work', 'leading others', 'talking']) assert.match(told, new RegExp(`${x} 2% \\(1\\)`));
  assert.match(told, /The largest share is the size of the conversation itself\. compact\.main is 200000/); assert.match(`${p.ask('improve')}`, /Where the effort of tier 1 went/);
});
