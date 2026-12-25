// What the questions to the index answer in projects with more than one candidate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project as whole } from './helper.mjs';

// A project whose index holds its own files only.
const project = (t, files, more = {}) => { const p = whole(t, files, { own: { index: { exclude: ['.harness/**', '.claude/**', '.mcp.json'] } }, ...more }); p.h(['index']); return p; };

test('the first answer is the declaration itself, not a heading, a data key, a test or a look-alike', (t) => {
  const p = project(t, { 'docs/pump.md': '# Pump\n', 'data/a.json': '{\n  "pump": 1\n}\n', 'tests/t.py': 'class Pump:\n    pass\n', 'src/machines/water/pump.py': 'class Pump:\n    def start(self):\n        pass\n\nclass BigPump:\n    def start(self):\n        pass\n', 'src/ref/stub.py': 'class Pump:\n    pass\n' });
  assert.match(`${p.h(['find', 'Pump'])}`, /^class Pump {2}src\/machines\/water\/pump\.py:1-3 /);
  assert.match(`${p.h(['show', 'Pump.start'])}`, /^src\/machines\/water\/pump\.py:2-3 {2}method Pump\.start/, 'and BigPump.start is somebody else');
});
