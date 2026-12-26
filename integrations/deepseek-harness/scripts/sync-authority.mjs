#!/usr/bin/env node
// Canonical authority code lives only in the parent Harness. The installable
// bridge package carries byte-identical generated copies of authority.mjs and
// its pure topology validator under lib/. Never edit those copies by hand.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repository = path.resolve(packageDir, '..', '..');
const check = process.argv.includes('--check');
const files = ['authority.mjs', 'topology.mjs'];
for (const name of files) {
  const source = path.join(repository, '.harness', 'lead', name);
  const target = path.join(packageDir, 'lib', name);
  if (!fs.existsSync(source)) {
    console.error(`Canonical authority file not found: ${source}`);
    process.exit(1);
  }
  const canonical = fs.readFileSync(source);
  if (check) {
    if (!fs.existsSync(target)) {
      console.error(`Packaged ${name} is missing. Run: node integrations/deepseek-harness/scripts/sync-authority.mjs`);
      process.exit(1);
    }
    if (!canonical.equals(fs.readFileSync(target))) {
      console.error(`Packaged ${name} is stale. Run: node integrations/deepseek-harness/scripts/sync-authority.mjs`);
      process.exit(1);
    }
    console.log(`packaged ${name} matches canonical (${canonical.length} bytes)`);
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, canonical);
    console.log(`wrote ${path.relative(repository, target)} from ${path.relative(repository, source)} (${canonical.length} bytes)`);
  }
}
