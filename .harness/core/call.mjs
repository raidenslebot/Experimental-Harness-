// Who is asking right now. One process answers for everyone in a session at the same time, so the caller travels with the
// call and never sits in a variable that the next one would overwrite.
import { AsyncLocalStorage } from 'node:async_hooks';

const NOBODY = Object.freeze({ id: '', role: '', session: '', transcript: '', cwd: '', text: '', resident: false });
const calls = new AsyncLocalStorage();
export const caller = () => calls.getStore() || NOBODY;
export const within = (who, fn) => calls.run({ ...NOBODY, ...who }, fn);
