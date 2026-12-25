// Where things are. The code that runs can be a finished copy somewhere else; what it works on is always the project.
import path from 'node:path';

const own = path.resolve(import.meta.dirname, '..');
export const CODE = own;
export const HOME = process.env.HARNESS_HOME ? path.resolve(process.env.HARNESS_HOME) : own;
export const ROOT = process.env.HARNESS_ROOT ? path.resolve(process.env.HARNESS_ROOT) : path.dirname(HOME);
export const LEDGER = process.env.HARNESS_LEDGER ? path.resolve(process.env.HARNESS_LEDGER) : path.join(HOME, 'ledger');
export const LESSONS = process.env.HARNESS_LESSONS ? path.resolve(process.env.HARNESS_LESSONS) : path.join(HOME, 'lessons');
export const STATE = process.env.HARNESS_STATE ? path.resolve(process.env.HARNESS_STATE) : path.join(HOME, 'state');
// The folder the app reads its settings, roles and skills from. The harness writes them; nobody edits them by hand.
export const APP = path.join(ROOT, '.claude');

const WINDOWS = process.platform === 'win32';
export const slash = (p) => String(p).replaceAll('\\', '/');
export const abs = (p) => path.resolve(ROOT, p);
export const samePath = (a, b) => (WINDOWS ? slash(a).toLowerCase() === slash(b).toLowerCase() : slash(a) === slash(b));
export const isInside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
// Project-relative with forward slashes when inside the project, otherwise absolute with forward slashes.
export function rel(p) {
  const full = path.resolve(ROOT, p), r = path.relative(ROOT, full);
  return r === '' ? '.' : r.startsWith('..') || path.isAbsolute(r) ? slash(full) : slash(r);
}
