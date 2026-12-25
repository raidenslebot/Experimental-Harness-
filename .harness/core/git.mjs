// Git without touching anyone's working files: reads and writes versions through a temporary index.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Problem } from './text.mjs';

const options = (cwd, extra) => ({ cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, maxBuffer: Infinity, ...extra });
export const git = (cwd, args, extra) => execFileSync('git', args, options(cwd, extra)).trim();
export const tryGit = (cwd, args, extra) => { try { return git(cwd, args, extra); } catch { return null; } };

// The version of the Agnostic Harness that passed the gate last. Projects take their updates from it and never from
// files that someone is still working on.
export const ACCEPTED = 'refs/harness/accepted';
export const accepted = (root) => tryGit(root, ['rev-parse', '--verify', '-q', `${ACCEPTED}^{commit}`]) || tryGit(root, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']);

function withIndex(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-index-'));
  try { return fn({ ...process.env, GIT_INDEX_FILE: path.join(dir, 'index') }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// Writes the .harness folder of a commit into dir.
export function exportHarness(root, commit, dir) {
  withIndex((env) => {
    git(root, ['read-tree', commit], { env });
    const files = git(root, ['ls-files', '-z', '--', '.harness'], { env }).split('\0').filter(Boolean);
    if (files.length) git(root, ['checkout-index', '-f', '-z', '--stdin', `--prefix=${dir.replaceAll('\\', '/')}/`], { env, input: files.join('\0') });
  });
  return path.join(dir, '.harness');
}
// Makes a commit on top of parent that only changes these files (path to content), and returns it.
export function commitFiles(root, parent, files, message) {
  return withIndex((env) => {
    git(root, ['read-tree', parent], { env });
    for (const [file, content] of files) {
      const blob = git(root, ['hash-object', '-w', '--stdin'], { env, input: content });
      git(root, ['update-index', '--add', '--cacheinfo', `100644,${blob},${file}`], { env });
    }
    const tree = git(root, ['write-tree'], { env });
    return git(root, ['-c', 'user.name=harness', '-c', 'user.email=harness@localhost', 'commit-tree', tree, '-p', parent, '-m', message]);
  });
}
// Moves the accepted version forward, and the working files with it when nobody has changed them. It only ever moves on from
// what is accepted now, so an improvement that came in from somewhere else meanwhile is never pushed aside.
export function accept(root, commit) {
  const before = tryGit(root, ['rev-parse', '--verify', '-q', ACCEPTED]);
  if (before && tryGit(root, ['merge-base', '--is-ancestor', before, commit]) === null) throw new Problem(`The accepted version has moved on meanwhile. Bring it in and try again: git merge ${ACCEPTED}`);
  git(root, ['update-ref', ACCEPTED, commit, before || '0'.repeat(commit.length)]);
  return tryGit(root, ['merge', '--ff-only', '-q', commit]) !== null;
}
