// A deleted mind keeps its number in the list, but it does not hold that number: a new name may take it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, step } from './helper.mjs';

const WHO = 'who: the one who weighs\ndrive: truth\nsees: the crack\ndecides: by proof\nrefuses: a guess\ncraft: step by step\nspeaks: "Show me."\nstuck: starts from what is known';
const ok = (p, q, text) => { const r = p.ask(q, text); assert.equal(r.code, 0, `${q}: ${r}`); return `${r}`; };

test('after a name is deleted, its number can be adopted under a new name', (t) => {
  const p = project(t);
  p.birth('n1', 'worker', 'read'); p.lines(p.agentFile('n1'), [step('k', { output_tokens: 5 }, [{ type: 'text', text: 'the hinge squeaks' }])]);
  ok(p, 'adopt n1 Janus --tier worker --field doors', WHO);
  p.report('n1', 'worker', 'DONE'); ok(p, 'bank Janus');
  ok(p, 'delete Janus "knows nothing new"');
  const again = p.ask('adopt n1 Iris --tier worker --field doors', WHO);
  assert.doesNotMatch(`${again}`, /is Janus already/);
  assert.equal(again.code, 0, `${again}`);
});
