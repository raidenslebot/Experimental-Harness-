// Preload: a computer whose clock is off by CLOCK_OFF ms, for this process, its threads and the times it gives to files.
import fs from 'node:fs';
const off = Number(process.env.CLOCK_OFF || 0), D = Date;
if (off) {
  globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } };
  for (const k of ['writeFileSync', 'appendFileSync', 'renameSync', 'copyFileSync']) { const f = fs[k]; fs[k] = (...a) => { const r = f(...a), t = ['renameSync', 'copyFileSync'].includes(k) ? a[1] : a[0]; if (typeof t === 'string') try { const w = new D(D.now() + off); fs.utimesSync(t, w, w); } catch { /* gone */ } return r; }; }
}
