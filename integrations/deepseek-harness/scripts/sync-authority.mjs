#!/usr/bin/env node
// One canonical authority kernel lives in the parent Harness:
// .harness/lead/authority.mjs. The installable bridge package carries a byte-
// identical generated copy under lib/authority.mjs. Never edit the copy by hand.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repository = path.resolve(packageDir, '..', '..');
const source = path.join(repository, '.harness', 'lead', 'authority.mjs');
const target = path.join(packageDir, 'lib', 'authority.mjs');
const check = process.argv.includes('--check');

if (!fs.existsSync(source)) {
  console.error(`Canonical authority kernel not found: ${source}`);
  process.exit(1);
}
const canonical = fs.readFileSync(source);
if (check) {
  if (!fs.existsSync(target)) {
    console.error('Packaged authority kernel is missing. Run: node integrations/deepseek-harness/scripts/sync-authority.mjs');
    process.exit(1);
  }
  if (!canonical.equals(fs.readFileSync(target))) {
    console.error('Packaged authority kernel is stale. Run: node integrations/deepseek-harness/scripts/sync-authority.mjs');
    process.exit(1);
  }
  console.log(`authority kernel packaged copy matches canonical (${canonical.length} bytes)`);
} else {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, canonical);
  console.log(`wrote ${path.relative(repository, target)} from ${path.relative(repository, source)} (${canonical.length} bytes)`);
}
