// A program started from a shell gets the rights of whoever starts it, and only this event knows who that is.
import { ticket } from '../program.mjs';

export const before = (e) => { ticket(e); return null; };
