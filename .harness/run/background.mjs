// Work that may take a while runs on its own: clock, index, exchange with the Agnostic Harness.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { HOME, ROOT } from '../core/util.mjs';

export function background() {
  if (process.env.HARNESS_QUIET) return;
  spawn(process.execPath, [path.join(HOME, 'h.mjs'), 'background'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
