// The worker's role keeps two rules of the living text: put every known look into one call, and read a whole file only when all of it is needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'host', 'roles', 'worker.md');

test('the worker role says to put every known look into one call, and to read a whole file only when all of it is needed', () => {
  const text = fs.readFileSync(WORKER, 'utf8');
  assert.match(text, /put everything you already know you need into one call/i);
  assert.match(text, /read a whole file only when you need all of it/i);
});
