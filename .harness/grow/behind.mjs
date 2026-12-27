// The committed harness can be far ahead of the version that answers, because a commit alone publishes nothing. Whoever
// meets the difference is told, instead of finding a command missing without a reason.
import path from 'node:path';
import { accepted, tryGit } from '../core/git.mjs';
import { HOME, plural, read, ROOT } from '../core/util.mjs';

export function behind(home = HOME, root = ROOT) {
  const live = (read(path.join(home, 'state', 'live', 'current')) || '').trim();
  if (!live) return '';
  const n = Number(tryGit(root, ['rev-list', '--count', 'HEAD', accepted(root), `^${live}`, '--', '.harness']));
  return n ? `The version that answers is ${live}. ${plural(n, 'commit')} that changed .harness since then ${n === 1 ? 'is' : 'are'} not in it: a commit alone does not go live, h improve check takes it through the gate.` : '';
}
