// Small shared pure helpers for the frame core. No OpenCode dependency.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const hash = (text) => crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
export const short = (h, n = 12) => String(h).slice(0, n);
export const estTokens = (text) => Math.ceil(String(text ?? '').length / 4);
export const stripBom = (s) => String(s ?? '').replace(/^\uFEFF/, '');

export function readJson(file, fallback = null) {
  try { return JSON.parse(stripBom(fs.readFileSync(file, 'utf8'))); } catch { return fallback; }
}
export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  try { fs.renameSync(tmp, file); } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
}
export function writeJsonAtomic(file, value) { writeAtomic(file, JSON.stringify(value, null, 1) + '\n'); }
export function appendLine(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(value) + '\n', 'utf8');
}
export const norm = (p) => path.resolve(String(p ?? '')).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
export const within = (child, parent) => {
  const c = norm(child), p = norm(parent);
  return c === p || c.startsWith(p + '/');
};
export const pidAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
};
export const safeName = (s) => String(s ?? '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 120);
