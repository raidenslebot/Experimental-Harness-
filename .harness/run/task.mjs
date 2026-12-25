// Long synchronous work runs beside the hook thread, with its own watchdog and locks.
import { parentPort, Worker, workerData } from 'node:worker_threads';
import { caller, within } from '../core/call.mjs';
import { HOLDER, release } from '../core/store.mjs';
import { Problem } from '../core/text.mjs';
import { value } from '../core/values.mjs';

const tasks = {
  review: async () => (await import('../human/review.mjs')).review,
  evidence: async () => (await import('./commands.mjs')).evidence,
  index: async () => (await import('../know/index.mjs')).updateFiles,
};

export async function task(name, ...args) {
  if (!workerData?.pulse || workerData.task) return (await tasks[name]())(...args);
  const { valuesEvidence, ...who } = caller(), pulse = new Int32Array(new SharedArrayBuffer(4));
  const w = new Worker(new URL(import.meta.url), { workerData: { task: name, args, who, pulse: pulse.buffer } });
  const patience = value('serve.patience') * 1000;
  return new Promise((resolve, reject) => {
    let timer, holder, result, failure, last = 0;
    if (patience) timer = setTimeout(() => w.terminate(), 30 * patience);
    w.on('message', (m) => {
      if (!m.holder) { result = m; return; }
      holder = m.holder;
      clearTimeout(timer);
      if (!patience) return;
      const watch = () => {
        const next = Atomics.load(pulse, 0);
        if (last === next) w.terminate();
        else { last = next; timer = setTimeout(watch, 2 * patience); }
      };
      timer = setTimeout(watch, 2 * patience);
    });
    w.on('error', (e) => { failure = e; });
    w.on('exit', () => {
      clearTimeout(timer);
      if (!result) {
        try { release(holder); } catch (e) { reject(e); return; }
        reject(failure || new Error('The ' + name + ' task stopped before it answered.'));
      } else if (result.problem !== undefined) reject(new Problem(result.problem));
      else if ('error' in result) reject(result.error);
      else resolve(result.value);
    });
  });
}

if (workerData?.task) within(workerData.who, async () => {
  try {
    const run = await tasks[workerData.task]();
    parentPort.postMessage({ holder: HOLDER });
    const result = await run(...workerData.args);
    parentPort.postMessage({ value: result });
  } catch (e) {
    parentPort.postMessage(e instanceof Problem ? { problem: e.message } : { error: e });
  }
});
