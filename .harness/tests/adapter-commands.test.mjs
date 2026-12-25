// An adapter adds its commands to the ones the orders may name. The living lint counts them; the line lacked that.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adapterCommands } from '../grow/lint.mjs';

test('lint: the commands an adapter adds are known to the orders check', () => {
  const files = { 'adapters/shop.mjs': "export default { commands: { restock: { run() {} } } };" };
  const load = (f) => files[f.split(/[\\/]/).slice(-2).join('/')] ?? null;
  assert.deepEqual(adapterCommands(['shop'], load), ['restock']);
  assert.deepEqual(adapterCommands(['missing'], load), []);
});
