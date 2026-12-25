// Does the thinking for the process that stays: one version of the harness, in a thread of its own, so that a better one
// can take its place between two calls, and a mistake in here never takes the connection down.
import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { HOLDER } from '../core/util.mjs';
import { refresh } from '../lead/panel.mjs';
import { blind } from './blind.mjs';
import { lines } from './commands.mjs';
import { handle } from './events.mjs';
import { logError } from './memo.mjs';

parentPort.on('message', async ({ id, kind, data }) => {
  if (kind === 'alive') { parentPort.postMessage({ id }); return; }
  let text = '', ok = true;
  try {
    if (kind === 'event') { const r = await handle(data); text = typeof r === 'string' ? r : r ? JSON.stringify(r) : '{}'; } else if (kind === 'ask') ({ ok, text } = await lines(data.q, data.text, data.who));
  } catch (e) { logError(e, `brain ${kind}`); ok = kind === 'event'; text = kind === 'event' ? JSON.stringify(blind(data, e)) : `The harness itself failed: ${e?.message || e}`; }
  parentPort.postMessage({ id, ok, text });
  setImmediate(() => { try { refresh(); } catch (e) { logError(e, 'panel'); } });
});
// Everything the first event would have to wait for is read before this counts as ready. On a busy computer that takes seconds,
// and whoever is only slow must not pass for one that hangs.
// A reload (a working brain still answers) rethrows a broken system, so the version before goes on; a cold start keeps the systems that loaded.
await Promise.all(fs.readdirSync(path.join(import.meta.dirname, 'systems')).map((f) => import(`./systems/${f}`).catch((e) => { logError(e, `brain ${f}`); if (workerData?.reload) throw e; })));
parentPort.postMessage({ ready: true, holder: HOLDER });
