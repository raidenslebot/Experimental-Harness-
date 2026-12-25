// A sign of life from work that takes long and can't stop in between to answer, such as reading a conversation of several
// gigabytes. Whoever waits looks at it before they take a silent thread for one that hangs.
import { workerData } from 'node:worker_threads';

const pulse = workerData?.pulse instanceof SharedArrayBuffer ? new Int32Array(workerData.pulse) : null;
export const beat = () => { if (pulse) Atomics.add(pulse, 0, 1); };
